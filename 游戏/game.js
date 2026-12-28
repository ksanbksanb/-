// 信息灵境 · 游戏逻辑
(function () {
  'use strict';
  const GD = window.GD;
  const KEY = 'xinlingjing-save-v1';
  const LEVEL_PER_REALM = 300;

  /* ---------------- 联机（网游）层 ---------------- */
  const NET = {
    on: location.protocol === 'http:' || location.protocol === 'https:',
    token: localStorage.getItem('xlj-token') || '',
    user: null
  };
  function api(path, body, method) {
    const opt = { method: method || (body ? 'POST' : 'GET'), headers: {} };
    if (body) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    if (NET.token) opt.headers['Authorization'] = 'Bearer ' + NET.token;
    return fetch(path, opt)
      .then((r) => r.json())
      .catch(() => ({ ok: false, msg: '连不上联机服务，请确认服务器已启动。' }));
  }
  let syncTimer = null;
  let authWarned = false;
  function dropToken() {
    NET.token = '';
    NET.user = null;
    try { localStorage.removeItem('xlj-token'); } catch (e) { }
  }
  function cloudSave() {
    if (!NET.on || !NET.token || !S) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      api('/api/save', { save: S }).then((r) => {
        if (r.ok) return;
        console.warn('云同步失败：', r.msg);
        // 登录态失效：不能装作同步成功，否则换台电脑就找不到这个账号
        if (r.msg && r.msg.indexOf('未登录') >= 0) {
          dropToken();
          if (!authWarned) {
            authWarned = true;
            alert('登录状态已失效，本机进度先存着。请回标题页重新登录，登录后进度会自动接上。');
          }
        }
      });
    }, 800);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  /* ---------------- 状态 ---------------- */
  let S = null;
  const $ = (id) => document.getElementById(id);
  const qs = (sel, root) => (root || document).querySelector(sel);
  const qsa = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  function blankState() {
    return {
      name: '', charId: 0, qi: 0, soul: 0, realmIdx: 0,
      nodes: {}, passed: {}, best: {},
      items: {}, litBonus: {}, itemsGift: false, storySeen: {}, plot: {}, plotBonus: 0,
      recentQ: [], seenRegions: { fanchen: 1 },
      demons: [], lits: {},
      daily: { date: '', t: { c: 0, combo: 0, pass: 0 }, got: {} },
      stats: { answered: 0, correct: 0, used: 0, battles: 0, wins: 0, bestCombo: 0, drops: 0,
        duelGames: 0, duelWins: 0, passed: 0 },
      settings: { bgm: false, sfx: true, vol: 50 },
      createdAt: Date.now()
    };
  }
  function mergeState(obj) {
    const b = blankState();
    const s = obj || {};
    return Object.assign(b, s, {
      items: Object.assign({}, b.items, s.items || {}),
      litBonus: Object.assign({}, b.litBonus, s.litBonus || {}),
      storySeen: Object.assign({}, b.storySeen, s.storySeen || {}),
      plot: Object.assign({}, b.plot, s.plot || {}),
      stats: Object.assign({}, b.stats, s.stats || {}),
      recentQ: Array.isArray(s.recentQ) ? s.recentQ.slice(-40) : [],
      seenRegions: Object.assign({ fanchen: 1 }, s.seenRegions || {}),
      demons: Array.isArray(s.demons) ? s.demons.slice(0, 20) : [],
      lits: Object.assign({}, s.lits || {}),
      daily: (function () {
        const d = Object.assign({ date: '', t: {}, got: {} }, s.daily || {});
        d.t = Object.assign({ c: 0, combo: 0, pass: 0 }, d.t || {});
        d.got = Object.assign({}, d.got || {});
        return d;
      })(),
      settings: Object.assign({ bgm: false, sfx: true, vol: 50 }, s.settings || {})
    });
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object') return null;
      return mergeState(s);
    } catch (e) { return null; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { }
    cloudSave();
  }

  /* ---------------- 音频 ---------------- */
  const bgmEl = new Audio();
  bgmEl.loop = true;
  let curBgm = '';
  const sfxCache = {};
  function sfx(name) {
    if (!S || !S.settings.sfx) return;
    let a = sfxCache[name];
    if (!a) { a = new Audio(GD.sfx[name]); sfxCache[name] = a; }
    try {
      a.volume = (S.settings.vol / 100) * 0.9;
      a.currentTime = 0;
      a.play().catch(() => { });
    } catch (e) { }
  }
  function bgm(name) {
    const src = GD.bgm[name];
    if (!S || !S.settings.bgm) { bgmEl.pause(); curBgm = name; return; }
    if (curBgm === name && !bgmEl.paused) { bgmEl.volume = (S.settings.vol / 100) * 0.5; return; }
    curBgm = name;
    bgmEl.src = src;
    bgmEl.volume = (S.settings.vol / 100) * 0.5;
    bgmEl.play().catch(() => { });
  }
  function applyAudioSettings() {
    if (!S.settings.bgm) bgmEl.pause();
    else if (curBgm) bgm(curBgm);
    bgmEl.volume = (S.settings.vol / 100) * 0.5;
  }

  /* ---------------- 通用 ---------------- */
  function show(id) {
    qsa('.screen').forEach((s) => s.classList.remove('active'));
    const el = $(id);
    if (el) el.classList.add('active');
  }
  function charOf(id) { return GD.chars.find((c) => c.id === id) || GD.chars[0]; }
  function regionOf(id) { return GD.regions.find((r) => r.id === id) || GD.regions[0]; }
  function levelsOf(region) {
    const id = region && region.id ? region.id : region;
    return GD.levels.filter((l) => l.region === id);
  }
  function realmName(lv) {
    const names = ['一层', '二层', '三层', '四层', '五层', '六层', '七层', '八层'];
    return names[Math.min(Math.max(1, lv) - 1, 7)] || '八层';
  }
  const REALMS = [
    { name: '引气', region: 'fanchen' },
    { name: '筑基', region: 'lingmai' },
    { name: '金丹', region: 'jianzhong' },
    { name: '元婴', region: 'shuji' }
  ];
  const TRIAL_PASS = 5;   // 单元练习达标线：每关试炼至少答对 5 题
  // 等级：每通关一关 +1 级
  function playerLv() {
    const passed = Object.keys(S.passed || {}).length;
    return Math.min(32, 1 + passed);
  }
  function passedIn(regionId) {
    return levelsOf(regionId).filter((l) => S.passed[l.id]).length;
  }
  // 当前大境界与层数：大境界看突破次数，层数看本单元通关进度
  function realmState() {
    const idx = Math.min(3, S.realmIdx || 0);
    const r = REALMS[idx];
    const all = levelsOf(r.region).length;
    const n = passedIn(r.region);
    const layer = Math.min(8, n + 1);
    return { idx, name: r.name, region: r.region, n, all, layer, full: n >= all };
  }
  function bigRealm() { return realmState().name; }
  // 单元练习是否达标：全关通关 + 每关试炼都答对过 5 题以上
  function unitCheck(regionId) {
    const ls = levelsOf(regionId);
    const cleared = ls.filter((l) => S.passed[l.id]).length;
    const trialed = ls.filter((l) => (S.best[l.id] || 0) >= TRIAL_PASS).length;
    return { total: ls.length, cleared, trialed, ok: cleared >= ls.length && trialed >= ls.length };
  }
  function canBreak() {
    const r = realmState();
    return r.idx < 3 && unitCheck(r.region).ok;
  }

  /* ---------------- 突破（渡劫） ---------------- */
  function openBreak() {
    const rs = realmState();
    const uc = unitCheck(rs.region);
    const r = regionOf(rs.region);
    const next = REALMS[Math.min(3, rs.idx + 1)];
    $('bk-title').textContent = rs.idx >= 3 ? '已 至 圆 满' : `渡劫 · 由 ${rs.name} 入 ${next.name}`;
    $('bk-sub').textContent = rs.idx >= 3
      ? '四个单元都通了，元婴八层已是这一部能到的最高处。'
      : `要渡这一劫，先把「${r.name} · ${r.grade}年级」这一单元练透：每题都做过，每题都答对过 ${TRIAL_PASS} 题以上。`;
    $('bk-list').innerHTML = `
      <div class="bk-row ${uc.cleared >= uc.total ? 'ok' : ''}">
        <b>${uc.cleared >= uc.total ? '✓' : '·'}</b>
        <span>本单元关卡通关</span><em>${uc.cleared} / ${uc.total}</em>
      </div>
      <div class="bk-row ${uc.trialed >= uc.total ? 'ok' : ''}">
        <b>${uc.trialed >= uc.total ? '✓' : '·'}</b>
        <span>本单元试炼达标（每关答对 ≥ ${TRIAL_PASS} 题）</span><em>${uc.trialed} / ${uc.total}</em>
      </div>`;
    $('bk-big').textContent = rs.idx >= 3 ? '圆满' : `${rs.name} → ${next.name}`;
    const ok = rs.idx < 3 && uc.ok;
    $('bk-go').disabled = !ok;
    $('bk-msg').textContent = rs.idx >= 3 ? '这一部到此为止。'
      : ok ? '条件都够了，可以渡劫。' : '哪一条还没满，就去补哪一条。';
    $('break-modal').classList.add('on');
    sfx('page');
  }
  function doBreak() {
    if (!canBreak()) return;
    const rs = realmState();
    const next = REALMS[rs.idx + 1];
    S.realmIdx = rs.idx + 1;
    S.realmBonus = (S.realmBonus || 0) + 1;
    S.qi += 60;
    save();
    sfx('up');
    flashFx();
    $('bk-big').textContent = `入 ${next.name}`;
    $('bk-msg').textContent = `渡劫成功：${next.name} · 一层。五维各 +1，修为 +60。`;
    $('bk-go').disabled = true;
    setTimeout(() => {
      $('break-modal').classList.remove('on');
      curRegion = next.region;
      renderHub();
      lvToast(`渡劫成功 —— 已是「${next.name} · 一层」，五维各 +1`);
      sfx('pass');
    }, 2200);
  }
  function initBreak() {
    const b = $('btn-break');
    if (b) b.onclick = openBreak;
    const g = $('bk-go'), c = $('bk-close');
    if (g) g.onclick = doBreak;
    if (c) c.onclick = () => $('break-modal').classList.remove('on');
  }
  function regionUnlocked(id) {
    const i = GD.regions.findIndex((r) => r.id === id);
    if (i <= 0) return true;
    if (!S.passed) return false;
    return levelsOf(GD.regions[i - 1].id).every((l) => S.passed[l.id]);
  }
  function regionPrev(id) {
    const i = GD.regions.findIndex((r) => r.id === id);
    return i > 0 ? GD.regions[i - 1] : null;
  }
  function regionPassed(id) {
    return levelsOf(id).filter((l) => S.passed[l.id]).length;
  }
  function unlocked(level) {
    if (!regionUnlocked(level.region)) return false;
    const siblings = levelsOf(level.region);
    const idx = siblings.findIndex((l) => l.id === level.id);
    if (idx <= 0) return true;
    return !!S.passed[siblings[idx - 1].id];
  }
  function nodeCount(levelId) { return ((S.nodes || {})[levelId] || []).filter(Boolean).length; }
  // 这一关试炼的最高答对数（答对 TRIAL_PASS 题即通关）
  function bestOf(levelId) { return (S.best && S.best[levelId]) || 0; }

  /* ---------------- 场景：一场一场开 ---------------- */
  function openRegionCard(r) {
    const prev = regionPrev(r.id);
    const ls = levelsOf(r.id);
    const n = regionPassed(r.id);
    const prevLs = prev ? levelsOf(prev.id) : [];
    const prevN = prev ? regionPassed(prev.id) : 0;
    const missing = prevLs.filter((l) => !S.passed[l.id]);
    const beasts = [];
    ls.forEach((l) => { if (l.beast && beasts.indexOf(l.beast) < 0) beasts.push(l.beast); });
    $('rg-title').textContent = `${r.name} · ${r.grade}年级`;
    $('rg-bg').src = r.bg;
    $('rg-desc').textContent = r.desc;
    $('rg-prog').textContent = `本场 ${ls.length} 处试炼，已通 ${n} 处`;
    $('rg-cond').innerHTML = prev
      ? `开启条件：走通「${prev.name}」全部 ${prevLs.length} 处 —— 现在 <b>${prevN}/${prevLs.length}</b>`
      : '开场即开。';
    $('rg-miss').textContent = !prev || !missing.length
      ? '条件已满足，可以进场了。'
      : `还差：${missing.map((l) => `「${l.place}」·${l.unit}`).join('　')}`;
    $('rg-beasts').innerHTML = beasts.map((b) => {
      const bf = GD.beasts[b];
      return bf ? `<div class="rg-beast"><img src="${bf.img}" alt="${b}"><span>${b}<i>${bf.dao}</i></span></div>` : '';
    }).join('');
    $('rg-list').innerHTML = ls.map((l, i) => `
      <div class="rg-row ${S.passed[l.id] ? 'on' : ''}">
        <span class="rg-i">${i + 1}</span>
        <span class="rg-p">${l.place}</span>
        <span class="rg-u">${l.unit}</span>
        <span class="rg-s">${S.passed[l.id] ? '已通' : '待练'}</span>
      </div>`).join('');
    const go = $('rg-go');
    go.textContent = prev && missing.length ? '还 差 几 处' : '进 场';
    go.disabled = !!(prev && missing.length);
    go.onclick = () => {
      if (prev && missing.length) return;
      $('region-modal').classList.remove('on');
      curRegion = r.id;
      renderHub();
      sfx('page');
    };
    $('region-modal').classList.add('on');
    sfx('page');
  }

  // 新场景开启：一次只报最靠后的那一场，其余一并记为已看过
  let unlockPending = null;
  function checkRegionUnlock() {
    const newly = [];
    GD.regions.forEach((r) => {
      if (S.seenRegions[r.id]) return;
      if (!regionUnlocked(r.id)) return;
      newly.push(r);
    });
    if (!newly.length) return;
    newly.forEach((r) => { S.seenRegions[r.id] = 1; });
    const r = newly[newly.length - 1];
    S.qi += 80;
    S.soul += 5;
    const pool = (GD.rewards && GD.rewards.pass) || [];
    let got = null;
    if (pool.length) {
      got = pool[Math.floor(Math.random() * pool.length)];
      addItem(got, 2);
    }
    save();
    unlockPending = { r, got };
  }
  function flushUnlock() {
    if (!unlockPending) return;
    const { r, got } = unlockPending;
    unlockPending = null;
    $('ul-title').textContent = `新场景开启 · ${r.name}`;
    $('ul-desc').textContent = r.desc;
    $('ul-rew').textContent = `一路走下来的酬劳：修为 +80　灵魄 +5${got ? `　${ITEM[got].name} ×2` : ''}`;
    $('ul-bg').src = r.bg;
    $('ul-go').textContent = `前 往 ${r.name}`;
    $('ul-go').onclick = () => {
      $('unlock-modal').classList.remove('on');
      curRegion = r.id;
      renderHub();
    };
    $('ul-close').onclick = () => $('unlock-modal').classList.remove('on');
    $('unlock-modal').classList.add('on');
    sfx('up');
    flashFx();
  }

  /* ---------------- 心魔（错题回炉） ---------------- */
  function demonCount() { return (S.demons || []).length; }
  function addDemon(q) {
    if (!q || !q.q) return;
    S.demons = S.demons || [];
    const i = S.demons.findIndex((d) => d.q === q.q);
    const row = {
      q: q.q, o: q.o.slice(), a: q.a, k: q.k || '未标知识点',
      mine: typeof q.mine === 'string' ? q.mine : '', ts: Date.now(), times: 1
    };
    if (i >= 0) {
      S.demons[i].times = (S.demons[i].times || 1) + 1;
      S.demons[i].ts = Date.now();
      S.demons[i].mine = row.mine || S.demons[i].mine;
    } else {
      S.demons.unshift(row);
      if (S.demons.length > 20) S.demons.pop();
    }
    save();
  }
  function dropDemon(qText) {
    S.demons = (S.demons || []).filter((d) => d.q !== qText);
  }

  /* ---------------- 知识点铭刻（图鉴） ---------------- */
  function addLit(k) {
    if (!k) return;
    S.lits = S.lits || {};
    S.lits[k] = (S.lits[k] || 0) + 1;
  }
  function litGroups() {
    return GD.regions.map((r) => {
      const ks = [];
      levelsOf(r.id).forEach((l) => {
        (GD.questions[l.id] || []).forEach((q) => {
          if (q.k && ks.indexOf(q.k) < 0) ks.push(q.k);
        });
      });
      const lit = ks.filter((k) => (S.lits || {})[k]).length;
      return { r, ks, lit };
    });
  }
  function codexTotal() {
    const gs = litGroups();
    return { n: gs.reduce((a, g) => a + g.lit, 0), all: gs.reduce((a, g) => a + g.ks.length, 0) };
  }

  /* ---------------- 今日修行（每日三条） ---------------- */
  const DAILY_NEED = { c: 10, combo: 3, pass: 1 };
  const DAILY_NAME = { c: '答对十题', combo: '连对三题', pass: '通过一处试炼' };
  function todayKey() {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  }
  function dailyEnsure() {
    if (!S.daily || S.daily.date !== todayKey()) {
      S.daily = { date: todayKey(), t: { c: 0, combo: 0, pass: 0 }, got: {} };
    }
    S.daily.t = Object.assign({ c: 0, combo: 0, pass: 0 }, S.daily.t || {});
    S.daily.got = Object.assign({}, S.daily.got || {});
    return S.daily;
  }
  function dailyAdd(k, v) {
    const d = dailyEnsure();
    if (k === 'combo') d.t.combo = Math.max(d.t.combo || 0, v || 0);
    else d.t[k] = (d.t[k] || 0) + (v || 1);
  }
  function dailyDone(k) { dailyEnsure(); return (S.daily.t[k] || 0) >= DAILY_NEED[k]; }
  function dailyGotCount() {
    dailyEnsure();
    return ['c', 'combo', 'pass'].filter((k) => S.daily.got[k]).length;
  }

  /* ---------------- 净心阁 / 今日修行 / 灵识图鉴 ---------------- */
  let demonAt = -1;
  function renderTasks() {
    const dc = demonCount();
    const badge = $('tk-demon-n');
    if (badge) {
      badge.textContent = dc;
      badge.classList.toggle('zero', !dc);
    }
    const dk = $('tk-daily-n');
    if (dk) {
      dailyEnsure();
      const doneN = ['c', 'combo', 'pass'].filter((k) => dailyDone(k)).length;
      dk.textContent = `${dailyGotCount()} / 3`;
      dk.classList.toggle('zero', dailyGotCount() === 3);
      const bar = $('tk-daily-bar');
      if (bar) bar.style.width = (doneN / 3) * 100 + '%';
    }
    const ck = $('tk-codex-n');
    if (ck) {
      const t = codexTotal();
      ck.textContent = `${t.n} / ${t.all}`;
    }
  }

  function openDemons() {
    demonAt = -1;
    $('dm-quiz').innerHTML = '';
    renderDemonList();
    $('demon-modal').classList.add('on');
    sfx('page');
  }
  function renderDemonList() {
    const ls = S.demons || [];
    $('dm-head').textContent = ls.length
      ? `身上还压着 ${ls.length} 道心魔。逐条回炉——真做对一次，它才散。`
      : '心魔已净，识海清明。';
    $('dm-list').innerHTML = ls.length ? ls.map((d, i) => `
      <div class="dm-row">
        <div class="dm-q">${d.q}</div>
        <div class="dm-meta">知识点：${d.k}${d.times > 1 ? `　错过 ${d.times} 次` : ''}</div>
        <div class="dm-ans">你当时选了：${d.mine || '—'}</div>
        <button class="btn small" data-i="${i}">回 炉</button>
      </div>`).join('') : '<div class="dm-empty">暂时没有心魔。答错一题，它会记在这里。</div>';
    qsa('[data-i]', $('dm-list')).forEach((b) => {
      b.onclick = () => startDemon(Number(b.dataset.i));
    });
    $('dm-foot').textContent = ls.length ? '回炉答对一道：心魔消散，修为 +8。' : '';
  }
  function startDemon(i) {
    const d = (S.demons || [])[i];
    if (!d) return;
    demonAt = i;
    $('dm-quiz').innerHTML = `
      <div class="dq-box">
        <p class="dq-q">${d.q}</p>
        <div class="dq-opts">
          ${d.o.map((o, j) => `<button class="dq-opt" data-j="${j}">${'ABCD'[j]}　${o}</button>`).join('')}
        </div>
        <p class="dq-fb" id="dq-fb"></p>
      </div>`;
    qsa('.dq-opt', $('dm-quiz')).forEach((b) => {
      b.onclick = () => demonAnswer(Number(b.dataset.j));
    });
    $('dm-quiz').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function demonAnswer(j) {
    const d = (S.demons || [])[demonAt];
    if (!d) return;
    const fb = $('dq-fb');
    const opts = qsa('.dq-opt', $('dm-quiz'));
    opts.forEach((b) => { b.disabled = true; });
    if (j === d.a) {
      opts[j].classList.add('ok');
      dropDemon(d.q);
      S.qi += 8;
      addLit(d.k);
      save();
      sfx('up');
      fb.className = 'dq-fb ok';
      fb.textContent = `心魔散尽 —— 修为 +8，知识点「${d.k}」又铭刻了一次。`;
      setTimeout(() => { renderDemonList(); $('dm-quiz').innerHTML = ''; }, 1400);
    } else {
      opts[j].classList.add('bad');
      opts[d.a].classList.add('ok');
      sfx('drain');
      fb.className = 'dq-fb bad';
      fb.textContent = `还不是。正解是 ${'ABCD'[d.a]}　${d.o[d.a]}。记住「${d.k}」这一条，再来一次。`;
      setTimeout(() => { $('dm-quiz').innerHTML = ''; }, 2400);
    }
  }

  function openDaily() {
    dailyEnsure();
    const rows = ['c', 'combo', 'pass'].map((k) => {
      const n = S.daily.t[k] || 0;
      const need = DAILY_NEED[k];
      const done = n >= need;
      const got = !!S.daily.got[k];
      return `<div class="dl-row ${got ? 'got' : ''}">
        <div class="dl-r-main">
          <div class="dl-r-name">${DAILY_NAME[k]}</div>
          <div class="dl-r-bar"><i style="width:${Math.min(100, (n / need) * 100)}%"></i></div>
          <div class="dl-r-num">${Math.min(n, need)} / ${need}</div>
        </div>
        <button class="btn small ${done && !got ? '' : 'ghost'}" data-k="${k}"
          ${done && !got ? '' : 'disabled'}>${got ? '已领取' : done ? '领 取' : '未完成'}</button>
      </div>`;
    }).join('');
    $('dl-list').innerHTML = rows;
    const all = ['c', 'combo', 'pass'].every((k) => S.daily.got[k]);
    $('dl-foot').textContent = all
      ? '今日三条都领了。明天再来就是新的一轮。'
      : '每条修为 +30、灵魄 +2；三条都领完，再送一件道具。';
    qsa('[data-k]', $('dl-list')).forEach((b) => {
      b.onclick = () => claimDaily(b.dataset.k);
    });
    $('daily-modal').classList.add('on');
    sfx('page');
  }
  function claimDaily(k) {
    dailyEnsure();
    if (!dailyDone(k) || S.daily.got[k]) return;
    S.daily.got[k] = 1;
    S.qi += 30;
    S.soul += 2;
    const all = ['c', 'combo', 'pass'].every((x) => S.daily.got[x]);
    let extra = '';
    if (all && !S.daily.bonus) {
      S.daily.bonus = 1;
      const pool = (GD.rewards && GD.rewards.pass) || [];
      if (pool.length) {
        const it = pool[Math.floor(Math.random() * pool.length)];
        addItem(it, 1);
        extra = `　今日圆满：${ITEM[it].name} ×1`;
      }
    }
    save();
    sfx('pass');
    lvToast(`今日一件事做成了：修为 +30　灵魄 +2${extra}`);
    openDaily();
    renderHub();
  }

  function openCodex() {
    const gs = litGroups();
    const t = codexTotal();
    $('cx-head').textContent = `已铭刻 ${t.n} / ${t.all} 条知识点。答对一次，就把这一条刻进来。`;
    $('cx-body').innerHTML = gs.map((g) => `
      <div class="cx-group">
        <div class="cx-g-h">
          <span>${g.r.name} · ${g.r.grade}年级</span>
          <i>${g.lit} / ${g.ks.length}</i>
        </div>
        <div class="cx-chips">
          ${g.ks.map((k) => `<span class="cx-chip ${(S.lits || {})[k] ? 'on' : ''}"
            title="${(S.lits || {})[k] ? `答对 ${S.lits[k]} 次` : '还没答对过'}">${k}</span>`).join('')}
        </div>
      </div>`).join('');
    $('codex-modal').classList.add('on');
    sfx('page');
  }

  /* ---------------- 道具 ---------------- */
  const ITEM = {};
  GD.items.forEach((it) => { ITEM[it.id] = it; });
  function itemCount(id) { return (S.items && S.items[id]) || 0; }
  function addItem(id, n) {
    if (!ITEM[id]) return;
    S.items[id] = itemCount(id) + n;
  }
  function takeItem(id) {
    if (itemCount(id) <= 0) return false;
    S.items[id] -= 1;
    if (S.items[id] <= 0) delete S.items[id];
    return true;
  }
  function bagTotal() {
    return Object.keys(S.items || {}).reduce((a, k) => a + (S.items[k] || 0), 0);
  }
  function bagList() {
    return GD.items.filter((it) => itemCount(it.id) > 0);
  }

  /* ---------------- 五维属性 ---------------- */
  const ATTRS = [
    { k: 'jue', name: '觉 · 信息意识', note: '看得见问题在哪', color: '#2f6f9e' },
    { k: 'yan', name: '演 · 计算思维', note: '拆得开步骤', color: '#1f6b52' },
    { k: 'zao', name: '造 · 数字创新', note: '做得出东西', color: '#a83232' },
    { k: 'shou', name: '守 · 信息责任', note: '守得住底线', color: '#8a4b2a' },
    { k: 'ding', name: '定 · 定力', note: '坐得住、扛得下', color: '#5b3f8a' }
  ];
  function attrOf() {
    const c = charOf(S.charId);
    const base = (GD.charStats && GD.charStats[c.id]) || { jue: 5, yan: 5, zao: 5, shou: 5, ding: 5 };
    const lit = S.litBonus || {};
    const litAdd = {
      jue: lit['信息意识'] || 0,
      yan: lit['计算思维'] || 0,
      zao: lit['数字化学习与创新'] || 0,
      shou: lit['信息社会责任'] || 0,
      ding: 0
    };
    const realmAdd = Math.floor((playerLv() - 1) / 4) + (S.realmBonus || 0);
    const o = {};
    ATTRS.forEach((a) => { o[a.k] = base[a.k] + (litAdd[a.k] || 0) + realmAdd; });
    return o;
  }
  // 属性 → 战斗数值（基准角色 5 点时与原数值一致；设上限，避免后期数值膨胀）
  function derived() {
    const a = attrOf();
    return {
      hpMax: 100 + Math.min(30, Math.round((a.ding - 5) * 2)),
      dmgBase: 12 + Math.min(6, (a.yan - 5) * 0.4),
      selfHurt: Math.max(1, 4 - Math.min(2, Math.floor(Math.max(0, a.shou - 5) / 3))),
      answerTime: 20 + Math.min(10, Math.max(0, a.jue - 5) * 0.8),
      soulBonus: Math.min(2, Math.floor(Math.max(0, a.zao - 5) / 3)),
      // 击缝：觉（观察力）越高，越容易一眼看穿妖兽的破绽，这一次攻击无视护甲
      pierce: Math.min(0.45, 0.10 + Math.max(0, a.jue - 5) * 0.03),
      // 妖兽护甲按层序递增，但有上限，别让后期打不动
      foeArmor: (idx) => Math.min(8, 2 + Math.floor(idx * 0.8))
    };
  }

  /* ---------------- 标题页 / 登录注册 ---------------- */
  let auMode = 'login';
  let pending = null;   // 注册流程中暂存的账号密码
  let pendingChar = 0;  // 注册流程中选中的角色

  function auMsg(t, ok) {
    const el = $('au-msg');
    el.textContent = t || '';
    el.className = 'au-msg' + (ok ? ' ok' : '');
  }
  function showAuth(mode) {
    auMode = mode;
    qsa('.auth-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === mode));
    $('au-title').textContent = mode === 'login' ? '登 录 灵 境' : '注 册 灵 境';
    $('au-go').textContent = mode === 'login' ? '登  录' : '下 一 步 · 选 角 色';
    $('au-tip').textContent = mode === 'login'
      ? '登录后会从服务器读回你的修为与行囊。'
      : '注册只需账号和密码；道号与角色在下一步定。';
    $('au-pass').setAttribute('autocomplete', mode === 'login' ? 'current-password' : 'new-password');
    auMsg('');
    show('scr-auth');
  }
  function enterGame() {
    applyAudioSettings();
    document.documentElement.style.setProperty('--accent', charOf(S.charId).color);
    renderHub();
    show('scr-hub');
    bgm('title');
  }
  async function doAuth() {
    const acc = $('au-acc').value.trim();
    const pass = $('au-pass').value;
    if (!NET.on) { auMsg('当前是单机版（直接打开文件）。要联机，请用「启动信息灵境-联机版」图标进入。'); return; }
    if (auMode === 'login') {
      if (!acc || !pass) { auMsg('账号和密码都要填。'); return; }
      auMsg('正在登录…', true);
      const r = await api('/api/login', { account: acc, pass });
      if (!r.ok) { auMsg(r.msg || '登录失败'); return; }
      NET.token = r.token; localStorage.setItem('xlj-token', r.token); NET.user = r.user;
      S = mergeState(r.save);
      // 账号上已经定过的道号 / 角色，直接沿用，别再问一遍
      if (r.user && r.user.nick) S.name = r.user.nick;
      if (r.user && r.user.charId) S.charId = r.user.charId;
      try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { }
      if (!S.charId) { renderChoose(); show('scr-choose'); return; }
      enterGame();
      sfx('pass');
      return;
    }
    // 注册：账号密码 → 选角色 → 起道号
    if (!/^[A-Za-z0-9_]{3,20}$/.test(acc)) { auMsg('账号用 3–20 位字母、数字或下划线。'); return; }
    if (pass.length < 6) { auMsg('密码至少 6 位。'); return; }
    pending = { account: acc, pass };
    auMsg('账号可以用。下一步：挑一个灵根，再起道号。', true);
    S = blankState();
    pendingChar = 0;
    renderChoose();
    show('scr-choose');
  }

  /* 道号：全服唯一，重复不许用 */
  let nmResolve = null, nmTimer = null, nmSeq = 0;
  function localNicks() {
    try { return JSON.parse(localStorage.getItem('xlj-nicks') || '[]'); } catch (e) { return []; }
  }
  function addLocalNick(n) {
    const l = localNicks().filter((x) => x !== n);
    l.push(n);
    try { localStorage.setItem('xlj-nicks', JSON.stringify(l)); } catch (e) { }
  }
  function askName() {
    return new Promise((res) => {
      nmResolve = res;
      $('name-modal').classList.add('on');
      $('nm-input').value = '';
      $('nm-state').textContent = '';
      $('nm-msg').textContent = '';
      $('nm-msg').className = 'nm-msg';
      $('nm-ok').disabled = true;
      setTimeout(() => $('nm-input').focus(), 120);
    });
  }
  function nmCheck(v, seq) {
    const valid = /^[\u4e00-\u9fa5A-Za-z0-9_]{2,12}$/.test(v);
    if (!valid) {
      $('nm-state').textContent = '';
      $('nm-msg').textContent = '道号 2–12 位，只能用汉字、字母、数字或下划线。';
      $('nm-msg').className = 'nm-msg';
      $('nm-ok').disabled = true;
      return;
    }
    if (!NET.on) {
      const taken = localNicks().some((x) => x.toLowerCase() === v.toLowerCase());
      $('nm-state').textContent = taken ? '✕' : '✓';
      $('nm-msg').textContent = taken ? '这个道号在本机已经用过了，换一个吧。' : '道号可以用。';
      $('nm-msg').className = 'nm-msg' + (taken ? '' : ' ok');
      $('nm-ok').disabled = taken;
      return;
    }
    $('nm-state').textContent = '…';
    $('nm-msg').textContent = '正在查这个名字有没有人用…';
    $('nm-msg').className = 'nm-msg';
    $('nm-ok').disabled = true;
    api('/api/check-nick?nick=' + encodeURIComponent(v)).then((r) => {
      if (seq !== nmSeq) return;
      if (!r.ok) { $('nm-state').textContent = ''; $('nm-msg').textContent = '查重失败，请确认联机服务在运行。'; return; }
      $('nm-state').textContent = r.available ? '✓' : '✕';
      $('nm-msg').textContent = r.available ? '这个名字还没人用，可以用。' : '这个道号已经被占用，换一个吧。';
      $('nm-msg').className = 'nm-msg' + (r.available ? ' ok' : '');
      $('nm-ok').disabled = !r.available;
    });
  }
  function initNameModal() {
    $('nm-input').oninput = () => {
      const v = $('nm-input').value.trim();
      nmSeq++;
      clearTimeout(nmTimer);
      const seq = nmSeq;
      if (!v) { $('nm-state').textContent = ''; $('nm-msg').textContent = ''; $('nm-ok').disabled = true; return; }
      nmTimer = setTimeout(() => nmCheck(v, seq), 260);
    };
    $('nm-input').onkeydown = (e) => { if (e.key === 'Enter' && !$('nm-ok').disabled) $('nm-ok').click(); };
    $('nm-ok').onclick = () => {
      const v = $('nm-input').value.trim();
      $('name-modal').classList.remove('on');
      if (nmResolve) { const r = nmResolve; nmResolve = null; r(v); }
    };
    $('nm-cancel').onclick = () => {
      $('name-modal').classList.remove('on');
      if (nmResolve) { const r = nmResolve; nmResolve = null; r(''); }
    };
  }

  function initTitle() {
    const has = !!load();
    const cont = $('btn-continue');
    cont.disabled = NET.on ? !(NET.token || has) : !has;
    $('btn-new').onclick = () => {
      if (NET.on) { pending = null; showAuth('register'); return; }
      S = blankState();
      pendingChar = 0;
      renderChoose();
      show('scr-choose');
      bgm('title');
    };
    cont.onclick = async () => {
      if (NET.on) {
        if (NET.token) {
          const r = await api('/api/me');
          if (r.ok) {
            NET.user = r.user;
            S = mergeState(r.save);
            enterGame();
            return;
          }
          NET.token = '';
          localStorage.removeItem('xlj-token');
        }
        showAuth('login');
        return;
      }
      const s = load();
      if (!s) return;
      S = s;
      enterGame();
    };
    $('btn-settings-title').onclick = () => openSettings();
    $('btn-rank-title').onclick = () => openRank();
    $('au-back').onclick = () => show('scr-title');
    $('au-go').onclick = doAuth;
    $('au-pass').onkeydown = (e) => { if (e.key === 'Enter') doAuth(); };
    $('au-acc').onkeydown = (e) => { if (e.key === 'Enter') $('au-pass').focus(); };
    qsa('.auth-tabs button').forEach((b) => { b.onclick = () => showAuth(b.dataset.tab); });
    initNameModal();
  }

  /* ---------------- 修行榜 ---------------- */
  function openRank() {
    loadRank('qi');
    show('scr-rank');
  }
  async function loadRank(type) {
    qsa('#rk-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === type));
    const box = $('rk-list');
    const meBox = $('rk-me');
    if (!NET.on) {
      box.innerHTML = '<div class="rk-empty">单机版没有全服榜单。用「启动信息灵境-联机版」进入，就能看到全服排行。</div>';
      meBox.textContent = '';
      return;
    }
    box.innerHTML = '<div class="rk-empty">正在查榜…</div>';
    const r = await api('/api/rank?type=' + type);
    if (!r.ok) { box.innerHTML = '<div class="rk-empty">榜单读取失败，请确认联机服务在运行。</div>'; return; }
    if (!r.list.length) { box.innerHTML = '<div class="rk-empty">榜上还没人，去当第一个吧。</div>'; meBox.textContent = ''; return; }
    box.innerHTML = r.list.map((x) => {
      const cn = (GD.chars.find((c) => c.id === x.charId) || {}).name || '';
      const mine = NET.user && x.id === NET.user.id ? ' me' : '';
      const top = x.rank <= 3 ? ' r' + x.rank : '';
      return `<div class="rk-item${top}${mine}"><span class="rd">${x.rank}</span>
        <span class="rn">${esc(x.nick)}<span style="color:#8b8478;font-size:12px"> · ${cn}</span></span>
        <span class="rv">${x.value}</span></div>`;
    }).join('');
    const unit = { qi: '修为', soul: '灵魄', passed: '通关关数', answered: '答题数' }[type] || '数值';
    meBox.textContent = r.me ? `你目前第 ${r.me.rank} 名，共 ${r.me.total} 人，${unit} ${r.me.value}。` : '';
  }
  function initRank() {
    $('btn-rank').onclick = () => openRank();
    $('btn-duel').onclick = () => {
      // 地图上直接进对战：默认用当前能打的最后一处
      if (!curLevel) {
        const all = GD.levels.filter((l) => unlocked(l));
        curLevel = all[all.length - 1] || GD.levels[0];
      }
      sfx('page');
      openDuelPanel();
    };
    $('rk-back').onclick = () => { show(S && S.charId ? 'scr-hub' : 'scr-title'); };
    qsa('#rk-tabs button').forEach((b) => { b.onclick = () => loadRank(b.dataset.t); });
  }

  /* ---------------- 选角 ---------------- */
  let picked = 0;
  let cdSaid = -1;
  // 选中角色时的「出招」：立绘前冲 + 本命招式特效 + 出手音
  function castAction(c) {
    const stage = $('cd-left');
    const fx = $('cd-fx');
    stage.classList.remove('casting');
    fx.classList.remove('on');
    void stage.offsetWidth;
    fx.src = GD.fx[c.dao];
    stage.classList.add('casting');
    fx.classList.add('on');
    sfx('cast');
    setTimeout(() => { stage.classList.remove('casting'); fx.classList.remove('on'); }, 760);
  }

  function renderChoose() {
    const grid = $('char-grid');
    grid.innerHTML = '';
    GD.chars.forEach((c) => {
      const d = document.createElement('div');
      d.className = 'char-card';
      d.dataset.id = c.id;
      d.innerHTML = `<img src="../素材/角色/3D版/0${c.id}-${c.name}.png" alt="${c.name}">
        <div class="cc-name">${c.name}</div><div class="cc-dao">${c.org} · ${c.dao}</div>`;
      d.onclick = () => selectChar(c.id);
      grid.appendChild(d);
    });
    $('cd-confirm').disabled = true;
    $('cd-back').onclick = () => { show('scr-title'); };
    selectChar(picked || GD.chars[0].id);
  }
  function selectChar(id) {
    picked = id;
    cdSaid = -1;
    const c = charOf(id);
    qsa('.char-card').forEach((el) => el.classList.toggle('sel', +el.dataset.id === id));
    $('cd-img').src = `../素材/角色/3D版/0${c.id}-${c.name}.png`;
    $('cd-name').textContent = `${c.name}`;
    $('cd-motto').textContent = `「${c.motto}」`;
    $('cd-meta').textContent = `${c.org} · 主修${c.dao} · 本命招式 ${c.skill}`;
    $('cd-linetext').textContent = '……';
    $('cd-confirm').disabled = false;
    castAction(c);
    $('cd-voice').onclick = () => {
      // 轮着说：第一句是开场（有童声），之后说几句平时的话（只显示文字）
      const extra = (c.lines.idle || []).filter(Boolean);
      const list = [{ t: c.lines.open, v: true }].concat(extra.map((t) => ({ t: t, v: false })));
      cdSaid = (cdSaid + 1) % list.length;
      const item = list[cdSaid];
      $('cd-linetext').textContent = item.t;
      if (item.v) {
        const a = new Audio(`../素材/音频/台词/0${c.id}-${c.name}-开场.wav`);
        a.volume = (S.settings.vol / 100) * 0.95;
        a.play().catch(() => { });
      }
      castAction(c);
    };
    $('cd-confirm').onclick = async () => {
      const c = charOf(id);
      let nick = (S && S.name) ? String(S.name).trim() : '';
      if (!nick && NET.user && NET.user.nick) nick = String(NET.user.nick).trim();
      if (!nick) {
        if (NET.on && !NET.token && !pending) { showAuth('register'); return; }
        const n = await askName();   // 起道号：查重不通过就不许用
        if (!n) return;
        nick = n;
      }
      S.charId = id;
      S.name = nick;
      // 初次入门的行囊：三颗回气丹、两面明心镜、两支定神香
      if (bagTotal() === 0 && Object.keys(S.passed).length === 0) {
        S.items = { qidan: 3, mingxin: 2, dingshen: 2 };
        S.itemsGift = true;
      }
      if (NET.on) {
        // 先确认这台浏览器上的登录态还有效：失效就清掉，否则新账号会「假注册」
        if (NET.token) {
          const me = await api('/api/me');
          if (me.ok) {
            alert('这台浏览器已经登录了「' + ((me.user && me.user.nick) || '另一位修士') + '」，请先在设置里退出，再来注册新账号。');
            pending = null;
            return;
          }
          dropToken();
        }
        const r = await api('/api/register', { account: pending.account, pass: pending.pass, nick, charId: id, save: S });
        if (!r.ok) {
          alert(r.msg || '注册没成功，换个道号或账号再试。');
          pending = null;
          showAuth('register');
          return;
        }
        NET.token = r.token;
        localStorage.setItem('xlj-token', r.token);
        NET.user = r.user;
        pending = null;
      } else {
        addLocalNick(nick);
      }
      document.documentElement.style.setProperty('--accent', c.color);
      save();
      enterGame();
      sfx('pass');
    };
  }

  /* ---------------- 主界面 ---------------- */
  let curRegion = 'fanchen';
  function renderHub() {
    const c = charOf(S.charId);    document.documentElement.style.setProperty('--accent', c.color);
    $('tb-avatar').src = `../素材/角色/3D版/0${c.id}-${c.name}.png`;
    $('tb-name').textContent = S.name || c.name;
    $('tb-motto').textContent = `${c.name} · 「${c.motto}」`;
    const rs = realmState();
    const lv = playerLv();
    $('tb-realm').textContent = `Lv.${lv}　${rs.name} · ${realmName(rs.layer)}`;
    const pct = rs.all ? Math.min(100, (rs.n / rs.all) * 100) : 0;
    $('tb-bar').style.width = pct + '%';
    $('tb-qi').textContent = `本单元 ${rs.n} / ${rs.all} 关　修为 ${S.qi}`;
    $('tb-soul').textContent = `灵魄 ${S.soul}`;
    // 站在已开的场景上：渡劫会把人丢到下一场，若那场还没开就退回来
    if (!regionUnlocked(curRegion)) {
      const lastOpen = GD.regions.filter((r) => regionUnlocked(r.id)).pop();
      curRegion = lastOpen ? lastOpen.id : GD.regions[0].id;
    }
    // 突破按钮：本单元练习达标才亮
    const bb = $('btn-break');
    if (bb) {
      const ok = canBreak();
      bb.classList.toggle('ready', ok);
      bb.textContent = rs.idx >= 3 ? '元婴圆满' : ok ? '可 突 破' : '突 破';
      bb.disabled = rs.idx >= 3;
    }
    const badge = $('bag-badge');
    if (badge) badge.textContent = bagTotal();

    const tabs = $('region-tabs');
    tabs.innerHTML = '';
    GD.regions.forEach((r) => {
      const ls = levelsOf(r.id);
      const n = regionPassed(r.id);
      const open = regionUnlocked(r.id);
      const done = ls.every((l) => S.passed[l.id]);
      const t = document.createElement('div');
      t.className = 'region-tab' + (r.id === curRegion ? ' on' : '') + (open ? '' : ' lock');
      t.innerHTML = `<span class="rt-n">${r.name}</span>
        <span class="rt-p">${open ? (done ? '已走通' : `${n}/${ls.length}`) : '未 开'}</span>`;
      t.title = open ? r.desc : `先走通「${regionPrev(r.id).name}」的全部试炼`;
      t.onclick = () => {
        if (!regionUnlocked(r.id)) { openRegionCard(r); return; }
        curRegion = r.id; renderHub(); sfx('page');
      };
      tabs.appendChild(t);
    });
    checkRegionUnlock();
    renderRegion();
    renderTasks();
    if (unlockPending) setTimeout(flushUnlock, 700);
  }

  // 场景里每座建筑的位置（百分比），按关卡顺序排成一条曲径
  const SCENE_POS = [
    { x: 11, y: 62 }, { x: 25, y: 44 }, { x: 40, y: 63 }, { x: 54, y: 40 },
    { x: 68, y: 60 }, { x: 81, y: 41 }, { x: 88, y: 68 }, { x: 62, y: 80 }
  ];

  function renderRegion() {
    const r = regionOf(curRegion);
    const ls = levelsOf(r.id);
    const nPass = regionPassed(r.id);
    const prev = regionPrev(r.id);
    const next = GD.regions[GD.regions.findIndex((x) => x.id === r.id) + 1] || null;
    const stage = nPass === ls.length
      ? (next ? `本场已走通 —— 下一场「${next.name}」已开启` : '本场已走通，四场修行到此圆满')
      : `本场已通 ${nPass} / ${ls.length} 处　走到第 ${ls.findIndex((l) => !S.passed[l.id]) + 1} 处`;
    $('region-head').innerHTML = `
      <img src="${r.bg}" alt="${r.name}">
      <div>
        <div class="rh-name">${r.name} · ${r.grade}年级</div>
        <div class="rh-desc">${r.desc}</div>
        <div class="rh-prog">${stage}</div>
      </div>`;
    const wrap = $('scene-map');
    // 可点建筑 = 关卡；建筑之间用一条曲径连起来
    const nodes = ls.map((l, i) => {
      const pos = SCENE_POS[i % SCENE_POS.length];
      const done = !!S.passed[l.id];
      const open = unlocked(l);
      const nc = bestOf(l.id);
      const state = done ? '已通关' : nc ? `试炼 ${nc}/${TRIAL_PASS}` : '未开始';
      const prevOne = ls[i - 1];
      const lockText = !regionUnlocked(l.region)
        ? `先走通「${regionPrev(l.region).name}」`
        : prevOne ? `先通「${prevOne.place}」` : '前一处未开';
      return `<button class="sm-node ${done ? 'done' : ''} ${open ? '' : 'locked'}"
                data-id="${l.id}" style="left:${pos.x}%;top:${pos.y}%"
                ${open ? '' : 'disabled'}>
          <span class="sm-roof"><i></i><i></i></span>
          <span class="sm-body">
            <span class="sm-place">${l.place}</span>
            <span class="sm-unit">${l.unit}</span>
            <span class="sm-mark">${open ? state : lockText}</span>
          </span>
          <span class="sm-lit">${l.lit}</span>
        </button>`;
    }).join('');
    wrap.innerHTML = `
      <img class="sm-bg" src="${r.bg}" alt="${r.name}">
      <span class="sm-veil"></span>
      <svg class="sm-path" viewBox="0 0 100 100" preserveAspectRatio="none"></svg>
      ${nodes}
      <div class="sm-tip">点一座建筑，就进那一处的试炼</div>`;
    // 画出曲径：把 SCENE_POS 连成折线
    const pts = ls.map((l, i) => SCENE_POS[i % SCENE_POS.length]);
    const svg = qs('.sm-path', wrap);
    if (svg && pts.length > 1) {
      const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p.x} ${p.y}`).join(' ');
      svg.innerHTML = `<path d="${d}" fill="none" stroke="rgba(255,248,226,.55)"
        stroke-width="0.5" stroke-dasharray="1.6 1.8" stroke-linecap="round"/>`;
    }
    qsa('.sm-node', wrap).forEach((el) => {
      el.onclick = () => {
        const l = GD.levels.find((x) => x.id === Number(el.dataset.id));
        if (!l) return;
        sfx('page');
        openLevel(l.id);
      };
    });
    const all = levelsOf(r.id);
    const passedN = all.filter((l) => S.passed[l.id]).length;
    $('hub-progress').textContent = `本区域进度 ${passedN} / ${all.length}`;
  }

  /* ---------------- 人物面板 · 行囊 ---------------- */
  function itemGlyph(it, cls) {
    return `<span class="glyph ${cls || ''}" style="--ic:${it.color}"><i></i>${it.glyph}</span>`;
  }
  function renderProfile() {
    const c = charOf(S.charId);
    const a = attrOf();
    const d = derived();
    $('pf-img').src = `../素材/角色/3D版/0${c.id}-${c.name}.png`;
    $('pf-name').textContent = c.name;
    $('pf-org').textContent = `${c.org} · 主修${c.dao} · 本命招式「${c.skill}」`;
    $('pf-motto').textContent = `「${c.motto}」`;
    const lv = playerLv();
    const rs = realmState();
    $('pf-realm').innerHTML = `<span>Lv.${lv}　${rs.name} · ${realmName(rs.layer)}</span>
      <span class="pf-qi">${S.qi} 修为 · 灵魄 ${S.soul} · 通关 ${Object.keys(S.passed).length} / ${GD.levels.length}</span>`;
    $('pf-bars').innerHTML = ATTRS.map((at) => {
      const v = a[at.k];
      const pct = Math.min(100, (v / 16) * 100);
      return `<div class="pf-bar">
        <div class="pfb-top"><b>${at.name}</b><span>${v}</span></div>
        <div class="pfb-track"><i style="width:${pct}%;background:${at.color}"></i></div>
        <div class="pfb-note">${at.note}</div>
      </div>`;
    }).join('');
    $('pf-derive').innerHTML = `
      <div><b>${d.hpMax}</b><span>灵力上限</span></div>
      <div><b>${d.dmgBase.toFixed(1)}</b><span>出手基数</span></div>
      <div><b>${d.answerTime.toFixed(0)}s</b><span>每题的时间</span></div>
      <div><b>${d.selfHurt}</b><span>答错自损</span></div>`;
    renderBag();
    renderShop();
    renderStats();
  }

  function renderBag() {
    const grid = $('bag-grid');
    const list = bagList();
    if (!list.length) {
      grid.innerHTML = `<div class="bag-empty">行囊是空的。通关一节会得「回气丹」，打赢一局会有掉落，也可以用灵魄在下面兑换。</div>`;
    } else {
      grid.innerHTML = list.map((it) => `
        <div class="bag-cell" data-id="${it.id}">
          ${itemGlyph(it)}
          <div class="bc-name">${it.name}<em>×${itemCount(it.id)}</em></div>
          <div class="bc-kind">${it.kind}</div>
        </div>`).join('');
      qsa('.bag-cell', grid).forEach((el) => {
        el.onclick = () => {
          const it = ITEM[el.dataset.id];
          qsa('.bag-cell', grid).forEach((x) => x.classList.toggle('sel', x === el));
          $('bag-msg').textContent = `${it.name}：${it.desc} ${it.tip || ''}`;
          sfx('page');
        };
      });
    }
    $('shop-soul').textContent = `灵魄 ${S.soul}`;
  }

  function renderShop() {
    const shop = $('shop');
    shop.innerHTML = GD.items.filter((it) => it.cost > 0).map((it) => `
      <div class="shop-cell">
        ${itemGlyph(it, 'sm')}
        <div class="sc-mid"><b>${it.name}</b><span>${it.desc}</span></div>
        <button class="btn small ghost buy" data-id="${it.id}" ${S.soul >= it.cost ? '' : 'disabled'}>${it.cost} 魄</button>
      </div>`).join('');
    qsa('.buy', shop).forEach((b) => {
      b.onclick = () => {
        const it = ITEM[b.dataset.id];
        if (S.soul < it.cost) return;
        S.soul -= it.cost;
        addItem(it.id, 1);
        save();
        sfx('qi');
        renderProfile();
        $('bag-msg').textContent = `兑换成功：${it.name} ×1。`;
      };
    });
  }

  function renderStats() {
    const st = S.stats || {};
    const rate = st.answered ? Math.round((st.correct / st.answered) * 100) : 0;
    const days = Math.max(1, Math.ceil((Date.now() - (S.createdAt || Date.now())) / 86400000));
    const cells = [
      [Object.keys(S.passed).length + ' / ' + GD.levels.length, '已通关卡'],
      [st.answered || 0, '累计答题'],
      [rate + '%', '答对率'],
      [st.bestCombo || 0, '最高连击'],
      [st.battles || 0, '战斗场次'],
      [st.wins || 0, '胜局'],
      [st.used || 0, '用过道具'],
      [st.drops || 0, '拾得道具'],
      [days, '修行天数']
    ];
    $('pf-stats').innerHTML = cells.map((c) => `<div><b>${c[0]}</b><span>${c[1]}</span></div>`).join('');
  }

  function initProfileEvents() {
    $('pf-back').onclick = () => { renderHub(); show('scr-hub'); sfx('page'); };
    qsa('.pf-tab').forEach((t) => {
      t.onclick = () => {
        qsa('.pf-tab').forEach((x) => x.classList.toggle('on', x === t));
        $('pf-pane-bag').style.display = t.dataset.t === 'bag' ? '' : 'none';
        $('pf-pane-stats').style.display = t.dataset.t === 'stats' ? '' : 'none';
        sfx('page');
      };
    });
    $('btn-profile').onclick = () => { renderProfile(); show('scr-profile'); sfx('page'); };
    $('btn-bag').onclick = () => {
      renderProfile();
      show('scr-profile');
      sfx('page');
    };
    $('tk-demon').onclick = () => openDemons();
    $('tk-daily').onclick = () => openDaily();
    $('tk-codex').onclick = () => openCodex();
  }

  /* ---------------- 关卡剧情 ---------------- */
  let stSeq = [], stIdx = 0, stLevel = null, stAsk = null, stAskDone = false;
  function playStory(level, force) {
    const s = (GD.story || {})[level.id];
    if (!s || !s.length) return;
    stLevel = level;
    stSeq = s;
    stIdx = 0;
    stAsk = (GD.plot && GD.plot[level.id]) || null;
    stAskDone = !stAsk || !!(S.plot && S.plot[level.id]);
    const r = regionOf(level.region);
    $('st-scene').style.backgroundImage = `url('${r.bg}')`;
    const bst = GD.beasts[level.beast];
    const bimg = $('st-beast');
    if (bst) { bimg.src = bst.img; bimg.style.display = ''; }
    else { bimg.style.display = 'none'; }
    renderStoryLine();
    $('lv-story').classList.add('on');
    sfx('page');
    if (!force) { S.storySeen[level.id] = true; save(); }
  }
  /* 剧情里的一问：学生答对了才往下走；答错不拦，只给引导和提示 */
  function openStoryAsk() {
    if (!stAsk) return;
    $('st-ask').hidden = false;
    $('sta-q').textContent = stAsk.q;
    $('sta-fb').textContent = '';
    $('sta-tip').textContent = '';
    const box = $('sta-opts');
    box.innerHTML = '';
    stAsk.o.forEach((t, i) => {
      const b = document.createElement('button');
      b.className = 'sta-opt';
      b.dataset.i = String(i);
      b.textContent = `${'ABC'[i]}　${t}`;
      b.onclick = () => answerStoryAsk(i, b);
      box.appendChild(b);
    });
    $('st-next').disabled = true;
    $('st-next').textContent = '先 答 这 一 问';
    sfx('tip');
  }
  function answerStoryAsk(i, btn) {
    if (stAskDone) return;
    if (i === stAsk.a) {
      stAskDone = true;
      btn.classList.add('right');
      qsa('.sta-opt', $('sta-opts')).forEach((b) => { if (b !== btn) b.disabled = true; });
      $('sta-fb').textContent = stAsk.ok || '答对了。';
      $('sta-tip').textContent = '';
      if (!S.plot) S.plot = {};
      const first = !S.plot[stLevel.id];
      S.plot[stLevel.id] = 1;
      if (first) {
        addItem('mingxin', 1);
        $('sta-fb').textContent += '（得「明心镜」×1，本局道具次数 +1）';
        S.plotBonus = (S.plotBonus || 0) + 1;
      }
      save();
      sfx('seal');
      setTimeout(() => sfx('pass'), 260);
      $('st-next').disabled = false;
      $('st-next').textContent = '开 始 修 行';
    } else {
      btn.classList.add('wrong');
      btn.disabled = true;
      $('sta-fb').textContent = stAsk.no || '再想一想。';
      $('sta-tip').textContent = '小提示：' + (stAsk.tip || '先把题干里最关键的那个词圈出来，再逐项对照。');
      sfx('tip');
    }
  }
  function renderStoryLine() {
    const item = stSeq[stIdx];
    $('st-speaker').textContent = item[0];
    $('st-line').textContent = item[1];
    $('st-idx').textContent = `${stIdx + 1} / ${stSeq.length}`;
    $('st-ask').hidden = true;
    $('st-next').disabled = false;
    const last = stIdx === stSeq.length - 1;
    $('st-next').textContent = last ? (stAsk && !stAskDone ? '答 这 一 问' : '开 始 修 行') : '继 续';
    const bimg = $('st-beast');
    bimg.style.opacity = stLevel && item[0] === stLevel.beast ? '1' : '0';
  }
  function initStoryEvents() {
    $('st-next').onclick = () => {
      const last = stIdx === stSeq.length - 1;
      if (!last) { stIdx++; renderStoryLine(); sfx('tip'); return; }
      if (stAsk && !stAskDone) { openStoryAsk(); return; }
      closeStory();
    };
    $('st-skip').onclick = () => closeStory();
  }
  // 剧情关掉之后要不要直接开打（点建筑进来时 = 开打）
  function closeStory() {
    $('lv-story').classList.remove('on');
    sfx('seal');
    const act = stAfter;
    stAfter = '';
    // 战斗中看剧情会暂停读秒，关掉剧情接着读
    if (B.paused && B.running && !B.answered) {
      B.paused = false;
      startTimer();
    }
    if (act === 'battle') setTimeout(() => startBattle('solo'), 260);
  }

  /* ---------------- 进关：点场景建筑 = 看剧情 + 直接开试炼 ---------------- */
  let curLevel = null;
  let stAfter = '';
  function openLevel(id) {
    const lv = GD.levels.find((l) => l.id === id);
    if (!lv) { renderHub(); show('scr-hub'); return; }
    curLevel = lv;
    if (!S.storySeen) S.storySeen = {};
    const toast = $('lv-toast');
    if (toast) toast.classList.remove('on');
    if (!S.storySeen[lv.id] && (GD.story || {})[lv.id]) {
      stAfter = 'battle';
      playStory(lv, false);
      return;
    }
    stAfter = '';
    startBattle('solo');
  }
  function initLevelEvents() {
    const sb = $('bt-storybtn');
    if (sb) sb.onclick = () => {
      if (!B.level) return;
      if (B.running && B.timer) { clearInterval(B.timer); B.timer = null; B.paused = true; }
      stAfter = '';
      playStory(B.level, true);
    };
    initDuelPanel();
  }
  function lvToast(text) {
    const el = $('lv-toast');
    if (!el) return;
    el.textContent = text;
    el.classList.add('on');
  }

  /* ---------------- 战斗 ---------------- */
  const B = {
    mode: 'solo', level: null, region: null, round: 1, active: 0,
    sides: [], pool: [], poolIdx: 0, timer: null, tLeft: 0, tTotal: 20, running: false,
    used: 0, buff: { dmg: 1, guard: 0, soul: 0 }, earned: []
  };
  const ITEM_MAX_PER_BATTLE = 3;
  // 剧情问答答对过的关，本局道具次数 +1
  function itemLimit() { return ITEM_MAX_PER_BATTLE + (S && S.plot && S.plot[curLevel && curLevel.id] ? 1 : 0); }

  function beastHp(level) {
    const sib = levelsOf(level.region);
    const idx = Math.max(0, sib.findIndex((l) => l.id === level.id));
    const dv = derived();
    // 血量跟着角色的出手能力走：按「这一下大概能打掉多少」推算要挨几下，不写死数字
    // perHit：常规连击（1.15）× 答得快（1.10）－ 妖兽护甲，下限 8 防止开局太软
    const armor = Math.min(8, 2 + Math.floor(idx * 0.8));
    const perHit = Math.max(8, dv.dmgBase * 1.15 * 1.10 - armor);
    // 一局 9～13 题才分胜负：前面关卡至少 9 题，同校靠后的关多挨几下
    const hits = 9 + Math.min(4, Math.floor(idx / 2));
    return Math.round(perHit * hits);
  }
  function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
  // 本关的题先出，再出本区域其他关的题；同区共 40 题，够打满 12 / 24 回合不重样
  function buildPool(region, level) {
    // 先出「这一关还没出过的题」，再出本区域其他关没出过的题，最后才轮到出过的
    // 这样同一关反复练不会老是同一批题（轮换记录在存档 S.recentQ 里，跨局跨机器都有效）
    const seen = (S && S.recentQ) || [];
    const order = (arr) => {
      const fresh = [], old = [];
      arr.forEach((q) => { (seen.indexOf(q.q) < 0 ? fresh : old).push(q); });
      return shuffle(fresh).concat(shuffle(old));
    };
    const own = level && GD.questions[level.id] ? order(GD.questions[level.id].slice()) : [];
    const rest = [];
    const ids = levelsOf(region).map((l) => l.id).filter((id) => !level || id !== level.id);
    ids.forEach((id) => { (GD.questions[id] || []).forEach((q) => rest.push(q)); });
    return own.concat(order(rest));
  }

  // 每一局有一个局号：退出/重开时局号 +1，旧局挂着的回合一到点就自动作废
  function btLater(fn, ms) {
    const sid = B.sid;
    return setTimeout(() => { if (B.sid === sid) fn(); }, ms);
  }

  // 主动退出：局号 +1 让挂起的回合全部作废，读秒停、对战房释放
  function quitBattle() {
    B.sid = (B.sid || 0) + 1;
    B.paused = false;
    B.answered = false;
    if (B.timer) { clearInterval(B.timer); B.timer = null; }
    if (B.mode === 'duel') {
      clearInterval(DL.poll);
      DL.poll = null;
      DL.wantEnd = false;
      if (DL.room) { api('/api/duel/leave', {}).catch(() => { }); DL.room = null; }
    }
    B.running = false;
    B.waitEnd = false;
    const bi = $('bt-items');
    if (bi) bi.classList.remove('on');
    hideSpeech();
    const box = $('bt-qbox');
    if (box) box.style.visibility = 'hidden';
    bgm('hub');
    // 中途退出也要把这一局留下的东西存下（心魔、知识点、今日修行进度不丢）
    save();
    renderHub();
    show('scr-hub');
    sfx('page');
  }

  function startBattle(mode) {
    if (!curLevel) return;
    const c = charOf(S.charId);
    B.sid = (B.sid || 0) + 1;
    B.paused = false;
    B.answered = false;
    B.mode = mode;
    B.level = curLevel;
    B.region = regionOf(curLevel.region);
    B.round = 1;
    B.active = 0;
    B.pool = buildPool(B.region, curLevel);
    B.poolIdx = 0;
    B.asked = [];
    B.running = true;
    B.used = 0;
    B.buff = { dmg: 1, guard: 0, soul: 0 };
    B.earned = [];
    B.said = { good: 0, bad: 0, hurt: 0 };
    const dv = derived();
    const bst = GD.beasts[curLevel.beast];
    const self = {
      name: `${c.name}`, img: `../素材/角色/3D版/0${c.id}-${c.name}.png`,
      hp: dv.hpMax, max: dv.hpMax, combo: 0, wu: 0, dao: c.dao, correct: 0, wrong: [], isPlayer: true
    };
    let foe;
    const isDuel = mode === 'duel' && DL && DL.room;
    if (mode === 'solo') {
      const sib = levelsOf(curLevel.region);
      const bidx = Math.max(0, sib.findIndex((l) => l.id === curLevel.id));
      foe = {
        name: curLevel.beast, img: bst.img, hp: beastHp(curLevel), max: beastHp(curLevel),
        combo: 0, wu: 0, dao: bst.dao, correct: 0, wrong: [], isPlayer: false, line: bst.line,
        armor: dv.foeArmor(bidx)
      };
    } else if (isDuel) {
      const rd = DL.room;
      self.hp = rd.me.hp;
      self.max = rd.me.max || 100;
      self.combo = rd.me.combo || 0;
      const oc = charOf(rd.opp.charId || 1);
      foe = {
        name: rd.opp.nick, img: `../素材/角色/3D版/0${oc.id}-${oc.name}.png`,
        hp: rd.opp.hp, max: rd.opp.max || 100, combo: rd.opp.combo || 0, wu: 0, dao: oc.dao,
        correct: rd.opp.correct || 0, wrong: [], isPlayer: true
      };
    } else {
      foe = {
        name: '对手', img: `../素材/角色/3D版/0${((c.id % 6) + 1)}-${charOf(((c.id % 6) + 1)).name}.png`,
        hp: dv.hpMax, max: dv.hpMax, combo: 0, wu: 0, dao: charOf(((c.id % 6) + 1)).dao,
        correct: 0, wrong: [], isPlayer: true
      };
    }
    B.sides = [self, foe];
    $('bt-stage').style.backgroundImage = `url('${B.region.bg}')`;
    $('bt-img-a').src = self.img;
    $('bt-img-b').src = foe.img;
    const sideB = document.querySelector('.bt-side.bt-b');
    if (sideB) sideB.classList.toggle('beast', mode === 'solo');
    $('bt-name-a').textContent = self.name;
    $('bt-name-b').textContent = foe.name;
    $('bt-qi-line').textContent = mode === 'solo'
      ? (foe.line || '')
      : isDuel ? `对手在线：${foe.name}　你们同时答题，答对就打对方。`
        : '两人同屏，轮流作答，互不可见。';
    B.round = 1;
    // 上一局的题面、选项、道具提示不能带进新一局
    $('bt-qtitle').textContent = '';
    $('bt-opts').innerHTML = '';
    if ($('bt-qbox')) $('bt-qbox').style.visibility = 'hidden';
    if ($('bt-timer')) $('bt-timer').style.width = '100%';
    biMsg('');
    initStage();
    renderHp();
    renderBuff();
    renderBattleBag();
    $('bt-items').classList.remove('on');
    show('scr-battle');
    bgm('battle');
    btLater(() => { banner(mode === 'solo' ? `妖 兽 · ${foe.name}` : '在 线 对 战'); sfx('bell'); }, 180);
    // 开局角色先交代一句（文字，不配音，免得和剧情语音打架）
    if (c.lines && c.lines.start) btLater(() => showSpeech(c.lines.start, '', true), 1500);
    if (isDuel) startDuelPoll();
    btLater(nextRound, 900);
  }

  function renderHp() {
    const [a, b] = B.sides;
    const pa = Math.max(0, (a.hp / a.max) * 100);
    const pb = Math.max(0, (b.hp / b.max) * 100);
    $('bt-hp-a').style.width = pa + '%';
    $('bt-hp-b').style.width = pb + '%';
    $('bt-hpt-a').style.width = pa + '%';
    $('bt-hpt-b').style.width = pb + '%';
    $('bt-name-a').textContent = a.name;
    $('bt-name-b').textContent = b.name;
    $('bt-hpv-a').textContent = `${a.hp} / ${a.max}`;
    $('bt-hpv-b').textContent = `${b.hp} / ${b.max}`;
    const ca = $('bt-combo-a'), cb = $('bt-combo-b');
    ca.textContent = a.combo >= 2 ? `连击 ×${a.combo}` : '';
    cb.textContent = b.combo >= 2 ? `连击 ×${b.combo}` : '';
    ca.classList.toggle('on', a.combo >= 2);
    cb.classList.toggle('on', b.combo >= 2);
    ca.classList.toggle('hot', a.combo >= 3);
    cb.classList.toggle('hot', b.combo >= 3);
    const wa = $('bt-wu-a'), wb = $('bt-wu-b');
    wa.textContent = a.wu > 0 ? `悟道 ×${a.wu}` : '';
    wb.textContent = b.wu > 0 ? `悟道 ×${b.wu}` : '';
    wa.classList.toggle('on', a.wu > 0);
    wb.classList.toggle('on', b.wu > 0);
    const needTxt = B.mode === 'solo' ? ` · 答对 ${a.correct}/${TRIAL_PASS}` : '';
    $('bt-round').textContent = `第 ${B.round} / 12 回合${needTxt}`;
    // 灵力跌到三成以下：角色主动开口（每局只说一次）
    if (B.running && !B.lowSaid && a.max && a.hp > 0 && a.hp / a.max <= 0.3) {
      B.lowSaid = true;
      btLater(() => showSpeech(charOf(S.charId).lines.low, '险境'), 260);
    }
  }

  /* ---------------- 战斗中的道具 ---------------- */
  let biMsgTimer = null;
  function biMsg(t) {
    const el = $('bi-msg');
    if (!el) return;
    el.textContent = t || '';
    clearTimeout(biMsgTimer);
    if (t) biMsgTimer = setTimeout(() => { el.textContent = ''; }, 4200);
  }
  function renderBattleBag() {
    const grid = $('bt-items-grid');
    if (!grid) return;
    const list = bagList();
    $('bt-bagcount').textContent = bagTotal();
    $('bi-left').textContent = `本局还能用 ${Math.max(0, itemLimit() - B.used)} 次`;
    if (!list.length) {
      grid.innerHTML = `<div class="bi-empty">行囊是空的。回主界面点「行囊」，用灵魄换几件再来。</div>`;
      return;
    }
    grid.innerHTML = list.map((it) => `
      <button class="bi-cell" data-id="${it.id}">
        ${itemGlyph(it, 'sm')}
        <span class="bic-name">${it.name}</span>
        <span class="bic-n">×${itemCount(it.id)}</span>
      </button>`).join('');
    qsa('.bi-cell', grid).forEach((b) => {
      b.onclick = () => useItem(b.dataset.id);
    });
  }
  function renderBuff() {
    const el = $('bt-buff-a');
    if (!el) return;
    const chips = [];
    if (B.buff && B.buff.dmg > 1) chips.push(`<b class="bf dmg">增伤 ×${B.buff.dmg}</b>`);
    if (B.buff && B.buff.guard) chips.push(`<b class="bf guard">减伤 ${Math.round((1 - B.buff.guard) * 100)}%</b>`);
    if (B.buff && B.buff.soul) chips.push(`<b class="bf soul">灵魄 +${B.buff.soul}</b>`);
    el.innerHTML = chips.join('');
    // 对手（妖兽）的护甲摆在它的名牌下面，学生看得见“为什么这一下打得少”
    const eb = $('bt-buff-b');
    if (eb) {
      const foe = B.sides && B.sides[1];
      eb.innerHTML = foe && foe.armor ? `<b class="bf armor">护甲 ${foe.armor}</b>` : '';
    }
  }
  /* 小提示：按知识点给一句「怎么做」的方法引导，不直接给答案
     用法：消耗一件「明心镜」（顺带划掉两个错项）；行囊里没有时可花 1 次灵魄换一件 */
  function tipOf(k) {
    const list = GD.tips || [];
    for (let i = 0; i < list.length; i++) {
      const t = list[i];
      for (let j = 0; j < t.kw.length; j++) {
        if (k && k.indexOf(t.kw[j]) >= 0) return t.tip;
      }
    }
    return GD.tipFallback || '';
  }
  function useItem(id) {
    if (!B.running) { biMsg('本局已经结束了。'); return; }
    const it = ITEM[id];
    if (!it) return;
    if (itemCount(id) <= 0) { biMsg('这件已经用完了。'); return; }
    if (B.used >= itemLimit()) { biMsg('一局道具用满了，留着下一局吧。'); return; }
    if (B.answered || !B.q) { biMsg('等下一题出来再用。'); return; }

    const side = B.active === 0 ? 'a' : 'b';
    const me = B.sides[B.active];
    let done = false;

    if (it.use === 'heal') {
      const before = me.hp;
      me.hp = Math.min(me.max, me.hp + it.v);
      floatDmg(side, `+${me.hp - before}`, 'heal');
      spark(side, false);
      callout(`「${it.name} · 灵力回升」`);
      // 在线对战：回血也要让对面看到（服务器是权威血量）
      if (B.mode === 'duel' && me.hp > before) api('/api/duel/self', { heal: me.hp - before });
      done = true;
    } else if (it.use === 'dmg') {
      B.buff.dmg = it.v;
      callout(`「${it.name} · 出手更重」`);
      done = true;
    } else if (it.use === 'guard') {
      B.buff.guard = it.v;
      callout(`「${it.name} · 护住周身」`);
      done = true;
    } else if (it.use === 'soul') {
      B.buff.soul += it.v;
      floatDmg(side, `灵魄 +${it.v}`, 'heal');
      callout(`「${it.name} · 灵气聚拢」`);
      done = true;
    } else if (it.use === 'time') {
      B.tLeft += it.v;
      B.tTotal = Math.max(B.tTotal, B.tLeft);
      callout(`「${it.name} · 时间宽裕」`);
      done = true;
    } else if (it.use === 'hint') {
      const opts = qsa('.opt').filter((b) => !b.classList.contains('cut'));
      const wrong = opts.filter((b) => 'ABCD'.indexOf(b.dataset.k) !== B.q.a);
      if (wrong.length < 3) { biMsg('这一题已经没有可划的选项了。'); return; }
      shuffle(wrong.slice()).slice(0, it.v).forEach((b) => {
        b.classList.add('cut');
        b.disabled = true;
      });
      callout(`「${it.name} · 照见两处岔路」`);
      done = true;
    }
    if (!done) { biMsg('这件现在用不上。'); return; }

    takeItem(id);
    B.used++;
    S.stats.used = (S.stats.used || 0) + 1;
    save();
    // 用完道具，角色顺手说一句（只显示文字）
    const il = charOf(S.charId).lines;
    if (il && il.item) btLater(() => showSpeech(il.item, '', true), 700);
    sfx('qi');
    renderHp();
    renderBuff();
    renderBattleBag();
    biMsg(`用了「${it.name}」。${it.tip || ''}`);
  }

  /* ---------------- 战斗演出 ---------------- */
  function initStage() {
    const box = $('bt-motes');
    if (box && !box.childElementCount) {
      for (let i = 0; i < 24; i++) {
        const m = document.createElement('i');
        m.className = 'mote';
        m.style.left = (4 + Math.random() * 92).toFixed(1) + '%';
        m.style.bottom = (-8 + Math.random() * 62).toFixed(1) + '%';
        m.style.animationDuration = (6 + Math.random() * 7).toFixed(1) + 's';
        m.style.animationDelay = (-Math.random() * 9).toFixed(1) + 's';
        m.style.opacity = (0.4 + Math.random() * 0.5).toFixed(2);
        box.appendChild(m);
      }
    }
    qsa('.bt-side').forEach((el) => el.classList.remove('ko', 'attacking', 'hurt'));
    hideSpeech();
    B.lowSaid = false;
    const sp = $('bt-speech');
    if (sp) {
      sp.onclick = () => {
        if (!speechVoice) return;
        try {
          const a = new Audio(speechVoice);
          a.volume = (S.settings.vol / 100) * 0.95;
          a.play().catch(() => { });
        } catch (e) { }
      };
    }
    const ab = $('bt-audio');
    if (ab) {
      ab.classList.toggle('off', !S.settings.bgm);
      ab.onclick = toggleBattleMusic;
    }
    const bb = $('bt-bagbtn');
    if (bb) {
      bb.onclick = () => {
        const box = $('bt-items');
        renderBattleBag();
        box.classList.toggle('on');
        biMsg('');
        sfx('page');
      };
    }
    const bc = $('bi-close');
    if (bc) bc.onclick = () => { $('bt-items').classList.remove('on'); sfx('page'); };
  }

  function toggleBattleMusic() {
    S.settings.bgm = !S.settings.bgm;
    save();
    $('bt-audio').classList.toggle('off', !S.settings.bgm);
    const cb = $('set-bgm');
    if (cb) cb.checked = S.settings.bgm;
    if (S.settings.bgm) { curBgm = ''; bgm('battle'); }
    else { bgmEl.pause(); }
  }

  function banner(text) {
    const el = $('bt-banner');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 1200);
  }

  function callout(text) {
    const el = $('bt-callout');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 1000);
  }

  /* 角色自述气泡：灵力将尽 / 获胜 / 失利，点一下可以再听一遍台词 */
  let speechVoice = '';
  function charVoice(kind) {
    const c = charOf(S.charId);
    return `../素材/音频/台词/0${c.id}-${c.name}-${kind}.wav`;
  }
  // 只出声音、不弹气泡：受伤 / 答对 / 答错（同一句 600ms 内不重复播）
  let lastVoiceAt = 0, lastVoiceKind = '', curVoiceAudio = null;
  function playCharVoice(kind, gap) {
    if (!S || !S.settings.sfx) return;
    const now = Date.now();
    // 同一句 650ms 内不重复；换一句时把上一句掐掉，宁可打断也不叠音
    if (kind === lastVoiceKind && now - lastVoiceAt < (gap || 650)) return;
    if (curVoiceAudio) { try { curVoiceAudio.pause(); } catch (e) { } curVoiceAudio = null; }
    lastVoiceAt = now; lastVoiceKind = kind;
    try {
      const a = new Audio(charVoice(kind));
      a.volume = (S.settings.vol / 100) * 0.95;
      curVoiceAudio = a;
      a.play().catch(() => { });
    } catch (e) { }
  }
  /* ---- 分级受伤声：血量高=轻伤、中段=受伤、见底=重伤 ----
     每档一份素材，播放时再随机微调音高与语速，听起来不重复；同一档连着挨打不会重放同一句 */
  function hurtTier(ratio) { return ratio > 0.6 ? '轻伤' : ratio > 0.3 ? '受伤' : '重伤'; }
  function hurtSrc(tier) {
    const c = charOf(S.charId);
    if (tier === '受伤') return `../素材/音频/台词/0${c.id}-${c.name}-受伤.wav`;
    return `../素材/音频/台词/受伤分级/0${c.id}-${c.name}-${tier}.wav`;
  }
  let lastHurtSrc = '', lastHurtLine = '', hurtAudio = null;
  // 痛呼只要开头一下：超过这个时长就淡出掐掉，别把长音拖在回合里
  const HURT_CAP = { '轻伤': 0.5, '受伤': 0.6, '重伤': 0.8 };
  function playHurtVoice(ratio) {
    if (!S || !S.settings.sfx) return;
    let tier = hurtTier(ratio);
    let src = hurtSrc(tier);
    // 连着挨打同一档时，借上一档的素材换换口味，避免听成同一句
    if (src === lastHurtSrc) src = hurtSrc(tier === '轻伤' ? '受伤' : tier === '重伤' ? '受伤' : '轻伤');
    if (hurtAudio) { try { hurtAudio.pause(); } catch (e) { } }
    try {
      const a = new Audio(src);
      a.volume = (S.settings.vol / 100) * (tier === '重伤' ? 0.95 : 0.8);
      a.playbackRate = 1.06 + Math.random() * 0.14;   // 音高/语速抖动 + 略快，听起来只有短促一声
      hurtAudio = a;
      a.play().catch(() => { });
      // 掐尾巴：淡出后停掉，余下部分不再播
      const cap = (HURT_CAP[tier] || 0.6) * 1000;
      setTimeout(() => {
        if (hurtAudio !== a) return;
        let v = a.volume;
        const iv = setInterval(() => {
          v -= a.volume / 3;
          if (v <= 0.03) { clearInterval(iv); try { a.pause(); } catch (e) { } }
          else a.volume = v;
        }, 45);
      }, cap);
      lastHurtSrc = src;
      lastVoiceKind = '';
    } catch (e) { }
  }
  function pickHurtLine(ratio) {
    const tf = hurtTier(ratio);
    const key = tf === '轻伤' ? '轻' : tf === '受伤' ? '中' : '重';
    const pool = (GD.hurtLine && GD.hurtLine[key]) || [];
    const cl = charOf(S.charId).lines || {};
    const all = pool.concat(key === '中' && cl.hurt ? [cl.hurt] : []);
    if (!all.length) return '';
    let t = all[Math.floor(Math.random() * all.length)];
    if (t === lastHurtLine && all.length > 1) t = all[(all.indexOf(t) + 1) % all.length];
    lastHurtLine = t;
    return t;
  }
  // 说完一句（带配音的走气泡；不带配音的只显示文字）
  function charSay(kind, text, withVoice) {
    if (!text) return;
    showSpeech(text, withVoice ? kind : '', true);
    if (withVoice) playCharVoice(kind, 900);
    else { /* 纯文字，不配音 */ }
  }
  function showSpeech(text, kind, reverse) {
    const el = $('bt-speech');
    if (!el) return;
    $('bs-name').textContent = charOf(S.charId).name;
    $('bs-text').textContent = text;
    speechVoice = kind ? charVoice(kind) : '';
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    if (!reverse && kind) {
      try {
        const a = new Audio(speechVoice);
        a.volume = (S.settings.vol / 100) * 0.95;
        a.play().catch(() => { });
      } catch (e) { }
    }
  }
  function hideSpeech() {
    const el = $('bt-speech');
    if (el) el.classList.remove('on');
  }
  // 妖兽出手：妖气特效（三张轮换）+ 位置对准玩家一侧
  function beastStrikeFx() {
    const list = GD.beastFx || [];
    if (!list.length) return;
    const img = document.createElement('img');
    img.src = list[(B.round - 1) % list.length];
    img.className = 'beastfx';
    img.style.left = '4%';
    img.style.top = '18%';
    $('bt-fx').appendChild(img);
    setTimeout(() => img.remove(), 720);
  }

  function spark(side, big) {
    const el = document.createElement('i');
    el.className = 'spark';
    el.style.left = side === 'a' ? '24%' : '70%';
    el.style.top = (big ? 36 : 44) + '%';
    if (big) el.style.transform = 'scale(1.45)';
    $('bt-hit').appendChild(el);
    setTimeout(() => el.remove(), 560);
  }

  function flashFx() {
    const el = $('bt-flash');
    if (!el) return;
    el.classList.remove('on');
    void el.offsetWidth;
    el.classList.add('on');
    setTimeout(() => el.classList.remove('on'), 320);
  }

  // 定格：命中那一瞬把整场演出按住几十毫秒，打击感最便宜也最有效的一招
  function hitStop(ms) {
    const el = $('bt-stage');
    if (!el) return;
    el.classList.add('hitstop');
    clearTimeout(B.hitStopTimer);
    B.hitStopTimer = setTimeout(() => el.classList.remove('hitstop'), ms || 120);
  }

  // 受击推移：被打的一方短促后仰再弹回
  function pushSide(side) {
    const el = document.querySelector('.bt-side.bt-' + side);
    if (!el) return;
    el.classList.remove('push');
    void el.offsetWidth;
    el.classList.add('push');
    setTimeout(() => el.classList.remove('push'), 320);
  }

  function shakeStage() {
    const el = $('bt-stage');
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 380);
  }

  function skillOfSide(side) {
    const who = B.sides[side === 'a' ? 0 : 1];
    if (!who || !who.isPlayer) return '扑击';
    const c = GD.chars.find((x) => x.dao === who.dao);
    return c ? c.skill : '本命式';
  }

  function nextRound() {
    if (!B.running) return;
    if (B.round > 12) return endBattle('draw');
    const [a, b] = B.sides;
    if (a.hp <= 0 || b.hp <= 0) return endBattle(a.hp <= 0 ? 'lose' : 'win');

    B.active = 0;
    banner(`第 ${B.round} 回合`);
    sfx('bell');
    btLater(askQuestion, 620);
  }

  function currentQuestion() {
    if (!B.pool || !B.pool.length) B.pool = buildPool(B.region, B.level);
    if (B.poolIdx >= B.pool.length) {
      const last = (B.asked || []).slice(-6);
      let again = buildPool(B.region, B.level).filter((q) => last.indexOf(q.q) < 0);
      if (!again.length) again = buildPool(B.region, B.level);
      B.pool = again;
      B.poolIdx = 0;
    }
    const q = B.pool[B.poolIdx++];
    B.asked = (B.asked || []).concat(q.q);
    // 记进"最近出过的题"，下一次尽量换题
    S.recentQ = ((S.recentQ || []).concat(q.q)).slice(-40);
    return q;
  }

  function askQuestion() {
    if (!B.running) return;
    const q = currentQuestion();
    B.q = q;
    B.answered = false;
    $('bt-qtitle').textContent = `（${B.mode === 'duel' ? '你' : B.sides[B.active].name}）${q.q}`;
    const box = $('bt-opts');
    box.innerHTML = '';
    q.o.forEach((text, i) => {
      const btn = document.createElement('button');
      btn.className = 'opt';
      btn.dataset.k = 'ABCD'[i];
      btn.textContent = text;
      btn.onclick = () => answer(i);
      box.appendChild(btn);
    });
    B.tTotal = derived().answerTime;
    B.tLeft = B.tTotal;
    renderBattleBag();
    renderBuff();
    // 出题时双方都进「候招」姿态，各自动起来
    qsa('.bt-side').forEach((el) => el.classList.add('waiting'));
    startTimer();
    $('bt-qbox').style.visibility = 'visible';
  }

  // 时间流逝的滴答声：用内嵌的两段短音，最后 5 秒换更急的一声
  const tickCache = {};
  function tickSound(urgent) {
    if (!S || !S.settings.sfx || !GD.tick) return;
    const k = urgent ? 'urg' : 'soft';
    let a = tickCache[k];
    if (!a) { a = new Audio(GD.tick[k]); tickCache[k] = a; }
    try {
      a.volume = (S.settings.vol / 100) * (urgent ? 0.85 : 0.5);
      a.currentTime = 0;
      a.play().catch(() => { });
    } catch (e) { }
  }

  function startTimer() {
    clearInterval(B.timer);
    let last = Math.ceil(B.tLeft);
    B.timer = setInterval(() => {
      B.tLeft -= 0.1;
      const pct = Math.max(0, B.tLeft / B.tTotal);
      $('bt-timer').style.width = (pct * 100) + '%';
      $('bt-timer-box').classList.toggle('warn', pct <= 0.34);
      // 每过一秒响一下；最后 5 秒换成更急的声音
      const sec = Math.ceil(B.tLeft);
      if (sec !== last) {
        last = sec;
        if (sec > 0) tickSound(sec <= 5);
      }
      if (B.tLeft <= 0) {
        clearInterval(B.timer);
        if (!B.answered) answer(-1);
      }
    }, 100);
  }

  function answer(choice) {
    if (B.answered) return;
    B.answered = true;
    clearInterval(B.timer);
    qsa('.bt-side').forEach((el) => el.classList.remove('waiting'));
    const q = B.q;
    const right = choice === q.a;
    const me = B.sides[B.active];
    const foe = B.sides[1 - B.active];

    qsa('.opt').forEach((b, i) => {
      b.disabled = true;
      if (i === q.a) b.classList.add('right');
      if (i === choice && !right) b.classList.add('wrong');
    });

    const ratio = B.tLeft / B.tTotal;
    const Kt = ratio > 0.5 ? 1.15 : ratio > 0.3 ? 1.05 : 1.0;
    const dv = derived();
    let dmg = 0;

    if (right) {
      me.correct++;
      me.combo++;
      S.stats.answered = (S.stats.answered || 0) + 1;
      S.stats.correct = (S.stats.correct || 0) + 1;
      S.stats.bestCombo = Math.max(S.stats.bestCombo || 0, me.combo);
      addLit(q.k);
      dailyAdd('c', 1);
      dailyAdd('combo', me.combo);
      const Kc = me.combo >= 3 ? 1.30 : me.combo === 2 ? 1.15 : 1.00;
      const Km = GD.counter[me.dao] === foe.dao ? 1.20 : GD.counter[foe.dao] === me.dao ? 0.85 : 1.00;
      const raw = Math.round((dv.dmgBase * Kc * Kt * Km + 3 * me.wu) * (B.buff.dmg || 1));
      me.wu = 0;
      // 判定顺序写死：击缝（穿甲）→ 护甲减法。一次攻击只走一条路，学生不用算两套。
      const armor = foe.armor || 0;
      const pierced = armor > 0 && Math.random() < dv.pierce;
      dmg = armor > 0 && !pierced ? Math.max(1, raw - armor) : raw;
      B.lastPierce = pierced;
      const side = B.active === 0 ? 'a' : 'b';
      pulse(side, 'attacking');
      callout(`「${skillOfSide(side)}」`);
      sfx('swing');
      btLater(() => sfx('cast'), 90);
      showFx(side);
      // 角色开口：连击到 3 说连击台词，否则夸一句（每局最多 2 次；用飘字，不抢受伤气泡）
      const cl = charOf(S.charId).lines;
      if (B.said && B.said.good < 2) {
        B.said.good++;
        const t = me.combo >= 3 && cl.combo ? cl.combo : cl.good;
        btLater(() => { callout(t); playCharVoice('答对', 900); }, 460);
      } else if (me.combo >= 3) {
        callout(cl.combo || '连击！');
      }
    } else {
      me.combo = 0;
      me.wu = Math.min(2, me.wu + 1);
      const hurt = B.buff.guard ? Math.max(1, Math.round(dv.selfHurt * B.buff.guard)) : dv.selfHurt;
      me.hp = Math.max(0, me.hp - hurt);
      S.stats.answered = (S.stats.answered || 0) + 1;
      pulse(B.active === 0 ? 'a' : 'b', 'hurt');
      floatDmg(B.active === 0 ? 'a' : 'b', `-${hurt}`, 'self');
      sfx('drain');
      // 在线对战：自己挨的也要上报，对手那边才看得到
      if (B.mode === 'duel') duelSelf(hurt);
      // 答错：角色提醒一句 + 童声（每局最多 2 次，之后只出声音）
      const cl2 = charOf(S.charId).lines;
      if (B.said && B.said.bad < 2) {
        B.said.bad++;
        btLater(() => { callout(cl2.bad); playCharVoice('答错', 900); }, 300);
      } else {
        playCharVoice('答错', 1200);
      }
      const w = { q: q.q, o: q.o.slice(), a: q.a, k: q.k, mine: choice < 0 ? '（超时未答）' : q.o[choice] };
      me.wrong.push({ q: q.q, mine: w.mine, right: q.o[q.a], k: q.k });
      addDemon(w);
    }

    btLater(() => {
      if (right) {
        // 打击感三件套：定格（命中的一瞬间把画面停住）→ 抖动 → 目标后仰推移
        hitStop(120);
        pushSide(B.active === 0 ? 'b' : 'a');
        foe.hp = Math.max(0, foe.hp - dmg);
        const big = me.combo >= 3 || dmg >= 20;
        const foeSide = B.active === 0 ? 'b' : 'a';
        floatDmg(foeSide, `-${dmg}`, big || B.lastPierce ? 'crit' : '');
        spark(foeSide, big);
        pulse(foeSide, 'hurt');
        sfx(big ? 'crit' : 'impact');
        if (B.lastPierce) {
          btLater(() => { callout('穿甲！'); sfx('crit'); }, 120);
        }
        if (big) { flashFx(); shakeStage(); }
        // 在线对战：把这一击上报，服务器扣对手的血
        if (B.mode === 'duel') duelHit(dmg);
      }
      renderHp();
      // 妖兽反击（仅单人试炼；在线对战由真人对手自己出招）
      if (B.mode === 'solo') {
        btLater(() => {
          if (foe.hp <= 0) return finishRound();
          const sib = levelsOf(B.region);
          const idx = sib.findIndex((l) => l.id === B.level.id);
          // 连对三题以上：出手比它快，这一记扑击被你闪开（连击不只是好看，也是保命）
          if (me.combo >= 3) {
            callout('闪身 · 连击三式');
            sfx('swing');
            btLater(finishRound, 320);
            return;
          }
          const back0 = Math.round(4 + Math.min(idx, 4) * 0.8);
          const back = B.buff.guard ? Math.max(1, Math.round(back0 * B.buff.guard)) : back0;
          callout(`「${foe.name} · 扑击」`);
          sfx('roar');
          beastStrikeFx();
          pulse('b', 'attacking');
          btLater(() => {
            B.sides[0].hp = Math.max(0, B.sides[0].hp - back);
            hitStop(110);
            pushSide('a');
            pulse('a', 'hurt');
            floatDmg('a', `-${back}`, 'self');
            spark('a', false);
            sfx('impact');
            shakeStage();
            renderHp();
            // 被打到：一定出受伤的痛呼（按血量分轻/中/重三档）；气泡每局最多 2 次，别太吵
            const hr = B.sides[0].max ? B.sides[0].hp / B.sides[0].max : 1;
            if (B.said && B.said.hurt < 2) {
              B.said.hurt++;
              const line = pickHurtLine(hr);
              showSpeech(line, '', true);
            }
            playHurtVoice(hr);
          }, 260);
          btLater(finishRound, 720);
        }, 380);
      } else {
        finishRound();
      }
    }, 320);
  }

  /* ---------------- 在线对战（服务器同步） ---------------- */
  let DL = { room: null, poll: null, wantEnd: false };
  function charImg(id) {
    const c = charOf(id || 1);
    return `../素材/角色/3D版/0${c.id}-${c.name}.png`;
  }
  function duelSync(payload) {
    if (!DL.room) return Promise.resolve(null);
    return api('/api/duel/' + payload.path, payload.body || {}).then((r) => {
      if (r && r.room) DL.room = Object.assign({}, DL.room, r.room);
      return r;
    });
  }
  // 上报：打中对方 / 自己受伤 / 回血
  function duelHit(dmg) { if (B.mode === 'duel') duelSync({ path: 'hit', body: { dmg } }); }
  function duelSelf(dmg) { if (B.mode === 'duel') duelSync({ path: 'self', body: { dmg } }); }

  function startDuelPoll() {
    clearInterval(DL.poll);
    DL.wantEnd = false;
    DL.poll = setInterval(async () => {
      const r = await api('/api/duel/current');
      if (!r.ok || !r.room) {
        if (B.running && B.mode === 'duel') { B.running = false; clearInterval(DL.poll); endBattle('draw'); }
        return;
      }
      DL.room = r.room;
      const [a, b] = B.sides;
      // 服务器说了算：我可能刚被对面打中，对面也在实时掉血
      if (typeof r.room.me.hp === 'number') {
        const old = a.hp;
        if (B.running && r.room.me.hp < old) {
          // 对面这一拳打在我身上：飘字、闪红、抖屏、受伤声，一样不能少
          const d = old - r.room.me.hp;
          a.hp = r.room.me.hp;
          hitStop(110);
          pushSide('a');
          pulse('a', 'hurt');
          floatDmg('a', `-${d}`, 'self');
          spark('a', false);
          sfx('impact');
          shakeStage();
          const hr = a.max ? a.hp / a.max : 1;
          playHurtVoice(hr);
        } else {
          a.hp = r.room.me.hp;
        }
      }
      const oldB = b.hp;
      b.hp = r.room.opp.hp;
      if (B.running && b.hp < oldB) { pulse('b', 'hurt'); floatDmg('b', `-${oldB - b.hp}`); }
      b.combo = r.room.opp.combo || 0;
      b.correct = r.room.opp.correct || 0;
      if (a.hp !== B.shownHp) { B.shownHp = a.hp; }
      renderHp();
      if (r.room.state === 'end') {
        clearInterval(DL.poll);
        const oppLeft = !r.room.winner && r.room.left && r.room.left !== r.room.side;
        const res = oppLeft ? 'oppLeft' : (r.room.winner ? (r.room.winner === r.room.side ? 'win' : 'lose') : 'draw');
        if (B.running) endBattle(res);
      } else if (r.room.state === 'cancelled') {
        clearInterval(DL.poll);
        if (B.running) endBattle('draw');
      }
    }, 1200);
  }

  /* ---------------- 发起对战面板 ---------------- */
  let dlFound = null;
  function dlMsg(t, ok) {
    const el = $('dl-msg');
    el.textContent = t;
    el.classList.toggle('ok', !!ok);
  }
  function loadOnlineList() {
    const box = $('dl-online'), cnt = $('dl-online-count');
    if (!box) return;
    api('/api/duel/online').then((r) => {
      if (!r.ok) { box.innerHTML = '<em>在线名单读不出来，先按道号直接查。</em>'; return; }
      const list = r.list || [];
      if (cnt) cnt.textContent = list.length ? `（${list.length}）` : '';
      if (!list.length) {
        box.innerHTML = '<em>现在只有你在线。让同学也进游戏，这里就会亮起来。</em>';
        return;
      }
      box.innerHTML = list.map((x, i) => `
        <button class="dl-chip${x.busy ? ' busy' : ''}" data-i="${i}" ${x.busy ? 'disabled' : ''}>
          <span class="dot"></span>${esc(x.nick)}
          <span class="qi">${esc((charOf(x.charId || 1) || {}).name || '')}${x.busy ? ' · 对战中' : ''}</span>
        </button>`).join('');
      Array.prototype.forEach.call(box.querySelectorAll('.dl-chip'), (el) => {
        el.onclick = () => {
          const x = list[parseInt(el.getAttribute('data-i'), 10)];
          if (!x || x.busy) return;
          $('dl-input').value = x.nick;
          duelLookup();
        };
      });
    });
  }

  function openDuelPanel() {
    if (!NET.on) { alert('在线对战要联机版：请用「启动信息灵境-联机版」进入。'); return; }
    if (!NET.token) { alert('请先登录账号，才能查找对手。'); return; }
    if (!curLevel) return;
    dlFound = null;
    $('dl-input').value = '';
    $('dl-target').innerHTML = '';
    $('dl-go').disabled = true;
    dlMsg('输入对方的道号，查一下在不在线。');
    $('duel-modal').classList.add('on');
  }
  function duelLookup() {
    const n = $('dl-input').value.trim();
    if (!n) { dlMsg('先写道号。'); return; }
    $('dl-go').disabled = true;
    dlMsg('正在查找…', true);
    api('/api/duel/lookup?nick=' + encodeURIComponent(n)).then((r) => {
      if (!r.ok) { dlFound = null; $('dl-target').innerHTML = ''; dlMsg(r.msg || '没找到。'); return; }
      if (!r.exists) { dlFound = null; $('dl-target').innerHTML = ''; dlMsg(r.msg); return; }
      dlFound = r;
      const c = charOf(r.charId || 1);
      $('dl-target').innerHTML = `${r.online ? '● 在线' : '○ 离线'}　<b>${esc(r.nick)}</b>　${esc(c.name)} · ${esc(c.dao)}`;
      dlMsg(r.msg, r.online && !r.busy && !r.self);
      $('dl-go').disabled = !(r.online && !r.busy && !r.self);
    });
  }
  function duelFind() {
    if (!dlFound) return;
    $('dl-go').disabled = true;
    dlMsg('正在请对方接战…', true);
    api('/api/duel/find', { nick: dlFound.nick, levelId: curLevel.id }).then((r) => {
      if (!r.ok) {
        if (r.waitSec) { dlCool(r.waitSec); return; }
        dlMsg(r.msg || '发起失败。'); $('dl-go').disabled = false; return;
      }
      DL.room = r.room;
      waitAccept();
    });
  }
  // 被拒绝后的冷却：按钮先按住，读秒到 0 再放开（服务器同样会拦）
  function dlCool(sec) {
    let left = Math.max(1, Math.ceil(sec));
    clearInterval(DL.coolIv);
    const tick = () => {
      if (!$('duel-modal').classList.contains('on')) { clearInterval(DL.coolIv); return; }
      if (left <= 0) {
        clearInterval(DL.coolIv);
        $('dl-go').disabled = false;
        dlMsg('冷却结束，可以再邀请了。', true);
        return;
      }
      $('dl-go').disabled = true;
      dlMsg(`对方刚拒绝了邀请，还要等 ${left} 秒才能再邀请他。`);
      left--;
    };
    tick();
    DL.coolIv = setInterval(tick, 1000);
  }
  function waitAccept() {
    let left = 30;
    dlMsg(`已发出，等对方接战… ${left}s`, true);
    $('dl-go').disabled = true;
    const iv = setInterval(async () => {
      left--;
      const r = await api('/api/duel/current');
      if (r.ok && r.room && r.room.state === 'playing') {
        clearInterval(iv);
        DL.room = r.room;
        $('duel-modal').classList.remove('on');
        beginDuel(r.room.levelId);
        return;
      }
      if (!r.ok || !r.room || r.room.state !== 'pending') {
        clearInterval(iv);
        if (r.room && r.room.state === 'cancelled') { dlCool(120); return; }
        dlMsg('邀请过期了，再发一次吧。');
        $('dl-go').disabled = false;
        return;
      }
      if (left <= 0) {
        clearInterval(iv);
        api('/api/duel/leave', {});
        dlMsg('等太久了，邀请已撤回。');
        $('dl-go').disabled = false;
        return;
      }
      dlMsg(`已发出，等对方接战… ${left}s`, true);
    }, 1000);
  }
  function beginDuel(levelId) {
    const lv = GD.levels.find((l) => l.id === levelId) || GD.levels[0];
    curLevel = lv;
    if (!S.storySeen) S.storySeen = {};
    startBattle('duel');
  }
  function initDuelPanel() {
    const dm = $('duel-modal'), di = $('duel-invite');
    if (!dm) return;
    $('dl-find').onclick = duelLookup;
    $('dl-input').onkeydown = (e) => { if (e.key === 'Enter') duelLookup(); };
    $('dl-go').onclick = duelFind;
    $('dl-close').onclick = () => dm.classList.remove('on');
    $('di-yes').onclick = async () => {
      const r = await api('/api/duel/accept', { accept: true });
      di.classList.remove('on');
      if (r.ok && r.room) { DL.room = r.room; beginDuel(r.room.levelId); }
    };
    $('di-no').onclick = () => { api('/api/duel/accept', { accept: false }); di.classList.remove('on'); };
    // 心跳：一直挂着也算在线，别人才找得到你
    setInterval(() => {
      if (NET.on && NET.token && S && !B.running) api('/api/ping');
    }, 25000);
    // 全服静默轮询：别人邀我时弹窗（战斗中/邀请框已开时不打扰）
    setInterval(async () => {
      if (!NET.on || !NET.token || !S) return;
      if (B.running || di.classList.contains('on')) return;
      if (document.querySelector('.modal.on')) return;
      const r = await api('/api/duel/current');
      if (r.ok && r.room && r.room.state === 'pending' && r.room.side === 'b') {
        DL.room = r.room;
        $('di-text').innerHTML = `<b>${esc(r.room.me ? r.room.opp.nick : '')}</b> 在「${esc((GD.levels.find((l) => l.id === r.room.levelId) || {}).place || '灵境')}」向你发起在线对战。<br>接战后两人同时答题，答对打对方，答错伤自己。`;
        di.classList.add('on');
        sfx('bell');
      }
    }, 5000);
  }

  // 给某一方挂一次动效类名（attacking / hurt），播完自动摘掉
  function pulse(side, cls) {
    const el = document.querySelector('.bt-side.bt-' + side);
    if (!el) return;
    el.classList.remove('waiting');
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    // 出招时留一道残影，动的更明显
    if (cls === 'attacking') {
      const img = el.querySelector('.fig img');
      if (img) {
        const c = img.cloneNode(true);
        c.className = 'shadow-clone';
        c.removeAttribute('id');
        img.parentElement.appendChild(c);
        setTimeout(() => c.remove(), 460);
      }
    }
    setTimeout(() => el.classList.remove(cls), cls === 'attacking' ? 880 : 540);
  }

  function finishRound() {
    const [a, b] = B.sides;
    if (B.mode === 'duel') {
      // 在线对战：血空了不自己判，等服务器盖章（最多等 4 秒）
      if (a.hp <= 0 || b.hp <= 0) {
        if (!B.waitEnd) {
          B.waitEnd = true;
          callout('胜 负 已 定 · 结 算 中');
          clearInterval(B.timer);
          btLater(() => {
            if (B.running && B.mode === 'duel') {
              endBattle(a.hp <= 0 ? (b.hp <= 0 ? 'draw' : 'lose') : 'win');
            }
          }, 4000);
        }
        return;
      }
    } else {
      if (a.hp <= 0) return endBattle(b.hp <= 0 ? 'draw' : 'lose');
      if (b.hp <= 0) return endBattle(a.hp <= 0 ? 'draw' : 'win');
    }
    // 回合内的道具加成立即失效（灵魄类保留到结算）
    B.buff.dmg = 1;
    B.buff.guard = 0;
    renderBuff();
    B.round++;
    renderHp();
    if (B.round > 12) return endBattle('draw');
    btLater(nextRound, 500);
  }

  function showFx(side) {
    const dao = (B.sides[side === 'a' ? 0 : 1] || {}).dao;
    const img = document.createElement('img');
    img.src = GD.fx[dao] || GD.fx[charOf(S.charId).dao];
    img.className = 'fly';
    img.style.cssText = `left:${side === 'a' ? '14%' : '54%'};top:15%;--dx:${side === 'a' ? '820px' : '-820px'}`;
    $('bt-fx').appendChild(img);
    setTimeout(() => img.remove(), 640);
  }
  function floatDmg(side, text, cls) {
    const s = document.createElement('span');
    s.textContent = text;
    if (cls) s.className = cls;
    s.style.cssText = `left:${side === 'a' ? '17%' : '64%'};top:${cls === 'crit' ? 30 : 38}%`;
    $('bt-dmg').appendChild(s);
    const box = s.parentElement.children.length;
    if (box > 8) s.parentNode.removeChild(s.parentNode.firstChild);
    setTimeout(() => s.remove(), cls === 'crit' ? 1100 : 950);
  }

  function endBattle(result) {
    if (!B.running) return;
    B.running = false;
    clearInterval(B.timer);
    const isDuel = B.mode === 'duel';
    if (isDuel) {
      clearInterval(DL.poll);
      B.waitEnd = false;
      // 平局/回合用尽：主动关房，别占着对手
      if (result === 'draw') api('/api/duel/leave', {});
      DL.room = null;
      S.stats.duelGames = (S.stats.duelGames || 0) + 1;
      if (result === 'win') S.stats.duelWins = (S.stats.duelWins || 0) + 1;
    }
    const me = B.sides[0];
    const win = result === 'win';
    const lost = result === 'lose';
    const oppLeft = result === 'oppLeft';
    if (win || lost) {
      const loser = document.querySelector(win ? '.bt-side.bt-b' : '.bt-side.bt-a');
      if (loser) loser.classList.add('ko');
    }
    sfx(win ? 'win' : lost ? 'ko' : 'tip');
    banner(win ? (isDuel ? '对 手 败 退' : '妖 兽 退 去') : lost ? (isDuel ? '你 先 倒 下' : '灵 力 耗 尽') : oppLeft ? '对 手 离 场' : '同 修 · 平');
    flashFx();
    // 角色自述：赢了说一句，输了也留一句（点了可以再听）
    if (win) showSpeech(charOf(S.charId).lines.cheer, '胜利');
    else if (lost) showSpeech(charOf(S.charId).lines.lose, '险境');
    let soul = result === 'win' ? 3 : result === 'lose' ? 1 : 2;
    soul += B.buff.soul || 0;
    S.soul += soul;
    S.stats.battles = (S.stats.battles || 0) + 1;
    if (win) S.stats.wins = (S.stats.wins || 0) + 1;
    // 掉落：赢了才拾到一件
    if (win) {
      const pool = GD.rewards.drop;
      const got = pool[Math.floor(Math.random() * pool.length)];
      addItem(got, 1);
      S.stats.drops = (S.stats.drops || 0) + 1;
      B.earned = [got];
    }
    const prev = S.best[B.level.id] || 0;
    if (me.correct > prev) S.best[B.level.id] = me.correct;
    // 通关判定：单人试炼答对 ≥ TRIAL_PASS 题即算通关（原「节点三问」页已取消）
    B.pass = null;
    if (!isDuel) {
      const lv = B.level;
      const firstPass = !S.passed[lv.id] && me.correct >= TRIAL_PASS;
      if (firstPass) {
        S.passed[lv.id] = true;
        S.qi += 50;
        dailyAdd('pass', 1);
        S.litBonus[lv.lit] = (S.litBonus[lv.lit] || 0) + 1;
        addItem(GD.rewards.passFixed, 1);
        const pool = GD.rewards.pass;
        const extra = pool[Math.floor(Math.random() * pool.length)];
        addItem(extra, 1);
        B.earned = (B.earned || []).concat([GD.rewards.passFixed, extra]);
        setTimeout(() => sfx('pass'), 500);
      }
      const sib = levelsOf(lv.region);
      const idx = sib.findIndex((l) => l.id === lv.id);
      B.pass = {
        ok: !!S.passed[lv.id],
        first: firstPass,
        need: Math.max(0, TRIAL_PASS - me.correct),
        next: sib[idx + 1] || null,
        unit: unitCheck(lv.region),
        canBreak: canBreak()
      };
    }
    save();
    btLater(() => bgm('review'), 900);
    btLater(() => showReview(result, me, soul), 1500);
  }

  /* ---------------- 复盘 ---------------- */
  function showReview(result, me, soul) {
    const c = charOf(S.charId);
    const title = B.mode === 'solo'
      ? (result === 'win' ? '妖兽退去' : result === 'lose' ? '它还在等你' : '同修')
      : (result === 'win' ? '此战我胜' : result === 'lose' ? '此战我负' : result === 'oppLeft' ? '对手离场' : '不分胜负');
    $('rv-title').textContent = title;
    const line = result === 'win' ? c.lines.win : result === 'lose' ? c.lines.lose
      : result === 'oppLeft' ? '对手半路走了，这一局不计胜负。' : '这一局到此为止，不分胜负。';
    $('rv-motto').textContent = `「${line}」`;
    const maxCombo = Math.max.apply(null, [me.combo, 0]);
    const got = (B.earned && B.earned.length)
      ? `<div class="rv-got">拾得：${B.earned.map((id) => `${ITEM[id].name} ×1`).join('　')}</div>` : '';
    $('rv-stats').innerHTML = `
      <div><b>${me.correct}</b><span>答对题数</span></div>
      <div><b>${me.wrong.length}</b><span>错题</span></div>
      <div><b>${me.hp}</b><span>剩余灵力</span></div>
      <div><b>+${soul}</b><span>灵魄</span></div>`;
    const wr = $('rv-wrong');
    if (!me.correct && !me.wrong.length) {
      wr.innerHTML = got + `<div class="wrong-item"><div class="wq">这一局还没答上一题就结束了。</div><div class="wa">下次先稳稳答对一题，再说胜负。</div></div>`;
    } else if (!me.wrong.length) {
      wr.innerHTML = got + `<div class="wrong-item"><div class="wq">这一局没有错题。</div><div class="wa">可以把这道题讲给同修听一遍，讲得清才算真会。</div></div>`;
    } else {
      wr.innerHTML = got + me.wrong.slice(0, 4).map((w) => `
        <div class="wrong-item">
          <div class="wq">${w.q}</div>
          <div class="wa">你选了：${w.mine}　正确：${w.right}</div>
          <div class="wk">知识点：${w.k}</div>
        </div>`).join('');
    }
    const firstWrong = me.wrong[0];
    const pass = B.pass || null;
    if (B.mode === 'solo' && pass) {
      if (pass.ok) {
        $('rv-title').textContent = pass.first ? '此 关 已 通' : '此 关 再 通';
        const unit = pass.unit || { total: 0, trialed: 0, ok: false };
        const lack = Math.max(0, unit.total - unit.trialed);
        $('rv-next').textContent = pass.canBreak
          ? '下一步：本单元练习已达标 —— 回地图点「突破」，可以渡劫进下一境界了。'
          : pass.next
            ? `下一步：点下面「去『${pass.next.place}』」，接着练下一处。`
            : lack
              ? `下一步：本单元还差 ${lack} 关没答对 ${TRIAL_PASS} 题，补齐才能渡劫。`
              : '下一步：本单元已全部通关，回地图点「突破」试试。';
      } else {
        $('rv-title').textContent = `还 差 ${pass.need} 题`;
        $('rv-next').textContent = firstWrong
          ? `下一步：这一局答对 ${me.correct} 题，再答对 ${pass.need} 题就通关。先把「${firstWrong.k}」这一处弄明白。`
          : `下一步：这一局答对 ${me.correct} 题，再答对 ${pass.need} 题就通关，再来一局。`;
      }
      $('rv-again').textContent = pass.ok && pass.next ? `去「${pass.next.place}」` : '再 练 一 局';
    } else {
      $('rv-next').textContent = firstWrong
        ? `下一步：回「${B.level.place}」把「${firstWrong.k}」这一处再写一遍，写完再来一局。`
        : `下一步：去下一关，把刚练的这一类判断用在新任务上。`;
      $('rv-again').textContent = B.mode === 'duel' ? '再 找 一 人' : '再 练 一 局';
    }
    $('rv-again').onclick = () => {
      if (B.mode === 'duel') { openDuelPanel(); return; }
      if (B.pass && B.pass.ok && B.pass.next) { openLevel(B.pass.next.id); return; }
      startBattle(B.mode);
    };
    $('rv-back').onclick = () => { renderHub(); show('scr-hub'); sfx('page'); };
    show('scr-review');
  }

  /* ---------------- 设置 ---------------- */
  function openSettings() {
    const st = S ? S.settings : { bgm: false, sfx: true, vol: 50 };
    $('set-bgm').checked = !!st.bgm;
    $('set-sfx').checked = !!st.sfx;
    $('set-vol').value = st.vol;
    $('modal-settings').classList.add('on');
  }
  function initSettings() {
    $('set-close').onclick = () => $('modal-settings').classList.remove('on');
    $('set-bgm').onchange = (e) => { S.settings.bgm = e.target.checked; save(); applyAudioSettings(); };
    $('set-sfx').onchange = (e) => { S.settings.sfx = e.target.checked; save(); };
    $('set-vol').oninput = (e) => { S.settings.vol = +e.target.value; save(); applyAudioSettings(); };
    $('btn-settings').onclick = () => openSettings();
    $('set-export').onclick = () => {
      const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `信息灵境-存档-${S.name || '无名'}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    };
    $('set-import').onclick = () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json';
      input.onchange = () => {
        const f = input.files[0];
        if (!f) return;
        const fr = new FileReader();
        fr.onload = () => {
          try {
            const obj = JSON.parse(fr.result);
            S = Object.assign(blankState(), obj, { settings: Object.assign(blankState().settings, obj.settings || {}) });
            save();
            renderHub();
            show('scr-hub');
            $('modal-settings').classList.remove('on');
            alert('存档已导入。');
          } catch (e) { alert('这个文件读不出来，可能不是存档。'); }
        };
        fr.readAsText(f);
      };
      input.click();
    };
    $('set-char').onclick = () => {
      $('modal-settings').classList.remove('on');
      renderChoose();
      show('scr-choose');
    };
    $('set-logout').onclick = async () => {
      if (!NET.on || !NET.token) { alert('当前是单机版，没有登录状态。'); return; }
      if (!confirm('退出后进度已同步到服务器，下次登录还能接上。确定退出？')) return;
      await api('/api/save', { save: S });
      await api('/api/logout', {}, 'POST');
      NET.token = ''; NET.user = null;
      localStorage.removeItem('xlj-token');
      localStorage.removeItem(KEY);
      S = blankState();
      $('modal-settings').classList.remove('on');
      show('scr-title');
    };
    $('set-reset').onclick = () => {
      if (!confirm('清空后所有修为与进度都会消失，确定吗？')) return;
      localStorage.removeItem(KEY);
      S = blankState();
      $('modal-settings').classList.remove('on');
      renderChoose();
      show('scr-choose');
    };
  }

  /* ---------------- 启动 ---------------- */
  function demoState() {
    return {
      name: '陆行舟', charId: 3, qi: 640, soul: 7,
      nodes: { 301: [true, true, true], 302: [true, true, false] },
      passed: { 301: true }, best: { 301: 6 },
      items: { qidan: 2, ruiyi: 1, hushen: 1, mingxin: 2, dingshen: 1, juling: 1 },
      litBonus: { 计算思维: 4, 信息意识: 2 },
      stats: { answered: 42, correct: 35, used: 3, battles: 6, wins: 4, bestCombo: 5, drops: 4 },
      settings: { bgm: false, sfx: true, vol: 50 }, createdAt: Date.now()
    };
  }
  function boot() {
    S = load() || blankState();
    // 老存档补一份入门行囊（只补一次）
    if (S.charId && !S.itemsGift) {
      S.items.qidan = (S.items.qidan || 0) + 3;
      S.items.mingxin = (S.items.mingxin || 0) + 2;
      S.items.dingshen = (S.items.dingshen || 0) + 2;
      S.itemsGift = true;
      save();
    }
    initTitle();
    initRank();
    initLevelEvents();
    initStoryEvents();
    initSettings();
    initBreak();
    initProfileEvents();
    renderChoose();
    if (S.charId) {
      document.documentElement.style.setProperty('--accent', charOf(S.charId).color);
      renderHub();
    }
    $('bt-quit').onclick = () => quitBattle();
    window.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if ($('modal-settings').classList.contains('on')) $('modal-settings').classList.remove('on');
    });

    const dm = new URLSearchParams(location.search).get('demo');
    if (dm) {
      S = demoState();
      document.documentElement.style.setProperty('--accent', charOf(S.charId).color);
      renderHub();
      if (dm === 'hub') { curRegion = 'fanchen'; renderHub(); show('scr-hub'); }
      if (dm === 'level') { openLevel(302); }
      if (dm === 'profile') { renderProfile(); show('scr-profile'); }
      if (dm === 'battle') { S.storySeen = S.storySeen || {}; S.storySeen[402] = true; openLevel(402); }
      if (dm === 'lowhp') { S.storySeen = S.storySeen || {}; S.storySeen[402] = true; openLevel(402); setTimeout(() => { B.sides[0].hp = 24; renderHp(); }, 1400); }
      if (dm === 'duo') { curLevel = GD.levels.find((l) => l.id === 402); openDuelPanel(); }
      if (dm === 'review') { curLevel = GD.levels.find((l) => l.id === 402); B.level = curLevel; B.mode = 'solo'; showReview('lose', { correct: 5, wrong: [{ q: '商品条形码的主要作用是？', mine: '显示价格', right: '唯一标识这件商品', k: '条码的作用' }], hp: 0, combo: 3 }, 1); }
      return;
    }

    // 联机版：有登录凭据就自动进门，并从服务器读回最新存档
    if (NET.on && NET.token) {
      api('/api/me').then((r) => {
        if (r.ok) {
          NET.user = r.user;
          S = mergeState(r.save);
          // 道号以服务器为准：别人是按这个名字找你对战的
          if (r.user && r.user.nick) S.name = r.user.nick;
          if (r.user && r.user.charId) S.charId = r.user.charId;
          if (!S.charId) { renderChoose(); show('scr-choose'); return; }
          try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { }
          enterGame();
        } else if (r.msg && r.msg.indexOf('停用') >= 0) {
          alert(r.msg);
          dropToken();
        } else if (r.msg && r.msg.indexOf('未登录') >= 0) {
          // 凭据已失效：清掉，交给「继续上次 / 登录」重新走一遍
          dropToken();
        }
      });
    }
  }
  document.addEventListener('DOMContentLoaded', boot);
  window.addEventListener('beforeunload', () => {
    save();
    // 关窗口前尽量把进度送回服务器
    if (NET.on && NET.token && S && navigator.sendBeacon) {
      try {
        navigator.sendBeacon('/api/save?token=' + encodeURIComponent(NET.token),
          new Blob([JSON.stringify({ save: S })], { type: 'application/json' }));
      } catch (e) { }
    }
  });
})();
