// 信息灵境 · 难度三档模拟（纯逻辑，不开浏览器）
// 来源：《游戏知识》02 §八「三档路线模拟」——高手要能赢、菜鸟要吃力、挂机要干净地输。
// 用法：node 平衡模拟.mjs
// 口径：与 game.js 的 derived()/answer() 保持一致，改数值时两处一起改。

const HPMAX = 100;          // 定 5 → 100
const DMGBASE = 12;         // 演 5 → 12
const SELFHURT = 4;         // 守 5 → 4
const PIERCE = 0.10;        // 觉 5 → 10%
const ROUNDS = 12;          // 一局 12 回合
const PASS = 5;             // 答对 5 题即通关

const armorOf = (idx) => Math.min(8, 2 + Math.floor(idx * 0.8));
// 与 game.js 的 beastHp() 同口径：血量按角色出手能力推算，一局 9～13 题
const beastHpOf = (idx) => {
  const perHit = Math.max(8, DMGBASE * 1.15 * 1.10 - armorOf(idx));
  const hits = 9 + Math.min(4, Math.floor(idx / 2));
  return Math.round(perHit * hits);
};
const backOf = (idx) => Math.round(4 + Math.min(idx, 4) * 0.8);

// 确定性随机（xorshift32 + 种子）：同种子同结果，才能当回归测试
function rng(seed) {
  let x = seed || 1;
  return () => {
    x ^= x << 13; x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5; x >>>= 0;
    return x / 4294967296;
  };
}

// 一档玩家：acc 答对率；fast 是否答得快（Kt 1.15 而非 1.0）
function playLevel(idx, profile, seed) {
  const r = rng(seed);
  let hp = HPMAX, beast = beastHpOf(idx), correct = 0, combo = 0;
  const armor = armorOf(idx);
  for (let round = 1; round <= ROUNDS; round++) {
    const right = r() < profile.acc;
    if (right) {
      correct++; combo++;
      const Kc = combo >= 3 ? 1.30 : combo === 2 ? 1.15 : 1.00;
      const Kt = profile.fast ? 1.15 : 1.00;
      const raw = Math.round(DMGBASE * Kc * Kt);
      const pierced = r() < PIERCE;
      const dmg = armor > 0 && !pierced ? Math.max(1, raw - armor) : raw;
      beast = Math.max(0, beast - dmg);
      // 答对后妖兽反击；连对三题以上闪身躲过（与 game.js 同口径）
      if (beast > 0 && combo < 3) hp = Math.max(0, hp - backOf(idx));
    } else {
      combo = 0;
      hp = Math.max(0, hp - SELFHURT);
    }
    if (hp <= 0) return { win: false, why: 'hp', correct };
    if (beast <= 0) break;           // 打赢妖兽：结束，但通关仍看答对数
  }
  return { win: correct >= PASS, why: correct >= PASS ? 'pass' : 'few', correct, hp, beast };
}

const PROFILES = {
  reference: { acc: 0.90, fast: true,  desc: '高手：几乎全对、答得快' },
  weak:      { acc: 0.40, fast: false, desc: '菜鸟：只掌握四成，还慢' },
  idle:      { acc: 0.00, fast: false, desc: '挂机：一题不答，全靠超时' },
};

const rows = [];
for (let region = 0; region < 4; region++) {
  for (let i = 0; i < 8; i++) {
    const idx = i; // 每区域内层序 0..7（与 beastHp / armor 同口径）
    const levelNo = region * 8 + i + 1;
    if (levelNo > 30) continue;
    const line = { level: levelNo, armor: armorOf(idx), beastHp: beastHpOf(idx) };
    for (const k of Object.keys(PROFILES)) {
      let wins = 0, hpDeaths = 0, sumCorrect = 0;
      const N = 40; // 每档跑 40 局，取通过率
      for (let s = 0; s < N; s++) {
        const res = playLevel(idx, PROFILES[k], 1000 + s * 7 + levelNo);
        if (res.win) wins++;
        if (res.why === 'hp') hpDeaths++;
        sumCorrect += res.correct;
      }
      line[k] = { winRate: wins / N, hpDeathRate: hpDeaths / N, avgCorrect: +(sumCorrect / N).toFixed(1) };
    }
    rows.push(line);
  }
}

const fmt = (v) => (v * 100).toFixed(0).padStart(3) + '%';
console.log('关卡  护甲  妖血 │ 高手通关  菜鸟通关  挂机通关 │ 高手均答对  菜鸟均答对');
for (const r of rows) {
  console.log(
    String(r.level).padStart(4),
    String(r.armor).padStart(5),
    String(r.beastHp).padStart(6),
    '│',
    fmt(r.reference.winRate),
    fmt(r.weak.winRate).padStart(9),
    fmt(r.idle.winRate).padStart(9),
    '│',
    String(r.reference.avgCorrect).padStart(10),
    String(r.weak.avgCorrect).padStart(10)
  );
}

// 三条硬性判据
const checks = [];
const refMin = Math.min(...rows.map((r) => r.reference.winRate));
const weakMax = Math.max(...rows.map((r) => r.weak.winRate));
const weakMin = Math.min(...rows.map((r) => r.weak.winRate));
const idleMax = Math.max(...rows.map((r) => r.idle.winRate));
const weakHpMax = Math.max(...rows.map((r) => r.weak.hpDeathRate));

checks.push(['高手每一关都通得过（≥95%）', refMin >= 0.95, '最低 ' + fmt(refMin)]);
checks.push(['菜鸟也有机会过（≥25%，别做成门槛）', weakMin >= 0.25, '最低 ' + fmt(weakMin)]);
checks.push(['菜鸟也不是全通（≤85%，有梯度）', weakMax <= 0.85, '最高 ' + fmt(weakMax)]);
checks.push(['挂机一关都过不了', idleMax === 0, '最高 ' + fmt(idleMax)]);
checks.push(['菜鸟不会被打死（hp 阵亡 ≤10%）', weakHpMax <= 0.10, '最高 ' + fmt(weakHpMax)]);

console.log('\n判据：');
let ok = true;
for (const [name, pass, detail] of checks) {
  if (!pass) ok = false;
  console.log(`  ${pass ? '✔' : '✘'} ${name}　（${detail}）`);
}
console.log(ok ? '\n结论：难度曲线成立（高手赢 / 菜鸟吃力 / 挂机输）。' : '\n结论：难度曲线有问题，需要调数值。');
process.exit(ok ? 0 : 1);
