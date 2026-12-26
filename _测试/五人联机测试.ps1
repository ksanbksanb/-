$ErrorActionPreference = 'Stop'
$base = 'http://127.0.0.1:8787'
function Invoke-Post($path, $body, $tok) {
  $h = @{ 'Content-Type' = 'application/json' }
  if ($tok) { $h['Authorization'] = "Bearer $tok" }
  try { return Invoke-RestMethod -Uri "$base$path" -Method Post -Headers $h -Body ($body | ConvertTo-Json -Depth 8) -TimeoutSec 10 }
  catch { return @{ ok = $false; msg = "HTTP $($_.Exception.Message)" } }
}
function Invoke-Get($path, $tok) {
  $h = @{}
  if ($tok) { $h['Authorization'] = "Bearer $tok" }
  try { return Invoke-RestMethod -Uri "$base$path" -Headers $h -TimeoutSec 10 }
  catch { return @{ ok = $false; msg = "HTTP $($_.Exception.Message)" } }
}

$roster = @(
  @{ acc = 't5_lin';  nick = '林小满'; char = 3 },
  @{ acc = 't5_zhou'; nick = '周小川'; char = 1 },
  @{ acc = 't5_lu';   nick = '陆小禾'; char = 2 },
  @{ acc = 't5_xu';   nick = '许小舟'; char = 4 },
  @{ acc = 't5_song'; nick = '宋小满'; char = 5 }
)
$users = @{}
'=== 1. 五人注册并上线 ==='
foreach ($person in $roster) {
  $save = @{ name = $person.nick; charId = $person.char; qi = 60; soul = 2; realmIdx = 1; nodes = @{}; passed = @{}; best = @{}; items = @{}; stats = @{ answered = 8; correct = 7; passed = 1; duelWin = 0; duelLose = 0 } }
  $r = Invoke-Post '/api/register' @{ account = $person.acc; pass = 'test123456'; nick = $person.nick; charId = $person.char; save = $save }
  if (-not $r.ok) { $r = Invoke-Post '/api/login' @{ account = $person.acc; pass = 'test123456' } }
  $users[$person.nick] = @{ tok = $r.token; acc = $person.acc }
  $null = Invoke-Get '/api/ping' $r.token
  "  {0,-4} token={1}" -f $person.nick, [bool]$r.token
}

'=== 2. 互相查在线状态 ==='
foreach ($nick in $users.Keys) {
  $l = Invoke-Get ("/api/duel/lookup?nick=" + [uri]::EscapeDataString('林小满')) $users[$nick].tok
  "  {0,-4} 查林小满: exists={1} online={2} busy={3} self={4} msg={5}" -f $nick, $l.exists, $l.online, $l.busy, $l.self, $l.msg
}

'=== 3. 林小满 邀 周小川 ==='
$f = Invoke-Post '/api/duel/find' @{ nick = '周小川'; levelId = 301 } $users['林小满'].tok
"  find ok={0} state={1} me={2} opp={3}" -f $f.ok, $f.room.state, $f.room.me.nick, $f.room.opp.nick
$cv = Invoke-Get '/api/duel/current' $users['周小川'].tok
"  周小川 current: state={0} side={1} 邀请者={2}" -f $cv.room.state, $cv.room.side, $cv.room.opp.nick

'=== 4. 陆小禾 也想邀 周小川（对方忙） ==='
$f2 = Invoke-Post '/api/duel/find' @{ nick = '周小川'; levelId = 301 } $users['陆小禾'].tok
"  ok={0} msg={1}" -f $f2.ok, $f2.msg

'=== 5. 周小川 接受 ==='
$ac = Invoke-Post '/api/duel/accept' @{ accept = $true } $users['周小川'].tok
"  ok={0} state={1} side={2}" -f $ac.ok, $ac.room.state, $ac.room.side

'=== 6. 双方各打一拳 ==='
$h1 = Invoke-Post '/api/duel/hit' @{ dmg = 22 } $users['林小满'].tok
$h2 = Invoke-Post '/api/duel/hit' @{ dmg = 28 } $users['周小川'].tok
"  林打周22：林视角 me={0} opp={1}" -f $h1.room.me.hp, $h1.room.opp.hp
"  周打林28：周视角 me={0} opp={1}" -f $h2.room.me.hp, $h2.room.opp.hp
$p1 = Invoke-Get '/api/duel/current' $users['林小满'].tok
$p2 = Invoke-Get '/api/duel/current' $users['周小川'].tok
"  两端一致性：林 me={0} opp={1} | 周 me={2} opp={3}" -f $p1.room.me.hp, $p1.room.opp.hp, $p2.room.me.hp, $p2.room.opp.hp

'=== 7. 答错自伤 ==='
$s1 = Invoke-Post '/api/duel/self' @{ dmg = 10; heal = 0 } $users['林小满'].tok
"  林自伤10 → 我hp={0} state={1}" -f $s1.room.me.hp, $s1.room.state

'=== 8. 打到结束 ==='
$last = $null
for ($i = 1; $i -le 6; $i++) {
  $last = Invoke-Post '/api/duel/hit' @{ dmg = 30 } $users['林小满'].tok
  "  第{0}拳 → 周hp={1} state={2} winner={3}" -f $i, $last.room.opp.hp, $last.room.state, $last.room.winner
  if ($last.room.state -eq 'end') { break }
}
$cz = Invoke-Get '/api/duel/current' $users['周小川'].tok
"  周小川视角：state={0} winner={1} 我hp={2}" -f $cz.room.state, $cz.room.winner, $cz.room.me.hp

'=== 9. 败者再打一拳（对局已结束） ==='
$dead = Invoke-Post '/api/duel/hit' @{ dmg = 30 } $users['周小川'].tok
"  ok={0} msg={1}" -f $dead.ok, $dead.msg

'=== 10. 结束后立刻再开（林 vs 陆） ==='
$re = Invoke-Post '/api/duel/find' @{ nick = '陆小禾'; levelId = 301 } $users['林小满'].tok
"  ok={0} msg={1} state={2}" -f $re.ok, $re.msg, $re.room.state

'=== 11. 同时发起：陆小禾 邀 许小舟，宋小满 邀 周小川（两局并行） ==='
$b1 = Invoke-Post '/api/duel/find' @{ nick = '许小舟'; levelId = 301 } $users['陆小禾'].tok
$b2 = Invoke-Post '/api/duel/find' @{ nick = '周小川'; levelId = 301 } $users['宋小满'].tok
"  局1 ok={0}  局2 ok={1}" -f $b1.ok, $b2.ok
$ac1 = Invoke-Post '/api/duel/accept' @{ accept = $true } $users['许小舟'].tok
$ac2 = Invoke-Post '/api/duel/accept' @{ accept = $true } $users['周小川'].tok
"  两局都 state={0} / {1}" -f $ac1.room.state, $ac2.room.state
$x = Invoke-Post '/api/duel/hit' @{ dmg = 15 } $users['陆小禾'].tok
"  局1 陆打许15 → 许hp={0}" -f $x.room.opp.hp
$cj = Invoke-Get '/api/duel/current' $users['宋小满'].tok
"  局2 宋视角：对手={0} 对手hp={1}" -f $cj.room.opp.nick, $cj.room.opp.hp

'=== 12. 许小舟 中途跑掉 ==='
$null = Invoke-Post '/api/duel/leave' @{} $users['许小舟'].tok
Start-Sleep -Milliseconds 300
$cl = Invoke-Get '/api/duel/current' $users['陆小禾'].tok
"  陆看到：state={0} winner={1}" -f $cl.room.state, $cl.room.winner

'=== 13. 无 token 访问对战接口 ==='
$anon = Invoke-Get '/api/duel/current' $null
"  ok={0} msg={1}" -f $anon.ok, $anon.msg

'=== 14. 榜单 ==='
$rk = Invoke-Get '/api/rank?type=qi' $null
"  人数={0} 前三={1}" -f $rk.list.Count, (($rk.list | Select-Object -First 3 | ForEach-Object { "$($_.rank).$($_.nick)($($_.value))" }) -join ' ')

'=== 15. 对战胜负有没有写回存档 ==='
foreach ($nick in @('林小满', '周小川')) {
  $me = Invoke-Get '/api/me' $users[$nick].tok
  "  {0} stats: duelWin={1} duelLose={2} duel={3}" -f $nick, $me.save.stats.duelWin, $me.save.stats.duelLose, $me.save.stats.duel
}
