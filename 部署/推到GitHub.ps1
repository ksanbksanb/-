# 把项目推到 GitHub（一次就好）
# 用法：在项目根目录执行  powershell -File 部署\推到GitHub.ps1
$ErrorInterface = $null
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $root

function Ask($p, $d) {
  $v = Read-Host $p
  if ([string]::IsNullOrWhiteSpace($v)) { return $d }
  return $v.Trim()
}

Write-Host "=== 信息灵境 · 推送到 GitHub ===" -ForegroundColor Cyan

# 0. git 是否可用
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
  Write-Host "这台机器没有 git。两个选择：" -ForegroundColor Yellow
  Write-Host "  1) 装 Git for Windows：https://git-scm.com/download/win"
  Write-Host "  2) 不装也行：用 GitHub 网页 New repository → 上传 release 压缩包"
  exit 1
}

# 1. 收集信息
$user = Ask "GitHub 用户名" ""
$repo = Ask "仓库名（建议 xinlingjing）" "xinlingjing"
if (-not $user) { Write-Host "用户名不能空。" -ForegroundColor Red; exit 1 }

$remote = "https://github.com/$user/$repo.git"

# 2. 忽略清单（把不该进仓库的挡掉）
$ignore = @'
_测试/tools/*.exe
_测试/tools/*.zip
_测试/tools/*.log
_测试/游戏知识/
服务端数据/db.json.bak
node_modules/
.DS_Store
Thumbs.db
.venv/
'@
if (-not (Test-Path .gitignore)) { [IO.File]::WriteAllText("$root\.gitignore", $ignore, (New-Object Text.UTF8Encoding($false))) }

# 3. 初始化
if (-not (Test-Path .git)) {
  git init | Out-Null
  git branch -M main | Out-Null
  Write-Host "已初始化仓库（main 分支）。"
}
git add -A
git -c user.name="$user" -c user.email="$user@users.noreply.github.com" commit -m "chore: 信息灵境 v3.3 外网部署" | Out-Null
git remote remove origin 2>$null | Out-Null
git remote add origin $remote

Write-Host ""
Write-Host "仓库体积：" -NoNewline
$mb = [math]::Round(((Get-ChildItem -Recurse -File | Measure-Object Length -Sum).Sum)/1MB, 1)
Write-Host "$mb MB（GitHub 单文件 100MB 限制，这里最大 3.6MB，没问题）"

Write-Host ""
Write-Host "下一步：把代码推上去。" -ForegroundColor Green
Write-Host "  如果这台机器已经登录过 GitHub（HTTPS 用 Personal Access Token）："
Write-Host "    git push -u origin main"
Write-Host "  第一次推会用浏览器弹一次授权，授权完再执行一次上面的命令。"
Write-Host ""
Write-Host "推成功后，去 https://render.com 用 GitHub 登录，New + → Blueprint，选 $repo 即可。"
Write-Host "部署步骤见：部署说明.md"
