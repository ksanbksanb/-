/* 信息灵境 · 数据层
 * 一套接口，三种后端，按环境自动挑：
 *   1) Postgres —— 有 DATABASE_URL 就用（云端持久，重启/重新部署都不丢）
 *   2) SQLite   —— Node 22+ 内置 node:sqlite，落在 服务端数据/xinlingjing.db（本地/校园内网）
 *   3) JSON     —— 兜底，还是原来的 db.json（老 Node 或不装任何依赖时）
 * 对外只有两个函数：
 *   const db = store.init({ dataDir, legacyFile })   // 读数据（空库会自动导入旧的 db.json）
 *   store.persist(db)                                // 存数据（内部防抖，调用方不用等）
 */
const fs = require('fs');
const path = require('path');

function blankDB() {
  return { users: [], sessions: {}, admin: { account: 'admin', salt: '', hash: '' }, createdAt: Date.now() };
}

/* ---------------- 行 ↔ 对象 ---------------- */
const toRow = (u) => ({
  id: u.id, account: u.account, nick: u.nick, salt: u.salt || '', hash: u.hash || '',
  char_id: u.charId || 1, save: u.save ? JSON.stringify(u.save) : null,
  created_at: u.createdAt || 0, last_login: u.lastLogin || 0,
  banned: u.banned ? 1 : 0, saved_at: u.savedAt || 0
});
const fromRow = (r) => {
  let save = null;
  if (r.save) { try { save = JSON.parse(r.save); } catch (e) { save = null; } }
  return {
    id: r.id, account: r.account, nick: r.nick, salt: r.salt, hash: r.hash,
    charId: Number(r.char_id) || 1, save,
    createdAt: Number(r.created_at) || 0, lastLogin: Number(r.last_login) || 0,
    banned: !!Number(r.banned), savedAt: Number(r.saved_at) || 0
  };
};

/* ================= 1. SQLite ================= */
function openSqlite(file) {
  let DatabaseSync;
  try { DatabaseSync = require('node:sqlite').DatabaseSync; } catch (e) { return null; }
  if (!DatabaseSync) return null;
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode=WAL;');
  d.exec(`
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE, nick TEXT NOT NULL,
      salt TEXT, hash TEXT, char_id INTEGER DEFAULT 1, save TEXT,
      created_at INTEGER, last_login INTEGER, banned INTEGER DEFAULT 0, saved_at INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT, is_admin INTEGER DEFAULT 0, created_at INTEGER);
    CREATE TABLE IF NOT EXISTS admin(account TEXT PRIMARY KEY, salt TEXT, hash TEXT);
    CREATE INDEX IF NOT EXISTS idx_users_account ON users(account);
    CREATE INDEX IF NOT EXISTS idx_users_nick ON users(nick);
  `);
  return {
    kind: 'sqlite',
    file,
    load() {
      const out = blankDB();
      out.users = d.prepare('SELECT * FROM users').all().map(fromRow);
      d.prepare('SELECT * FROM sessions').all().forEach((s) => {
        out.sessions[s.token] = { userId: s.user_id || undefined, admin: s.is_admin ? true : undefined, createdAt: Number(s.created_at) || 0 };
        if (!s.is_admin) delete out.sessions[s.token].admin;
      });
      const a = d.prepare('SELECT * FROM admin WHERE account = ?').get('admin');
      if (a) out.admin = { account: a.account, salt: a.salt, hash: a.hash };
      return out;
    },
    save(db) {
      d.exec('BEGIN');
      try {
        const up = d.prepare(`INSERT INTO users(id,account,nick,salt,hash,char_id,save,created_at,last_login,banned,saved_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(id) DO UPDATE SET account=excluded.account,nick=excluded.nick,salt=excluded.salt,hash=excluded.hash,
            char_id=excluded.char_id,save=excluded.save,created_at=excluded.created_at,last_login=excluded.last_login,
            banned=excluded.banned,saved_at=excluded.saved_at`);
        db.users.forEach((u) => { const r = toRow(u); up.run(r.id, r.account, r.nick, r.salt, r.hash, r.char_id, r.save, r.created_at, r.last_login, r.banned, r.saved_at); });
        const ids = db.users.map((u) => u.id);
        if (ids.length) d.prepare(`DELETE FROM users WHERE id NOT IN (${ids.map(() => '?').join(',')})`).run(...ids);
        else d.exec('DELETE FROM users');
        d.exec('DELETE FROM sessions');
        const si = d.prepare('INSERT OR REPLACE INTO sessions(token,user_id,is_admin,created_at) VALUES(?,?,?,?)');
        Object.keys(db.sessions).forEach((t) => {
          const s = db.sessions[t] || {};
          si.run(t, s.userId || null, s.admin ? 1 : 0, s.createdAt || 0);
        });
        d.prepare('INSERT OR REPLACE INTO admin(account,salt,hash) VALUES(?,?,?)')
          .run(db.admin.account || 'admin', db.admin.salt || '', db.admin.hash || '');
        d.exec('COMMIT');
      } catch (e) {
        try { d.exec('ROLLBACK'); } catch (e2) { }
        throw e;
      }
    }
  };
}

/* ================= 2. Postgres ================= */
function openPg(url) {
  let pg;
  try { pg = require('pg'); } catch (e) { console.log('[数据层] 没装 pg，跳过 Postgres'); return null; }
  const needSsl = !/localhost|127\.0\.0\.1/.test(url);
  const pool = new pg.Pool({ connectionString: url, ssl: needSsl ? { rejectUnauthorized: false } : false, max: 4 });
  const q = (sql, args) => pool.query(sql, args);
  return {
    kind: 'postgres',
    async migrate() {
      await q(`CREATE TABLE IF NOT EXISTS users(
        id TEXT PRIMARY KEY, account TEXT NOT NULL UNIQUE, nick TEXT NOT NULL,
        salt TEXT, hash TEXT, char_id INTEGER DEFAULT 1, save TEXT,
        created_at BIGINT, last_login BIGINT, banned INTEGER DEFAULT 0, saved_at BIGINT)`);
      await q('CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id TEXT, is_admin INTEGER DEFAULT 0, created_at BIGINT)');
      await q('CREATE TABLE IF NOT EXISTS admin(account TEXT PRIMARY KEY, salt TEXT, hash TEXT)');
      await q('CREATE INDEX IF NOT EXISTS idx_users_account ON users(account)');
    },
    async load() {
      const out = blankDB();
      out.users = (await q('SELECT * FROM users')).rows.map(fromRow);
      (await q('SELECT * FROM sessions')).rows.forEach((s) => {
        out.sessions[s.token] = { userId: s.user_id || undefined, createdAt: Number(s.created_at) || 0 };
        if (s.is_admin) out.sessions[s.token].admin = true; else delete out.sessions[s.token].userId || 0;
      });
      const a = (await q('SELECT * FROM admin WHERE account = $1', ['admin'])).rows[0];
      if (a) out.admin = { account: a.account, salt: a.salt, hash: a.hash };
      return out;
    },
    async save(db) {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        for (const u of db.users) {
          const r = toRow(u);
          await c.query(`INSERT INTO users(id,account,nick,salt,hash,char_id,save,created_at,last_login,banned,saved_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
            ON CONFLICT(id) DO UPDATE SET account=EXCLUDED.account,nick=EXCLUDED.nick,salt=EXCLUDED.salt,hash=EXCLUDED.hash,
              char_id=EXCLUDED.char_id,save=EXCLUDED.save,created_at=EXCLUDED.created_at,last_login=EXCLUDED.last_login,
              banned=EXCLUDED.banned,saved_at=EXCLUDED.saved_at`,
            [r.id, r.account, r.nick, r.salt, r.hash, r.char_id, r.save, r.created_at, r.last_login, r.banned, r.saved_at]);
        }
        const ids = db.users.map((u) => u.id);
        if (ids.length) await c.query('DELETE FROM users WHERE NOT (id = ANY($1::text[]))', [ids]);
        else await c.query('DELETE FROM users');
        await c.query('DELETE FROM sessions');
        for (const t of Object.keys(db.sessions)) {
          const s = db.sessions[t] || {};
          await c.query('INSERT INTO sessions(token,user_id,is_admin,created_at) VALUES($1,$2,$3,$4)',
            [t, s.userId || null, s.admin ? 1 : 0, s.createdAt || 0]);
        }
        await c.query('INSERT INTO admin(account,salt,hash) VALUES($1,$2,$3) ON CONFLICT(account) DO UPDATE SET salt=EXCLUDED.salt,hash=EXCLUDED.hash',
          [db.admin.account || 'admin', db.admin.salt || '', db.admin.hash || '']);
        await c.query('COMMIT');
      } catch (e) {
        try { await c.query('ROLLBACK'); } catch (e2) { }
        throw e;
      } finally { c.release(); }
    }
  };
}

/* ================= 3. JSON ================= */
function openJson(file) {
  return {
    kind: 'json',
    file,
    load() {
      const out = blankDB();
      if (fs.existsSync(file)) {
        try { Object.assign(out, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (e) { }
      }
      return out;
    },
    save(db) { fs.writeFileSync(file, JSON.stringify(db, null, 1)); }
  };
}

/* ================= 对外接口 ================= */
let backend = null;
let saveTimer = null;
let dirty = false;
let busy = false;

function init(opt) {
  const dataDir = opt.dataDir;
  const legacy = opt.legacyFile;
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });

  const url = process.env.DATABASE_URL || '';
  if (url) backend = openPg(url);
  if (!backend) {
    try { backend = openSqlite(opt.dbFile || path.join(dataDir, 'xinlingjing.db')); } catch (e) { backend = null; }
  }
  if (!backend) backend = openJson(legacy);

  let db;
  if (backend.kind === 'postgres') {
    // Postgres 是异步的：先把表建好、把数据读出来，再让服务开始接请求
    global.__xljPgReady = (async () => {
      await backend.migrate();
      db = await backend.load();
      if (!db.users.length && fs.existsSync(legacy)) {
        try {
          const old = JSON.parse(fs.readFileSync(legacy, 'utf8'));
          db = Object.assign(blankDB(), old);
          await backend.save(db);
          console.log('[数据层] 已把旧 db.json 导入 Postgres');
        } catch (e) { console.log('[数据层] 导入旧 db.json 失败：' + e.message); }
      }
      return db;
    })();
    db = blankDB();               // 先把实例交出去，等 ready 后回填
  } else {
    db = backend.load();
    if (!db.users.length && backend.kind === 'sqlite' && fs.existsSync(legacy)) {
      try {
        const old = JSON.parse(fs.readFileSync(legacy, 'utf8'));
        db = Object.assign(blankDB(), old);
        backend.save(db);
        console.log('[数据层] 已把旧 db.json 导入 SQLite');
      } catch (e) { console.log('[数据层] 导入旧 db.json 失败：' + e.message); }
    }
  }
  console.log('[数据层] 后端：' + backend.kind + (backend.file ? '（' + backend.file + '）' : '（DATABASE_URL）'));
  return db;
}

function persist(db) {
  const b = backend;
  if (!b) return;
  dbRef = db;                   // 记住当前实例：server.js 启动就绪后可能整体换掉 db
  if (b.kind === 'postgres') {
    dirty = true;
    flush();                    // 异步写，失败只记日志，不阻塞请求
    return;
  }
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { b.save(db); } catch (e) { console.error('[数据层] 写入失败：' + e.message); }
  }, 120);
}

async function flush() {
  if (busy || !dirty) return;
  busy = true; dirty = false;
  try { await backend.save(currentDb()); } catch (e) { console.error('[数据层] 写入失败：' + e.message); }
  busy = false;
  if (dirty) setTimeout(flush, 150);
}

let dbRef = null;
function currentDb() { return dbRef || blankDB(); }

module.exports = {
  init,
  persist,
  backendKind: () => (backend ? backend.kind : 'none'),
  pgReady: () => (global.__xljPgReady || Promise.resolve(null)),
  current: () => dbRef
};
