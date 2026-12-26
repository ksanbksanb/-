$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8787'
function Invoke-Post($p, $b, $t) {
  $h = @{ 'Content-Type' = 'application/json' }
  if ($t) { $h['Authorization'] = "Bearer $t" }
  Invoke-RestMethod -Uri "$base$p" -Method Post -Headers $h -Body ($b | ConvertTo-Json -Depth 8) -TimeoutSec 10
}
function Invoke-Get($p, $t) {
  $h = @{}
  if ($t) { $h['Authorization'] = "Bearer $t" }
  Invoke-RestMethod -Uri "$base$p" -Headers $h -TimeoutSec 10
}
$acc = @{ '林小满' = 't5_lin'; '周小川' = 't5_zhou'; '陆小禾' = 't5_lu'; '许小舟' = 't5_xu'; '宋小满' = 't5_song' }
$T = @{}
foreach ($k in $acc.Keys) {
  $r = Invoke-Post '/api/login' @{ account = $acc[$k]; pass = 'test123456' }
  $T[$k] = $r.token
  $null = Invoke-Get '/api/ping' $r.token
  "  {0} 上线" -f $k
}
'--- 在线同修名单（林小满视角） ---'
$on = Invoke-Get '/api/duel/online' $T['林小满']
"  total={0}" -f $on.total
$on.list | ForEach-Object { "   {0} char={1} qi={2} busy={3}" -f $_.nick, $_.charId, $_.qi, $_.busy }
'--- 保存 token 供浏览器测试用 ---'
$T | ConvertTo-Json | Set-Content 'I:\修仙 养成 学习游戏\_测试\tokens.json' -Encoding UTF8
'ok'
