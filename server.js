/* 信息灵境 · 联机服务端
 * 零依赖 Node.js 服务：静态托管 + 账号注册/登录 + 存档云同步 + 榜单 + 管理后台
 * 启动：node server.js   默认端口 8787（可用环境变量 PORT 覆盖）
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, '服务端数据');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PORT = parseInt(process.env.PORT || '8787', 10);

/* ---------------- 数据 ---------------- */
// 数据层：有 DATABASE_URL 用 Postgres；Node 22+ 用 SQLite；都没有才退回 db.json
const store = require('./store');
let db = store.init({ dataDir: DATA_DIR, legacyFile: DB_FILE });
function persist() { store.persist(db); }

const hash = (pass, salt) => crypto.createHash('sha256').update(String(salt) + ':' + String(pass)).digest('hex');
const uid = () => crypto.randomBytes(8).toString('hex');
const token = () => crypto.randomBytes(24).toString('hex');

function ensureAdmin() {
  if (!db.admin.hash) {
    db.admin.salt = token().slice(0, 16);
    db.admin.hash = hash('chd2861', db.admin.salt);
    persist();
    console.log('已生成管理员账号 admin / chd2861（登录后台可改）');
  }
}

/* ---------------- 工具 ---------------- */
function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2e6) raw = raw.slice(0, 2e6); });
    req.on('end', () => {
      try { resolve(JSON.parse(raw || '{}')); } catch (e) { resolve({}); }
    });
  });
}
const norm = (s) => String(s || '').trim().toLowerCase();
const nickOk = (n) => /^[\u4e00-\u9fa5A-Za-z0-9_]{2,12}$/.test(n);
const accountOk = (a) => /^[A-Za-z0-9_]{3,20}$/.test(a);
function byToken(req) {
  const h = req.headers['authorization'] || '';
  let t = h.replace(/^Bearer\s+/i, '').trim();
  if (!t) {
    try { t = new URL(req.url, 'http://x').searchParams.get('token') || ''; } catch (e) { t = ''; }
  }
  const rec = db.sessions[t];
  if (!rec) return null;
  if (rec.admin) return { user: null, token: t, admin: true };
  const u = db.users.find((x) => x.id === rec.userId);
  if (!u) return null;
  return { user: u, token: t, admin: !!rec.admin };
}
function publicUser(u) {
  return { id: u.id, account: u.account, nick: u.nick, charId: u.charId, banned: !!u.banned, createdAt: u.createdAt, lastLogin: u.lastLogin || 0 };
}
function saveOf(u) { return u.save || null; }
function statOf(u) {
  const s = u.save || {};
  const passed = s.passed ? Object.keys(s.passed).length : 0;
  const best = s.best ? Object.values(s.best).reduce((a, b) => a + (b || 0), 0) : 0;
  return { qi: s.qi || 0, soul: s.soul || 0, passed, best, answered: (s.stats && s.stats.answered) || 0 };
}

/* ---------------- 静态文件 ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
  '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};
function serveStatic(req, res, pathname) {
  let p = decodeURIComponent(pathname);
  // 纯英文短链：/game/ 等价于 /游戏/。微信、QQ 里中文路径容易被截断或转义出错
  if (p === '/game' || p === '/play') {
    res.writeHead(302, { Location: '/game/' });
    return res.end();
  }
  if (p.indexOf('/game/') === 0) p = '/' + '游戏' + p.slice(5);
  if (p === '/') {
    // 跳转到游戏页，保证相对路径（style.css / ../素材）解析正确
    res.writeHead(302, { Location: '/game/' });
    return res.end();
  }
  if (p.endsWith('/')) p += 'index.html';
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end('forbidden'); }
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('找不到：' + p);
    }
    const ext = path.extname(file).toLowerCase();
    const head = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size };
    // 改代码后立刻生效，别让浏览器拿旧缓存
    if (['.html', '.js', '.css', '.json'].includes(ext)) {
      head['Cache-Control'] = 'no-cache, must-revalidate';
      head['Last-Modified'] = st.mtime.toUTCString();
    }
    res.writeHead(200, head);
    fs.createReadStream(file).pipe(res);
  });
}

/* ---------------- API ---------------- */
// 在线表 + 对战房间（都放内存，重启即清空，够课堂用）
const ONLINE = new Map();   // userId -> 最后活跃时间
const DUELS = new Map();    // roomId -> room
const DUEL_TIMEOUT = 30000; // 邀请 30 秒不接就算过期
const REJECT_WAIT = 120000; // 被对方拒绝后，2 分钟内不能再向他发起
const REJECTS = new Map();  // "挑战者id>对手id" -> 拒绝时间
const duelClean = () => {
  const now = Date.now();
  for (const [k, t] of REJECTS) if (now - t > REJECT_WAIT) REJECTS.delete(k);
  for (const [id, r] of DUELS) {
    if (r.state === 'pending' && now - r.createdAt > DUEL_TIMEOUT) {
      r.state = 'cancelled'; r.endedAt = now;
    }
    if (now - r.createdAt > 30 * 60 * 1000) DUELS.delete(id);
  }
};
// 正在进行的对局；withRecent=true 时连「刚结束 90 秒内」的也返回，好让两端都能读到胜负
const roomOf = (uid, withRecent) => {
  const now = Date.now();
  let recent = null;
  for (const r of DUELS.values()) {
    if (r.a.uid !== uid && r.b.uid !== uid) continue;
    if (r.state !== 'end' && r.state !== 'cancelled') return r;
    if (withRecent && r.endedAt && now - r.endedAt < 90000 && (!recent || r.endedAt > recent.endedAt)) recent = r;
  }
  return withRecent ? recent : null;
};
const sideOf = (r, uid) => (r.a.uid === uid ? 'a' : r.b.uid === uid ? 'b' : null);
function roomView(r, uid) {
  const side = sideOf(r, uid);
  const me = side === 'a' ? r.a : r.b;
  const op = side === 'a' ? r.b : r.a;
  return {
    id: r.id, state: r.state, levelId: r.levelId, side,
    me: { nick: me.nick, charId: me.charId, hp: me.hp, max: me.max, combo: me.combo, correct: me.correct },
    opp: { nick: op.nick, charId: op.charId, hp: op.hp, max: op.max, combo: op.combo, correct: op.correct },
    winner: r.winner || null, left: r.leftBy || null, leftMs: Math.max(0, DUEL_TIMEOUT - (Date.now() - r.createdAt))
  };
}

async function handleApi(req, res, pathname, query) {
  const who = byToken(req);
  if (who && who.user) ONLINE.set(who.user.id, Date.now());

  // 心跳：让好友查你在不在线
  if (pathname === '/api/ping') return send(res, 200, { ok: true, t: Date.now(), on: !!(who && who.user), db: store.backendKind() });

  // 昵称查重
  if (pathname === '/api/check-nick') {
    const n = String(query.get('nick') || '').trim();
    const taken = db.users.some((u) => norm(u.nick) === norm(n));
    return send(res, 200, { ok: true, valid: nickOk(n), available: nickOk(n) && !taken, taken });
  }

  // 注册
  if (pathname === '/api/register' && req.method === 'POST') {
    const b = await readBody(req);
    const account = String(b.account || '').trim();
    const pass = String(b.pass || '');
    const nick = String(b.nick || '').trim();
    const charId = parseInt(b.charId, 10) || 1;
    if (!accountOk(account)) return send(res, 200, { ok: false, msg: '账号用 3–20 位字母、数字或下划线。' });
    if (pass.length < 6) return send(res, 200, { ok: false, msg: '密码至少 6 位。' });
    if (!nickOk(nick)) return send(res, 200, { ok: false, msg: '道号 2–12 位，只能用汉字、字母、数字或下划线。' });
    if (db.users.some((u) => norm(u.account) === norm(account))) return send(res, 200, { ok: false, msg: '这个账号已经有人用了。' });
    if (db.users.some((u) => norm(u.nick) === norm(nick))) return send(res, 200, { ok: false, msg: '这个道号已经被占用，换一个吧。' });
    const salt = token().slice(0, 16);
    const u = {
      id: uid(), account, salt, hash: hash(pass, salt), nick, charId,
      save: b.save || null, createdAt: Date.now(), lastLogin: Date.now(), banned: false
    };
    db.users.push(u);
    const t = token();
    db.sessions[t] = { userId: u.id, createdAt: Date.now() };
    persist();
    return send(res, 200, { ok: true, token: t, user: publicUser(u), save: saveOf(u) });
  }

  // 登录
  if (pathname === '/api/login' && req.method === 'POST') {
    const b = await readBody(req);
    const account = String(b.account || '').trim();
    const pass = String(b.pass || '');
    const u = db.users.find((x) => norm(x.account) === norm(account));
    if (!u || hash(pass, u.salt) !== u.hash) return send(res, 200, { ok: false, msg: '账号或密码不对。' });
    if (u.banned) return send(res, 200, { ok: false, msg: '这个账号已被管理员停用，请联系老师。' });
    u.lastLogin = Date.now();
    const t = token();
    db.sessions[t] = { userId: u.id, createdAt: Date.now() };
    persist();
    return send(res, 200, { ok: true, token: t, user: publicUser(u), save: saveOf(u) });
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    if (who) { delete db.sessions[who.token]; persist(); }
    return send(res, 200, { ok: true });
  }

  // 当前账号
  if (pathname === '/api/me') {
    if (!who || !who.user) return send(res, 401, { ok: false, msg: '未登录' });
    if (who.user.banned) return send(res, 403, { ok: false, msg: '账号已停用' });
    return send(res, 200, { ok: true, user: publicUser(who.user), save: saveOf(who.user), rank: myRank(who.user) });
  }

  // 云同步存档
  if (pathname === '/api/save' && req.method === 'POST') {
    if (!who || !who.user) return send(res, 401, { ok: false, msg: '未登录' });
    if (who.user.banned) return send(res, 403, { ok: false, msg: '账号已停用' });
    const b = await readBody(req);
    if (!b.save || typeof b.save !== 'object') return send(res, 200, { ok: false, msg: '存档格式不对' });
    who.user.save = b.save;
    who.user.savedAt = Date.now();
    persist();
    return send(res, 200, { ok: true, savedAt: who.user.savedAt });
  }

  // 榜单
  if (pathname === '/api/rank') {
    const type = String(query.get('type') || 'qi');
    const lanes = {
      qi: (u) => statOf(u).qi,
      soul: (u) => statOf(u).soul,
      passed: (u) => statOf(u).passed,
      answered: (u) => statOf(u).answered
    };
    const pick = lanes[type] || lanes.qi;
    const list = db.users.filter((u) => !u.banned)
      .map((u) => ({ id: u.id, nick: u.nick, charId: u.charId, value: pick(u) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 30)
      .map((x, i) => Object.assign(x, { rank: i + 1 }));
    let me = null;
    if (who && who.user) {
      const all = db.users.filter((u) => !u.banned).map((u) => ({ id: u.id, value: pick(u) })).sort((a, b) => b.value - a.value);
      const idx = all.findIndex((x) => x.id === who.user.id);
      if (idx >= 0) me = { rank: idx + 1, value: all[idx].value, total: all.length };
    }
    return send(res, 200, { ok: true, type, list, me });
  }

  /* ---------- 在线对战 ---------- */
  if (pathname.startsWith('/api/duel/')) {
    if (!who || !who.user) return send(res, 401, { ok: false, msg: '请先登录再对战' });
    const u = who.user;
    duelClean();

    // 查找对手（按道号）
    if (pathname === '/api/duel/lookup') {
      const n = String(query.get('nick') || '').trim();
      if (!nickOk(n)) return send(res, 200, { ok: false, msg: '道号 2–12 位，写完整再查。' });
      const op = db.users.find((x) => norm(x.nick) === norm(n));
      if (!op) return send(res, 200, { ok: true, exists: false, online: false, msg: '灵境里没有这个道号。' });
      const last = ONLINE.get(op.id) || 0;
      const online = Date.now() - last < 120000;
      const busy = !!roomOf(op.id);
      return send(res, 200, {
        ok: true, exists: true, online, busy, nick: op.nick, charId: op.charId,
        self: op.id === u.id,
        msg: op.id === u.id ? '这是你自己的道号。' : online ? (busy ? '对方正在对战中。' : '在线上，可以发起。') : '对方不在线，等他上线再来。'
      });
    }

    // 在线同修名单（谁在、谁空闲）
    if (pathname === '/api/duel/online') {
      const now = Date.now();
      const list = db.users
        .filter((x) => !x.banned && x.id !== u.id && now - (ONLINE.get(x.id) || 0) < 120000)
        .map((x) => ({ nick: x.nick, charId: x.charId || 1, qi: statOf(x).qi, busy: !!roomOf(x.id) }))
        .sort((p, q) => q.qi - p.qi)
        .slice(0, 30);
      return send(res, 200, { ok: true, list, total: list.length });
    }

    // 发起对战
    if (pathname === '/api/duel/find' && req.method === 'POST') {
      const b = await readBody(req);
      const n = String(b.nick || '').trim();
      const op = db.users.find((x) => norm(x.nick) === norm(n));
      if (!op) return send(res, 200, { ok: false, msg: '灵境里没有这个道号。' });
      if (op.id === u.id) return send(res, 200, { ok: false, msg: '不能和自己对战。' });
      if (op.banned) return send(res, 200, { ok: false, msg: '对方账号已停用。' });
      // 对方刚拒绝过：2 分钟内不能再发，避免追着邀
      const key = u.id + '>' + op.id;
      const rej = REJECTS.get(key) || 0;
      const left = Math.ceil((REJECT_WAIT - (Date.now() - rej)) / 1000);
      if (left > 0) {
        return send(res, 200, { ok: false, waitSec: left, msg: '对方刚才拒绝了你，还要等 ' + left + ' 秒才能再邀请。' });
      }
      if (Date.now() - (ONLINE.get(op.id) || 0) > 120000) return send(res, 200, { ok: false, msg: '对方不在线，等他进游戏再来。' });
      if (roomOf(op.id)) return send(res, 200, { ok: false, msg: '对方正在和别人对战。' });
      if (roomOf(u.id)) return send(res, 200, { ok: false, msg: '你还有一局没结束。' });
      const r = {
        id: uid() + uid(), levelId: parseInt(b.levelId, 10) || 301,
        state: 'pending', createdAt: Date.now(), winner: null,
        a: { uid: u.id, nick: u.nick, charId: u.charId || 1, hp: 100, max: 100, combo: 0, correct: 0 },
        b: { uid: op.id, nick: op.nick, charId: op.charId || 1, hp: 100, max: 100, combo: 0, correct: 0 }
      };
      DUELS.set(r.id, r);
      return send(res, 200, { ok: true, room: roomView(r, u.id) });
    }

    // 我当前的对局（含刚结束的，用来读胜负；含被邀请）
    if (pathname === '/api/duel/current') {
      const r = roomOf(u.id, true);
      if (!r) return send(res, 200, { ok: true, room: null });
      return send(res, 200, { ok: true, room: roomView(r, u.id) });
    }

    // 接受 / 拒绝邀请
    if (pathname === '/api/duel/accept' && req.method === 'POST') {
      const b = await readBody(req);
      const r = roomOf(u.id);
      if (!r || r.state !== 'pending') return send(res, 200, { ok: false, msg: '邀请已经过期了。' });
      if (sideOf(r, u.id) !== 'b') return send(res, 200, { ok: false, msg: '这局不是你被邀请。' });
      if (b.accept === false) {
        r.state = 'cancelled'; r.endedAt = Date.now();
        REJECTS.set(r.a.uid + '>' + r.b.uid, Date.now()); // 记一笔：2 分钟内别再邀我
        return send(res, 200, { ok: true, room: roomView(r, u.id) });
      }
      REJECTS.delete(r.a.uid + '>' + r.b.uid);
      r.state = 'playing';
      r.startedAt = Date.now();
      return send(res, 200, { ok: true, room: roomView(r, u.id) });
    }

    // 打中对方 / 自己被反噬
    if ((pathname === '/api/duel/hit' || pathname === '/api/duel/self') && req.method === 'POST') {
      const b = await readBody(req);
      const r = roomOf(u.id);
      if (!r || r.state !== 'playing') return send(res, 200, { ok: false, msg: '对局不在进行中。' });
      const side = sideOf(r, u.id);
      const dmg = Math.max(0, Math.min(60, parseInt(b.dmg, 10) || 0));
      if (pathname === '/api/duel/hit') {
        const op = side === 'a' ? r.b : r.a;
        op.hp = Math.max(0, op.hp - dmg);
        if (op.hp <= 0) { r.state = 'end'; r.winner = side; r.endedAt = Date.now(); }
      } else {
        const me = side === 'a' ? r.a : r.b;
        const heal = Math.max(0, Math.min(60, parseInt(b.heal, 10) || 0));
        if (heal) me.hp = Math.min(me.max, me.hp + heal);
        me.hp = Math.max(0, me.hp - dmg);
        if (me.hp <= 0) { r.state = 'end'; r.winner = side === 'a' ? 'b' : 'a'; r.endedAt = Date.now(); }
      }
      return send(res, 200, { ok: true, room: roomView(r, u.id) });
    }

    // 退出对局
    if (pathname === '/api/duel/leave' && req.method === 'POST') {
      const r = roomOf(u.id);
      if (r && (r.state === 'pending' || r.state === 'playing')) {
        r.state = 'end';
        r.winner = null;
        r.endedAt = Date.now();
        r.leftBy = sideOf(r, u.id);
      }
      return send(res, 200, { ok: true });
    }
  }

  /* ---------- 管理后台 ---------- */
  if (pathname === '/api/admin/login' && req.method === 'POST') {
    const b = await readBody(req);
    if (String(b.account || '') !== db.admin.account || hash(String(b.pass || ''), db.admin.salt) !== db.admin.hash) {
      return send(res, 200, { ok: false, msg: '管理员账号或密码不对。' });
    }
    const t = token();
    db.sessions[t] = { admin: true, createdAt: Date.now() };
    persist();
    return send(res, 200, { ok: true, token: t });
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!who || !who.admin) return send(res, 401, { ok: false, msg: '需要管理员登录' });

    if (pathname === '/api/admin/overview') {
      const users = db.users;
      const today = new Date(); today.setHours(0, 0, 0, 0);
      return send(res, 200, {
        ok: true,
        total: users.length,
        banned: users.filter((u) => u.banned).length,
        activeToday: users.filter((u) => (u.lastLogin || 0) >= today.getTime()).length,
        totalQi: users.reduce((a, u) => a + statOf(u).qi, 0),
        top: users.filter((u) => !u.banned).map((u) => ({ nick: u.nick, charId: u.charId, ...statOf(u) }))
          .sort((a, b) => b.qi - a.qi).slice(0, 10)
      });
    }

    if (pathname === '/api/admin/users') {
      const q = norm(query.get('q') || '');
      const list = db.users
        .filter((u) => !q || norm(u.nick).includes(q) || norm(u.account).includes(q))
        .map((u) => Object.assign(publicUser(u), statOf(u), { savedAt: u.savedAt || 0 }))
        .sort((a, b) => (b.lastLogin || 0) - (a.lastLogin || 0));
      return send(res, 200, { ok: true, list });
    }

    if (pathname === '/api/admin/action' && req.method === 'POST') {
      const b = await readBody(req);
      const u = db.users.find((x) => x.id === b.id);
      if (!u) return send(res, 200, { ok: false, msg: '找不到这个玩家' });
      const act = String(b.action || '');
      if (act === 'ban') u.banned = true;
      else if (act === 'unban') u.banned = false;
      else if (act === 'rename') {
        const n = String(b.value || '').trim();
        if (!nickOk(n)) return send(res, 200, { ok: false, msg: '道号格式不对（2–12 位）' });
        if (db.users.some((x) => x.id !== u.id && norm(x.nick) === norm(n))) return send(res, 200, { ok: false, msg: '这个道号已被占用' });
        u.nick = n;
      } else if (act === 'resetpass') {
        const np = String(b.value || '');
        if (np.length < 6) return send(res, 200, { ok: false, msg: '新密码至少 6 位' });
        u.salt = token().slice(0, 16);
        u.hash = hash(np, u.salt);
      } else if (act === 'setaccount') {
        const na = String(b.value || '').trim();
        if (!accountOk(na)) return send(res, 200, { ok: false, msg: '账号用 3–20 位字母、数字或下划线' });
        if (db.users.some((x) => x.id !== u.id && norm(x.account) === norm(na))) return send(res, 200, { ok: false, msg: '这个账号已经有人用了' });
        // 改账号后原登录态失效，学生要用新账号重新登录
        u.account = na;
        Object.keys(db.sessions).forEach((k) => { if (db.sessions[k].userId === u.id) delete db.sessions[k]; });
      } else if (act === 'resetsave') {
        u.save = null;
      } else if (act === 'delete') {
        db.users = db.users.filter((x) => x.id !== u.id);
        Object.keys(db.sessions).forEach((k) => { if (db.sessions[k].userId === u.id) delete db.sessions[k]; });
        ONLINE.delete(u.id);
        for (const [rid, r] of DUELS) {
          if (r.a.uid === u.id || r.b.uid === u.id) { r.state = 'end'; r.endedAt = Date.now(); }
        }
      } else return send(res, 200, { ok: false, msg: '未知操作' });
      persist();
      return send(res, 200, { ok: true });
    }

    if (pathname === '/api/admin/pass' && req.method === 'POST') {
      const b = await readBody(req);
      if (hash(String(b.old || ''), db.admin.salt) !== db.admin.hash) return send(res, 200, { ok: false, msg: '原密码不对' });
      const np = String(b.new || '');
      if (np.length < 8) return send(res, 200, { ok: false, msg: '新密码至少 8 位' });
      db.admin.salt = token().slice(0, 16);
      db.admin.hash = hash(np, db.admin.salt);
      persist();
      return send(res, 200, { ok: true });
    }
  }

  return send(res, 404, { ok: false, msg: '没有这个接口：' + pathname });
}

function myRank(u) {
  const all = db.users.filter((x) => !x.banned).sort((a, b) => statOf(b).qi - statOf(a).qi);
  const idx = all.findIndex((x) => x.id === u.id);
  return { rank: idx < 0 ? null : idx + 1, total: all.length, qi: statOf(u).qi };
}

/* ---------------- 启动 ---------------- */
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
    });
    return res.end();
  }
  if (u.pathname.startsWith('/api/')) {
    handleApi(req, res, u.pathname, u.searchParams).catch((e) => {
      console.error(e);
      send(res, 500, { ok: false, msg: '服务器出错：' + e.message });
    });
    return;
  }
  if (u.pathname === '/admin') { return serveStatic(req, res, '/admin.html'); }
  serveStatic(req, res, u.pathname);
});

// 监听所有网卡，局域网和外网都能连；只想本机用可以设 HOST=127.0.0.1
// 云端平台有时会把 HOST 写成 "[::]" 之类的形式，Node 会把它当域名解析而崩溃，这里统一纠正
let HOST = String(process.env.HOST || '0.0.0.0').trim().replace(/^\[|\]$/g, '');
if (!HOST || HOST === '::' || HOST === '::0' || HOST === ':' || HOST.indexOf('::') === 0) HOST = '0.0.0.0';
function startServer() {
  server.listen(PORT, HOST, () => {
    const os = require('os');
    const v4 = [], v6 = [];
    Object.keys(os.networkInterfaces()).forEach((name) => {
      (os.networkInterfaces()[name] || []).forEach((it) => {
        if (it.family === 'IPv4' && !it.internal) v4.push(it.address);
        if (it.family === 'IPv6' && !it.internal && it.address.indexOf('fe80') !== 0) v6.push(it.address);
      });
    });
    console.log('信息灵境联机服务已启动（监听 ' + HOST + ':' + PORT + '）：');
    console.log('  本机地址   http://127.0.0.1:' + PORT + '/game/');
    v4.forEach((ip) => console.log('  局域网     http://' + ip + ':' + PORT + '/game/'));
    v6.forEach((ip) => console.log('  外网IPv6   http://[' + ip + ']:' + PORT + '/game/'));
    console.log('  管理后台   http://127.0.0.1:' + PORT + '/admin');
    console.log('  数据后端   ' + store.backendKind() + (store.backendKind() === 'json' ? '（' + DB_FILE + '）' : ''));
  });
}

// 先把数据层拉起来（Postgres 要建表、读数据），再开始接请求
store.pgReady().then((loaded) => {
  if (loaded) db = loaded;
  ensureAdmin();
  startServer();
}).catch((e) => {
  console.error('数据层初始化失败：' + e.message);
  ensureAdmin();
  startServer();
});
