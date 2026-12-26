# 信息灵境 · 一键开启外网访问
$ErrorActionPreference = 'SilentlyContinue'
Set-Location -LiteralPath $PSScriptRoot

function Get-UpnpCtrl {
  $msg = "M-SEARCH * HTTP/1.1`r`nHOST: 239.255.255.250:1900`r`nMAN: `"ssdp:discover`"`r`nMX: 2`r`nST: urn:schemas-upnp-org:device:InternetGatewayDevice:1`r`n`r`n"
  $udp = New-Object System.Net.Sockets.UdpClient
  $ep = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Parse('239.255.255.250'), 1900)
  $b = [Text.Encoding]::ASCII.GetBytes($msg)
  $udp.Send($b, $b.Length, $ep) | Out-Null
  $udp.Client.ReceiveTimeout = 2500
  $loc = $null
  try {
    while (-not $loc) {
      $r = New-Object System.Net.IPEndPoint([System.Net.IPAddress]::Any, 0)
      $d = $udp.Receive([ref]$r)
      $t = [Text.Encoding]::ASCII.GetString($d)
      $line = ($t -split "`r`n" | Where-Object { $_ -match '^LOCATION:' })
      if ($line -and $line -match '192\.168\.') { $loc = ($line -replace '^LOCATION:\s*', '').Trim() }
    }
  } catch {}
  $udp.Close()
  if (-not $loc) { return $null }
  $base = ($loc -replace '/rootDesc\.xml.*$', '')
  return ($base + '/ctl/IPConn')
}

function Invoke-Upnp($ctl, $service, $action, $inner) {
  $body = '<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" s:encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"><s:Body><u:' + $action + ' xmlns:u="' + $service + '">' + $inner + '</u:' + $action + '></s:Body></s:Envelope>'
  return (& curl.exe -s --max-time 8 -X POST $ctl -H 'Content-Type: text/xml; charset="utf-8"' -H ('SOAPAction: "' + $service + '#' + $action + '"') --data-binary $body)
}

Write-Host '============================================'
Write-Host ' 信息灵境 · 一键开启外网访问'
Write-Host '============================================'
Write-Host ''

Write-Host '[1/4] 重启联机服务...'
Get-Process node | Stop-Process -Force
Start-Sleep -Seconds 1
Start-Process node -ArgumentList 'server.js' -WorkingDirectory $PSScriptRoot -WindowStyle Minimized
Start-Sleep -Seconds 2

Write-Host '[2/4] 向路由器申请 8787 端口映射（UPnP）...'
$svc = 'urn:schemas-upnp-org:service:WANIPConnection:1'
$ctl = Get-UpnpCtrl
if (-not $ctl) {
  Write-Host '  没找到支持 UPnP 的路由器：手动在路由器里做端口转发 8787 -> 本机 8787 即可。'
} else {
  $lan = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -like '192.168.31.*' } | Select-Object -First 1).IPAddress
  if (-not $lan) { $lan = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } | Select-Object -First 1).IPAddress }
  $inner = '<NewRemoteHost></NewRemoteHost><NewExternalPort>8787</NewExternalPort><NewProtocol>TCP</NewProtocol><NewInternalPort>8787</NewInternalPort><NewInternalClient>' + $lan + '</NewInternalClient><NewEnabled>1</NewEnabled><NewPortMappingDescription>xinlingjing</NewPortMappingDescription><NewLeaseDuration>0</NewLeaseDuration>'
  $res = Invoke-Upnp $ctl $svc 'AddPortMapping' $inner
  if ($res -match 'AddPortMappingResponse') { Write-Host ('  已在路由器上建立映射 8787 -> ' + $lan + ':8787 ✓') }
  else { Write-Host '  自动映射失败（路由器 UPnP 未开或被占用）' }

  $wan = Invoke-Upnp $ctl $svc 'GetExternalIPAddress' ''
  $wanIp = [regex]::Match($wan, '<NewExternalIPAddress>([^<]*)<').Groups[1].Value
  if ($wanIp) {
    Write-Host ('  路由器 WAN 口地址：' + $wanIp)
    if ($wanIp -match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.)') {
      Write-Host '  ⚠ 这是运营商大内网地址（CGNAT），IPv4 端口映射对外无效。'
      Write-Host '    要么打 10000 号申请公网 IPv4，要么改用下面的 IPv6 地址。'
    }
  }
}

Write-Host ''
Write-Host '[3/4] 当前可用地址...'
Write-Host ''
$p4 = Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' }
$p6 = Get-NetIPAddress -AddressFamily IPv6 | Where-Object { $_.IPAddress -notlike 'fe80*' -and $_.IPAddress -ne '::1' -and $_.SuffixOrigin -eq 'Dhcp' }
foreach ($a in $p4) { Write-Host ('  局域网    http://' + $a.IPAddress + ':8787/') }
foreach ($a in $p6) { Write-Host ('  外网IPv6  http://[' + $a.IPAddress + ']:8787/') }
$u = ($p6 | Select-Object -First 1).IPAddress
if ($u) {
  $url = 'http://[' + $u + ']:8787/'
  Set-Clipboard -Value $url
  Write-Host ''
  Write-Host ('  已复制到剪贴板：' + $url)
}
Write-Host ''

Write-Host '[4/4] 检查端口与防火墙...'
$l = Get-NetTCPConnection -LocalPort 8787 -State Listen
if ($l) { Write-Host '  端口 8787 正在监听 ✓' } else { Write-Host '  端口 8787 没起来，请确认已安装 node' }
$f = Get-NetFirewallRule -DisplayName '信息灵境 8787'
if ($f) { Write-Host '  防火墙已放行 8787 ✓' } else { Write-Host '  防火墙未放行：用管理员身份运行一次本脚本即可' }

Write-Host ''
Write-Host '外网打不开时的排查顺序：'
Write-Host '  1) IPv6 方式：路由器「IPv6 设置」里关掉 IPv6 防火墙；'
Write-Host '  2) IPv4 方式：路由器 WAN 口必须是公网 IP（不是 100.64.x），'
Write-Host '     并对 8787 做了端口转发；家宽可打 10000 号申请公网 IP。'
Write-Host ''
