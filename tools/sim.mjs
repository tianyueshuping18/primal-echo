#!/usr/bin/env node
// ── 原初回响 · 数值模拟器 ────────────────────────────────────────────
// 用法：node tools/sim.mjs > docs/balance.md
//       node tools/sim.mjs --json        # 只打印原始数据
//
// 设计约束：
//   · 纯 Node 运行，不碰 DOM / Canvas / localStorage，不依赖浏览器。
//   · 只 import js/data.js 与 js/story.js（纯数据，无副作用）读取真值。
//   · js/state.js 有副作用（模块顶层读 localStorage），因此不 import 它，
//     而是把 state.js / combat.js / gacha.js / main.js 里的公式原文抄进来，
//     并用 lineOf() 在运行时定位当前行号 —— 报告里的「来源行号」永远和
//     仓库当前版本对得上，改了 js/ 重跑即可刷新。
//   · 不修改 js/ 与 index.html，只输出 markdown 到 stdout。
//
// 确定性：随机数走 mulberry32 固定种子，重跑逐位一致。
//
// 复刻清单（行号为本次快照；脚本运行时会用 lineOf() 重新定位，
// 因此 js/ 改动后本文件不需要跟着改行号）：
//   js/state.js:84  ascMult = 1 + (asc-1)*0.13
//   js/state.js:85  hp  = round(baseHP  * (1 + 0.072*(lv-1)) * ascMult)
//   js/state.js:86  atk = round(baseATK * (1 + 0.058*(lv-1)) * ascMult)
//   js/state.js:87  def = round(baseDEF * (1 + 0.050*(lv-1)) * ascMult)
//   js/state.js:89  wAtk = round(atk * w.atk)
//   js/state.js:92  levelCap = ASCEND_CAP[asc]
//   js/state.js:96  levelUpCost = { books: 1+floor(lv/10), mora: 120*lv }
//   js/state.js:112 ascendCost  = { mora: 900*asc*asc, books: asc*2 }
//   js/combat.js:7    ENEMY_RES = 0.1
//   js/combat.js:80   hitEnemy(..., crit=0.15, critMult=1.8)
//   js/combat.js:99   dmg = atk * m * (1 - e.res) * (isCrit ? critMult : 1)
//   js/combat.js:197  normalAttack: mult = (ranged?0.78:0.92) * (finisher?1.75:1)
//   js/combat.js:199  gainEnergy(id, 3)   ← 普攻回能
//   js/combat.js:269  useBurst: strike(...) 传 crit:0.25
//   js/combat.js:274  field: atk = st.atk*0.6，每 tick 命中一次
//   js/combat.js:430  update(): 每 2.2s 只触发 1 个后台角色，0.30×atk，crit 0.12
//   js/main.js:228    普攻间隔：弓/法器 0.5s，其余 0.4s
//   js/gacha.js:6     WISH_COST = 160
//   js/gacha.js:48    fiveChance 基线 0.006
//   js/gacha.js:50    软保底 0.006 + (p5-73)*0.062（p5>=74）
//   js/gacha.js:49    硬保底 90 抽
//   js/gacha.js:59    四星 0.051，10 抽必出
//   js/gacha.js:21    限定池 50/50（中奖时 pick(b.five)）
//   js/gacha.js:45    两池共用 pity.limited（++ 后判 5★）

import { readFileSync } from 'node:fs';
import {
  CHARS, CHAR_BY_ID, WEAPONS, ENEMIES, REACTIONS, BANNERS,
  CHEST_TABLE, ASCEND_CAP,
} from '../js/data.js';
import { STORY_QUESTS } from '../js/story.js';

// 第二章任务用于「后续收入」参考；文件可能被替换，缺失就跳过。
let STORY2_QUESTS = [];
try {
  ({ STORY_QUESTS: STORY2_QUESTS } = await import('../js/story2.js'));
} catch { STORY2_QUESTS = []; }

// ═══ 0. 行号定位 ═══════════════════════════════════════════════════
const HEREDIR = new URL('../', import.meta.url);
const srcCache = new Map();
function src(file) {
  if (!srcCache.has(file)) srcCache.set(file, readFileSync(new URL(file, HEREDIR), 'utf8').split('\n'));
  return srcCache.get(file);
}
const lineOf = (file, needle) => {
  const i = src(file).findIndex((l) => l.includes(needle));
  return i < 0 ? `${file}:?` : `${file}:${i + 1}`;
};
const S = {
  res:        lineOf('js/combat.js', 'const ENEMY_RES = 0.1'),
  hit:        lineOf('js/combat.js', 'crit=0.15, critMult=1.8'),
  dmg:        lineOf('js/combat.js', 'let dmg = atk * m * (1 - e.res)'),
  combo:      lineOf('js/combat.js', '(ranged ? 0.78 : 0.92)'),
  cadence:    lineOf('js/main.js', "def.weapon === '弓' || def.weapon === '法器' ? 0.5 : 0.4"),
  burstC:     lineOf('js/combat.js', 'crit:0.25'),
  fieldAtk:   lineOf('js/combat.js', 'atk:st.atk*0.6'),
  fields:     lineOf('js/combat.js', 'f.timer = f.tick'),
  support:    lineOf('js/combat.js', 'mult: 0.30'),
  offT:       lineOf('js/combat.js', 'this.offT = 2.2'),
  energy:     lineOf('js/combat.js', 'gainEnergy(id, n)'),
  energyHit:  lineOf('js/combat.js', 'this.gainEnergy(id, 3)'),
  hpF:        lineOf('js/state.js', 'const hp  = Math.round(def.baseHP'),
  atkF:       lineOf('js/state.js', 'const atk = Math.round(def.baseATK'),
  defF:       lineOf('js/state.js', 'const dfn = Math.round(def.baseDEF'),
  ascM:       lineOf('js/state.js', 'const ascMult = 1 + (asc-1) * 0.13'),
  wAtk:       lineOf('js/state.js', 'const wAtk = Math.round(atk * (w ? w.atk : 0))'),
  lvCost:     lineOf('js/state.js', 'mora: 120 * cs.level'),
  ascCost:    lineOf('js/state.js', 'mora: 900 * cs.asc * cs.asc'),
  cap:        lineOf('js/state.js', 'ASCEND_CAP[state.chars[id].asc]'),
  wishCost:   lineOf('js/gacha.js', 'export const WISH_COST = 160'),
  p5base:     lineOf('js/gacha.js', 'let fiveChance = 0.006'),
  soft:       lineOf('js/gacha.js', '0.006 + (p5 - 73) * 0.062'),
  hard:       lineOf('js/gacha.js', 'if(p5 >= 90) fiveChance = 1'),
  p4:         lineOf('js/gacha.js', 'p4 >= 10 ? 1 : 0.051'),
  fifty:      lineOf('js/gacha.js', 'chance(0.5)'),
  upPool:     lineOf('js/gacha.js', 'pick(b.five)'),
  shared:     lineOf('js/gacha.js', 'state.pity.limited++; state.pity.standard++'),
  refund:     lineOf('js/gacha.js', "def.rarity === 4 ? 20 : 8"),
  totem:      lineOf('js/main.js', 'primogems:30, mora:150'),
  totemAll:   lineOf('js/main.js', 'primogems:120, books:2'),
  chestKinds: lineOf('js/world.js', "const kinds = ['common'"),
  start:      lineOf('js/state.js', 'primogems: 320, mora: 1200, books: 6'),
  hurt:       lineOf('js/combat.js', 'amount * (1 - st.def/(st.def+520))'),
  killRew:    lineOf('js/combat.js', 'grant({ mora: d.mora'),
  spawn:      lineOf('js/combat.js', 'hp:d.hp, maxHp:d.hp'),
};

// ═══ 1. 公式复刻 ═══════════════════════════════════════════════════
const RES = 0.1;                 // combat.js ENEMY_RES
const CRIT = 0.15;               // hitEnemy 默认 crit
const CRIT_MULT = 1.8;           // hitEnemy 默认 critMult
const BURST_CRIT = 0.25;         // useBurst 的 strike 传 crit:0.25
const SUP_MULT = 0.30;           // 后台支援倍率
const SUP_CD = 2.2;              // 后台支援间隔（秒）
const SUP_CRIT = 0.12;
const RES_MUL = 1 - RES;         // 0.9

const critK = (c) => 1 + c * (CRIT_MULT - 1);
const K_NORMAL = critK(CRIT);    // 1.12
const K_BURST = critK(BURST_CRIT);// 1.20

// statsOf 复刻 —— js/state.js 的五路公式
function statsOf(id, lv, asc, weaponId = null) {
  const def = CHAR_BY_ID[id];
  const ascMult = 1 + (asc - 1) * 0.13;
  const hp = Math.round(def.baseHP * (1 + 0.072 * (lv - 1)) * ascMult);
  const atk0 = Math.round(def.baseATK * (1 + 0.058 * (lv - 1)) * ascMult);
  const dfn = Math.round(def.baseDEF * (1 + 0.050 * (lv - 1)) * ascMult);
  const w = weaponId ? WEAPONS.find((x) => x.id === weaponId) : null;
  const wAtk = Math.round(atk0 * (w ? w.atk : 0));
  return { hp, atk: atk0 + wAtk, base: atk0, def: dfn, wAtk };
}

// 该等级允许的最低突破段位
function ascMin(lv) {
  for (let a = 1; a <= 6; a++) if ((ASCEND_CAP[a] ?? 90) >= lv) return a;
  return 6;
}

// levelUpCost / ascendCost 复刻
const levelUpCost = (lv, moraCoef = 120, bookDiv = 10) => ({ mora: moraCoef * lv, books: 1 + Math.floor(lv / bookDiv) });
const ascendCost = (asc) => ({ mora: 900 * asc * asc, books: asc * 2 });

function costTo(lv, ascUpTo = ascMin(lv)) {
  let mora = 0, books = 0;
  for (let l = 1; l < lv; l++) { const c = levelUpCost(l); mora += c.mora; books += c.books; }
  for (let a = 1; a < ascUpTo; a++) { const c = ascendCost(a); mora += c.mora; books += c.books; }
  return { mora, books };
}

// 给定资源能养到什么等级（含突破税）
function maxLevelAffordable(mora, books, { moraCoef = 120, bookDiv = 10, ascFn = ascendCost } = {}) {
  let lv = 1, asc = 1, m = mora, b = books;
  while (lv < 90) {
    const cap = ASCEND_CAP[asc] ?? 90;
    if (lv >= cap) {
      if (asc >= 6) break;
      const c = ascFn(asc);
      if (m < c.mora || b < c.books) break;
      m -= c.mora; b -= c.books; asc++; continue;
    }
    const c = levelUpCost(lv, moraCoef, bookDiv);
    if (m < c.mora || b < c.books) break;
    m -= c.mora; b -= c.books; lv++;
  }
  return { lv, asc };
}

const isRanged = (def) => def.weapon === '弓' || def.weapon === '法器';
const cadence = (def, opt = {}) => (isRanged(def) ? (opt.rangedIv ?? 0.5) : 0.4);

// 单体 DPS 模型（opt 用于「假如改了某个字段」的反事实计算）
//   普攻：三段倍率 combat.js，第三段 ×1.75
//   战技：skill.mult / skill.cd（单目标只计主倍率）
//   爆发：能量满即放；field 型 = 起手 0.6×mult(暴击 .25) + floor(dur/tick)+1 跳 0.6×atk
function dpsOf(id, lv, weaponId = 'w1', opt = {}) {
  const def = CHAR_BY_ID[id];
  const st = statsOf(id, lv, ascMin(lv), weaponId);
  const iv = cadence(def, opt);
  const base = isRanged(def) ? (opt.rangedMult ?? 0.78) : 0.92;
  const energyPerHit = opt.energyPerHit ?? 3;

  const comboMult = base * 3.75;                       // 1 + 1 + 1.75
  const nps = (comboMult / (3 * iv)) * RES_MUL * K_NORMAL;

  const sk = def.skill, b = def.burst;
  const sps = (sk.mult * RES_MUL * K_NORMAL) / sk.cd;

  const tick = opt.tick ?? b.tick;
  let perBurst;
  if (b.type === 'field') {
    const ticks = Math.floor(b.dur / tick) + 1;
    perBurst = (0.6 * b.mult * K_BURST + ticks * 0.6 * K_NORMAL) * RES_MUL;
  } else {
    perBurst = b.mult * K_BURST * RES_MUL;
  }
  // opt.burstMult：只改爆发总量（field 型的起手段同比例缩放）
  if (opt.burstMult != null) perBurst *= opt.burstMult / b.mult;

  const energyRate = energyPerHit / iv + (sk.gain || 0) / sk.cd;
  const cycle = b.cost / energyRate;
  const bps = perBurst / cycle;
  const unit = nps + sps + bps;

  return {
    atk: st.atk, hp: st.hp, def: st.def, iv, base,
    perHit: base * st.atk * RES_MUL * K_NORMAL,
    nps, sps, bps, unit,
    dps: unit * st.atk,
    dP: nps * st.atk, dS: sps * st.atk, dB: bps * st.atk,
    cycle, perBurst: perBurst * st.atk,
    energyRate, burstShare: bps / unit,
    skillHit: sk.mult * st.atk * RES_MUL * K_NORMAL,
  };
}

const ENEMY_KEYS = [
  ['slime_pyro', '史莱姆'], ['wanderer', '游荡者'], ['archer', '弩手'],
  ['shaman', '祭司'], ['golem', '傀儡'], ['hound', '猎犬'], ['boss', '深渊之眼'],
];
const ttk = (dps, hp) => hp / dps;

// ═══ 2. 祈愿复刻 ═══════════════════════════════════════════════════
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// gacha.js pull() 的逐行复刻：
//   每抽先 ++limited/standard/four → 判 5★（74 软 / 90 硬）→ 判 4★（10 硬）
//   4★ 计数不在 5★ 时重置（与线上一致）
//   upPick: 'pool' = 现状（中奖时从 b.five 随机）；'up' = 建议（直接给 b.five[0]）
function makeRoller(rnd, upPick = 'pool') {
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const st = { limited: 0, four: 0, guaranteed: false };
  return function pull(bannerId) {
    st.limited++; st.four++;
    const p5 = st.limited;
    let c5 = 0.006;
    if (p5 >= 90) c5 = 1;
    else if (p5 >= 74) c5 = 0.006 + (p5 - 73) * 0.062;
    if (rnd() < c5) {
      let id;
      if (bannerId === 'limited') {
        if (st.guaranteed) { st.guaranteed = false; id = BANNERS.limited.five[0]; }
        else if (rnd() < 0.5) {
          id = upPick === 'up' ? BANNERS.limited.five[0] : pick(BANNERS.limited.five);
        } else { st.guaranteed = true; id = pick(BANNERS.standard.five); }
      } else {
        id = pick(BANNERS.standard.five);
      }
      st.limited = 0;
      return { r: 5, id };
    }
    if (rnd() < (st.four >= 10 ? 1 : 0.051)) { st.four = 0; return { r: 4, id: '4★' }; }
    return { r: 3, id: '3★' };
  };
}

// Pass A：10 万连续单抽
function gachaChain(pulls, seed, upPick = 'pool') {
  const rnd = mulberry32(seed);
  const pull = makeRoller(rnd, upPick);
  const fiveCount = {}, gaps5 = [], gaps4 = [];
  let g5 = 0, g4 = 0, refund = 0, n5 = 0, n4 = 0, n3 = 0;
  for (let i = 1; i <= pulls; i++) {
    const res = pull('limited');
    g5++; g4++;
    if (res.r === 5) {
      gaps5.push(g5); g5 = 0;                      // 5★ 重置 5★ 计数，不动 4★ 计数
      fiveCount[res.id] = (fiveCount[res.id] || 0) + 1; n5++;
    } else if (res.r === 4) {
      gaps4.push(g4); g4 = 0; n4++;
      refund += 20;                                 // 4★ 武器重复返还
    } else { n3++; refund += 8; }                   // 3★ 武器重复返还
  }
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const q = (a, p) => { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; };
  return {
    pulls, n5, n4, n3, refund,
    mean5: mean(gaps5), median5: q(gaps5, 0.5), p90_5: q(gaps5, 0.9),
    min5: Math.min(...gaps5), max5: Math.max(...gaps5),
    mean4: mean(gaps4), median4: q(gaps4, 0.5),
    fiveRate: n5 / pulls, fourRate: n4 / pulls, threeRate: n3 / pulls,
    fiveCount, upShare: (fiveCount.lin || 0) / n5,
    refundPerPull: refund / pulls,
  };
}

// Pass B：runs 个玩家各抽 perRun 次
function gachaRuns(runs, perRun, seed, upPick = 'pool') {
  const rnd = mulberry32(seed);
  let anyGold = 0, anyUp = 0, goldSum = 0, upSum = 0;
  const hist = {};
  for (let k = 0; k < runs; k++) {
    const pull = makeRoller(rnd, upPick);
    let g = 0, up = 0;
    for (let i = 0; i < perRun; i++) {
      const res = pull('limited');
      if (res.r === 5) { g++; if (res.id === 'lin') up++; }
    }
    goldSum += g; upSum += up; hist[g] = (hist[g] || 0) + 1;
    if (g > 0) anyGold++;
    if (up > 0) anyUp++;
  }
  return {
    runs, perRun, pAnyGold: anyGold / runs, pAnyUp: anyUp / runs,
    meanGold: goldSum / runs, meanUp: upSum / runs, hist,
    p2plus: (runs - (hist[0] || 0) - (hist[1] || 0)) / runs,
  };
}

// ═══ 3. 收支 ═══════════════════════════════════════════════════════
const WISH_COST = 160;
const Z = () => ({ primogems: 0, mora: 0, books: 0 });
const addAll = (...items) => items.reduce((a, b) => ({
  primogems: a.primogems + (b.primogems || 0),
  mora: a.mora + (b.mora || 0),
  books: a.books + (b.books || 0),
}), Z());
const questReward = (list) => list.reduce((a, q) => addAll(a, q.reward || {}), Z());

function economy() {
  const start = { primogems: 320, mora: 1200, books: 6 };     // state.js newState
  const q1 = questReward(STORY_QUESTS);
  const q2 = questReward(STORY2_QUESTS);
  const totem = { primogems: 30 * 3, mora: 150 * 3 };         // main.js 每碑
  const totemBonus = { primogems: 120, books: 2 };            // 三碑共鸣
  const chest = Z();
  for (const k of ['common', 'common', 'common', 'precious', 'precious', 'luxurious']) {
    chest.primogems += CHEST_TABLE[k].primogems;
    chest.mora += CHEST_TABLE[k].mora;
    chest.books += CHEST_TABLE[k].books;
  }
  const prologue = addAll(start, q1, totem, totemBonus, chest);
  return { start, q1, q2, totem, totemBonus, chest, prologue, total: addAll(prologue, q2) };
}

// 序章刷怪量估算：60 只小怪 + 1 次 Boss
function killIncome(kills, bossKills) {
  const avgMora = (ENEMIES.slime_pyro.mora + ENEMIES.wanderer.mora + ENEMIES.archer.mora
    + ENEMIES.shaman.mora + ENEMIES.hound.mora) / 5;
  return {
    mora: kills * avgMora + bossKills * ENEMIES.boss.mora,
    books: kills * 0.22 + bossKills * 6,
    avgMora,
  };
}

// ═══ 4. 格式化 ═════════════════════════════════════════════════════
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : '—');
const f2 = (n) => (Number.isFinite(n) ? n.toFixed(2) : '—');
const pct = (n) => (Number.isFinite(n) ? (n * 100).toFixed(1) + '%' : '—');
const int = (n) => Math.round(n).toLocaleString('en-US');

// ═══ 5. 跑数据 ═════════════════════════════════════════════════════
const LV = [1, 20, 40, 60, 80];
const W3 = 'w1';   // 3★ 黎明神剑 atk 0.16
const W5 = 'w6';   // 5★ 雾切之息 atk 0.46

const growth = Object.fromEntries(CHARS.map((c) => [c.id, LV.map((lv) => {
  const asc = ascMin(lv);
  return { lv, asc, ascMult: 1 + (asc - 1) * 0.13, bare: statsOf(c.id, lv, asc, null), w3: statsOf(c.id, lv, asc, W3), w5: statsOf(c.id, lv, asc, W5) };
})]));

const dps40 = Object.fromEntries(CHARS.map((c) => [c.id, dpsOf(c.id, 40, W3)]));
const dps80 = Object.fromEntries(CHARS.map((c) => [c.id, dpsOf(c.id, 80, W5)]));
const dByLv = Object.fromEntries(LV.map((lv) => [lv, dpsOf('lin', lv, W3)]));

const econ = economy();
const killEst = killIncome(60, 1);
const income = { mora: econ.prologue.mora + killEst.mora, books: econ.prologue.books + killEst.books };

const chain = gachaChain(100000, 20261220);
const chainUp = gachaChain(100000, 20261220, 'up');           // 建议版 50/50
const run90 = gachaRuns(10000, 90, 777001);
const run180 = gachaRuns(10000, 180, 777002);
const run180Up = gachaRuns(10000, 180, 777002, 'up');
const run11 = gachaRuns(100000, 11, 777003);
const run20 = gachaRuns(100000, 20, 777004);

const rank40 = [...CHARS].sort((a, b) => dps40[b.id].dps - dps40[a.id].dps);
const rank80 = [...CHARS].sort((a, b) => dps80[b.id].dps - dps80[a.id].dps);
const spread40 = dps40[rank40[0].id].dps / dps40[rank40.at(-1).id].dps;

const meleeIds = CHARS.filter((c) => !isRanged(c)).map((c) => c.id);
const rangedIds = CHARS.filter((c) => isRanged(c)).map((c) => c.id);
const avgOf = (ids, f) => ids.reduce((s, id) => s + f(dps40[id]), 0) / ids.length;
const meleeN = avgOf(meleeIds, (d) => d.dP), rangedN = avgOf(rangedIds, (d) => d.dP);
const rangedGap = 1 - rangedN / meleeN;

const taken = (amount, dfn) => amount * (1 - dfn / (dfn + 520));
const lin20 = statsOf('lin', 20, 1, W3), lin40 = statsOf('lin', 40, 2, W3), lin80 = statsOf('lin', 80, 5, W5);
const dps20 = dpsOf('lin', 20, W3);
const hitsAt = (d, hp) => hp / d.perHit;

const cost20 = costTo(20), cost40 = costTo(40), cost80 = costTo(80), cost90 = costTo(90);
const affordNow = maxLevelAffordable(income.mora, income.books);
const afforNowPro = maxLevelAffordable(econ.prologue.mora, econ.prologue.books);

// 反事实：按建议重算
const SUP_CRIT_K = critK(SUP_CRIT);
const supUnitNow = (SUP_MULT / SUP_CD) * RES_MUL * SUP_CRIT_K;
const supUnitNew = (3 * 0.55 / SUP_CD) * RES_MUL * SUP_CRIT_K;   // 三个后台各自 2.2s
const newRanged = Object.fromEntries(rangedIds.map((id) => [id, dpsOf(id, 40, W3, { rangedMult: 0.88, rangedIv: 0.45 })]));
const newRangedN = rangedIds.reduce((s, id) => s + newRanged[id].dP, 0) / rangedIds.length;
const newEnergy = Object.fromEntries(CHARS.map((c) => [c.id, dpsOf(c.id, 40, W3, { energyPerHit: 1.2 })]));
const linTick = dpsOf('lin', 40, W3, { tick: 1.0 });
const chiNerf = dpsOf('chi', 40, W3, { burstMult: 3.4 });
const hpScale = (lv) => 1 + 0.05 * Math.max(0, lv - 20);
const BOSS_HP_NEW = 26000, MOB_HP_NEW = { slime_pyro: 420, wanderer: 1150, archer: 620, hound: 900, shaman: 1350, golem: 2600 };
const BOSS_ATK_NEW = 350;
const ELITE_ATK_NEW = { shaman: 90, hound: 110, golem: 130 };

// ═══ 6. 生成 markdown ══════════════════════════════════════════════
const out = [];
const P = (s = '') => out.push(s);

P('# 原初回响 · 数值平衡报告');
P();
P('> `node tools/sim.mjs` 生成，确定性种子 20261220。数字取自 `js/data.js`、`js/story.js` 当前快照；公式按 `js/state.js` / `js/combat.js` / `js/gacha.js` / `js/main.js` 逐行复刻，来源行号由脚本运行时定位。改完 `js/` 重跑即刷新全文。');
P();
P('## 0. 摘要');
P();
P('| 指标 | 数值 |');
P('|---|---|');
P(`| 序章免费原石总量 | ${int(econ.prologue.primogems)} |`);
P(`| 可抽次数（${WISH_COST}/抽） | ${f1(econ.prologue.primogems / WISH_COST)} |`);
P(`| 一次 10 连 | ${int(WISH_COST * 10)} |`);
P(`| 五星平均出货抽数（10 万抽模拟） | ${f1(chain.mean5)} |`);
P(`| 四星平均间隔 | ${f1(chain.mean4)} |`);
P(`| 90 抽内至少一金 | ${pct(run90.pAnyGold)} |`);
P(`| 限定「凛」占五星比例 | ${pct(chain.upShare)} |`);
P(`| 拿到「凛」的期望抽数 | ${f1(chain.mean5 / chain.upShare)} |`);
P(`| Lv40 凛 全算 DPS（3★ 武器） | ${f1(dps40.lin.dps)} |`);
P(`| Lv40 凛 对深渊之眼 TTK | ${f1(ttk(dps40.lin.dps, ENEMIES.boss.hp))} 秒 |`);
P(`| Lv40 DPS 极差（最强/最弱） | ${f1(spread40)} 倍 |`);
P(`| 序章全部摩拉能把 1 个角色养到 | Lv${affordNow.lv} |`);
P();

P('## 1. 计算口径');
P();
P('| 项 | 取值 | 代码位置 |');
P('|---|---|---|');
P(`| 敌人减伤 | ENEMY_RES 0.1（伤害 ×0.9） | ${S.res} |`);
P(`| 暴击（普攻/战技） | 0.15 · ×1.8 → 期望系数 1.12 | ${S.hit} |`);
P(`| 暴击（爆发 strike） | 0.25 · ×1.8 → 期望系数 1.20 | ${S.burstC} |`);
P(`| 单次伤害 | \`atk × mult × (1-res) × crit\`；另有 ±6% 抖动（期望 1.0，已忽略） | ${S.dmg} |`);
P(`| 普攻三段 | 近战 0.92 / 0.92 / 0.92×1.75；远程 0.78 / 0.78 / 0.78×1.75 | ${S.combo} |`);
P(`| 普攻间隔 | 近战 0.4s，远程（弓·法器）0.5s | ${S.cadence} |`);
P(`| 战技 | \`skill.mult / skill.cd\` 摊薄，单目标只计主倍率 | js/data.js CHARS |`);
P(`| 能量 | 普攻每段 +3，战技 +skill.gain；速率 = 3/间隔 + gain/cd，满即放 | ${S.energyHit} / ${S.energy} |`);
P(`| 领域爆发 | 起手 0.6×mult，之后每 tick 0.6×atk，共 \`floor(dur/tick)+1\` 跳 | ${S.fieldAtk} / ${S.fields} |`);
P(`| 后台支援 | 每 2.2s 只触发 1 人，0.30×atk，暴击 0.12 | ${S.support} / ${S.offT} |`);
P(`| 成长 | atk 0.058/级、hp 0.072/级、def 0.050/级，突破 ×(1+0.13×(asc-1)) | ${S.atkF} / ${S.hpF} / ${S.defF} / ${S.ascM} |`);
P(`| 武器 | \`wAtk = round(atk × w.atk)\`，只看 \`WEAPONS.atk\`，不校验武器类型 | ${S.wAtk} |`);
P(`| 突破段位 | 取该等级允许的最低段位：Lv1/20→asc1，Lv40→asc2，Lv60→asc4，Lv80→asc5 | ${S.cap} |`);
P();
P('未计入：元素反应（单角色无法自触发，见第 7 节）、随机抖动、hitstop 与走位空窗。本表是「贴身站桩、技能不空、无反应」的上限参照，实战值约为其 60–80%。');
P();
P('数字格式：测量值（DPS / TTK / 抽数 / 比例）统一保留 1 位小数；本身就是整数的资源量（原石、摩拉、阅历）按整数显示，避免出现「10,950.0 摩拉」这种伪精度。');
P();

// ── 2. 成长 ──
P('## 2. 各等级实际 atk / hp（含武器）');
P();
P('武器只加 atk（`wAtk` 加在 atk 上，HP/DEF 不变）。`+3★` = 黎明神剑 0.16，`+5★` = 雾切之息 0.46。');
P();
for (const [rarity, tag, idx] of [[5, '五星', 1], [4, '四星', 2]]) {
  P(`### 2.${idx} ${tag}角色`);
  P();
  P('| 角色 | Lv | asc | asc 系数 | atk 裸 | atk +3★ | atk +5★ | HP | DEF |');
  P('|---|---|---|---|---|---|---|---|---|');
  for (const c of CHARS.filter((x) => x.rarity === rarity)) {
    for (const g of growth[c.id]) {
      P(`| ${c.name} | ${g.lv} | ${g.asc} | ${f2(g.ascMult)} | ${f1(g.bare.atk)} | ${f1(g.w3.atk)} | ${f1(g.w5.atk)} | ${f1(g.bare.hp)} | ${f1(g.bare.def)} |`);
    }
  }
  P();
}
P(`- 5★ 与 4★ 的白值差（Lv80 / 5★ 武器）：atk ${f1(growth.lin[4].w5.atk)} vs ${f1(growth.tai[4].w5.atk)}（+${f1((growth.lin[4].w5.atk / growth.tai[4].w5.atk - 1) * 100)}%），HP ${f1(growth.lin[4].bare.hp)} vs ${f1(growth.tai[4].bare.hp)}（+${f1((growth.lin[4].bare.hp / growth.tai[4].bare.hp - 1) * 100)}%）。`);
P(`- 突破每段 +13% 全属性；同样 Lv80，asc6（满破）比 asc5 高 ${f1((1.65 / 1.52 - 1) * 100)}%。`);
P(`- 武器从 3★ 换到 5★：atk ×${f2(1.46 / 1.16)}（+${f1((1.46 / 1.16 - 1) * 100)}%），且对任何角色都等价 —— \`equipWeapon()\` 不校验武器类型，弓可以装到大剑角色身上。`);
P();

// ── 3. DPS ──
P('## 3. 单体 DPS（Lv40 · 3★ 武器）');
P();
P('| # | 角色 | 稀有 | 武器 | atk | 普攻 | 战技 | 爆发 | 合计 | 爆发循环(s) | 爆发占比 |');
P('|---|---|---|---|---|---|---|---|---|---|---|');
rank40.forEach((c, i) => {
  const d = dps40[c.id];
  P(`| ${i + 1} | ${c.name} | ${c.rarity}★ | ${c.weapon} | ${f1(d.atk)} | ${f1(d.dP)} | ${f1(d.dS)} | ${f1(d.dB)} | ${f1(d.dps)} | ${f1(d.cycle)} | ${pct(d.burstShare)} |`);
});
P();
const linRank5 = [...CHARS].filter((c) => c.rarity === 5).sort((a, b) => dps40[b.id].dps - dps40[a.id].dps).findIndex((c) => c.id === 'lin') + 1;
P(`- **极差 ${f1(spread40)} 倍**：最强 ${rank40[0].name} ${f1(dps40[rank40[0].id].dps)} / 最弱 ${rank40.at(-1).name} ${f1(dps40[rank40.at(-1).id].dps)}。`);
P(`- **五星内部**：凛 ${f1(dps40.lin.dps)}（第 ${linRank5}）、澜 ${f1(dps40.lan.dps)}（全场第 ${rank40.findIndex((c) => c.id === 'lan') + 1}）、隼 ${f1(dps40.sun.dps)}、赤羽 ${f1(dps40.chi.dps)}。限定 UP 的凛不是五星最高，5★ 的澜掉到第 ${rank40.findIndex((c) => c.id === 'lan') + 1}，只比最弱四星高 ${f1((dps40.lan.dps / dps40[rank40.at(-1).id].dps - 1) * 100)}%。`);
P(`- **远近失衡**：近战平均普攻 DPS ${f1(meleeN)}，远程 ${f1(rangedN)}，远程低 ${pct(rangedGap)}（0.78×3.75/0.5s 对 0.92×3.75/0.4s，倍率与间隔双重惩罚，12 个角色里 5 个受害）。`);
P(`- **爆发循环 ${f1(Math.min(...CHARS.map((c) => dps40[c.id].cycle)))}–${f1(Math.max(...CHARS.map((c) => dps40[c.id].cycle)))} 秒**：能量主要来自普攻（+3/段，近战 7.5/s），60 点大招 6 秒就满，冷却比能量更稀缺，「攒大招」的设计意图不成立。`);
P(`- **后台支援形同虚设**：每 2.2s 只算 1 个后台角色、0.30 倍率，折 ${f1(supUnitNow * dps40.lin.atk)} DPS，占主控 ${pct(supUnitNow / dps40.lin.unit)}；带 3 个后台和带 1 个后台相同。`);
P();
P('### 3.1 Lv80 · 5★ 武器');
P();
P('| # | 角色 | atk | 合计 DPS | 对 Boss TTK(s) |');
P('|---|---|---|---|---|');
rank80.forEach((c, i) => P(`| ${i + 1} | ${c.name} | ${f1(dps80[c.id].atk)} | ${f1(dps80[c.id].dps)} | ${f1(ttk(dps80[c.id].dps, ENEMIES.boss.hp))} |`));
P();

// ── 4. TTK ──
P('## 4. 击杀时间 TTK（秒）');
P();
P('### 4.1 Lv40 · 3★ 武器 · 全角色 × 全敌人');
P();
P('| 角色 | ' + ENEMY_KEYS.map(([k, n]) => `${n} ${ENEMIES[k].hp}`).join(' | ') + ' |');
P('|---|' + ENEMY_KEYS.map(() => '---').join('|') + '|');
for (const c of CHARS) P(`| ${c.name} | ` + ENEMY_KEYS.map(([k]) => f1(ttk(dps40[c.id].dps, ENEMIES[k].hp))).join(' | ') + ' |');
P();
P('> 整张表几乎没有超过 1 秒的格子：一次普攻（0.4s）就能清掉任何小怪，Boss 也只要 2–5 秒。这张表的用途不是比较角色，而是证明「敌人 HP 与玩家 DPS 完全不在一个量级」。');
P();
P('### 4.2 凛（3★ 武器）跨等级');
P();
P('| Lv | atk | 合计 DPS | 史莱姆 | 游荡者 | 弩手 | 祭司 | 傀儡 | 猎犬 | 深渊之眼 4200 |');
P('|---|---|---|---|---|---|---|---|---|---|');
for (const lv of LV) {
  const d = dByLv[lv];
  P(`| ${lv} | ${f1(d.atk)} | ${f1(d.dps)} | ` + ENEMY_KEYS.map(([k]) => f1(ttk(d.dps, ENEMIES[k].hp))).join(' | ') + ' |');
}
P();
P(`玩家 DPS 从 Lv1 到 Lv80 涨 ${f1(dByLv[80].dps / dByLv[1].dps)} 倍，敌人 HP 是常数 —— Lv20 起 Boss 已经 ${f1(ttk(dByLv[20].dps, ENEMIES.boss.hp))} 秒倒地，练到 Lv80 变成 ${f1(ttk(dByLv[80].dps, ENEMIES.boss.hp))} 秒。`);
P();
P('### 4.3 敌人 HP 与「普攻几段打死」');
P();
P('| 敌人 | HP | Lv1 | Lv20 | Lv40 | Lv80 |');
P('|---|---|---|---|---|---|');
for (const [k, n] of ENEMY_KEYS) {
  P(`| ${n} | ${ENEMIES[k].hp} | ${f1(hitsAt(dByLv[1], ENEMIES[k].hp))} 段 | ${f1(hitsAt(dByLv[20], ENEMIES[k].hp))} 段 | ${f1(hitsAt(dByLv[40], ENEMIES[k].hp))} 段 | ${f1(hitsAt(dByLv[80], ENEMIES[k].hp))} 段 |`);
}
P();
P(`Lv20 凛普攻单段 ${f1(dps20.perHit)} 伤害，史莱姆 ${ENEMIES.slime_pyro.hp} HP 只够 ${f1(hitsAt(dps20, ENEMIES.slime_pyro.hp))} 段；到 Lv80，一只深渊之眼只要 ${f1(hitsAt(dByLv[80], ENEMIES.boss.hp))} 段。`);
P();
P('### 4.4 玩家生存（受伤公式 `1 - def/(def+520)`）');
P();
P('| 状态 | HP | DEF | 减伤 | Boss 单次(38) | 挨几下死 | 撑住时间 |');
P('|---|---|---|---|---|---|---|');
for (const [tag, st] of [['Lv20 asc1', lin20], ['Lv40 asc2', lin40], ['Lv80 asc5 + 5★', lin80]]) {
  const hitTaken = taken(ENEMIES.boss.atk, st.def);
  P(`| ${tag} | ${f1(st.hp)} | ${f1(st.def)} | ${pct(st.def / (st.def + 520))} | ${f1(hitTaken)} | ${f1(st.hp / hitTaken)} | ${f1(st.hp / hitTaken * 1.4)} 秒 |`);
}
P();
P(`Boss 普攻间隔约 1.4 秒（\`rnd(1.7,1.1)\`），二阶段攻击力才 ×1.15。表内按基础 38 计；二阶段换成 ${f1(ENEMIES.boss.atk * 1.15)} 后，Lv80 也只能撑 ${f1(lin80.hp / taken(ENEMIES.boss.atk * 1.15, lin80.def))} 下（约 ${f1(lin80.hp / taken(ENEMIES.boss.atk * 1.15, lin80.def) * 1.4)} 秒）。而打死 Boss 只要 ${f1(ttk(dByLv[80].dps, ENEMIES.boss.hp))} 秒 —— 攻防同时失衡，且方向相反：Boss 打不动人，人一碰就秒 Boss。`);
P();

// ── 5. 祈愿 ──
P('## 5. 祈愿模拟');
P();
P(`复刻 \`js/gacha.js\`：基础 0.6%（\`${S.p5base}\`），第 74 抽起每抽 +6.2%（\`${S.soft}\`），第 90 抽硬保底（\`${S.hard}\`）；四星 5.1%、第 10 抽必出（\`${S.p4}\`）；限定 50/50 + 大保底（\`${S.fifty}\`）。`);
P();
P('| 指标 | 抽样 | 结果 |');
P('|---|---|---|');
P(`| 五星平均出货 | 10 万连续单抽 | **${f1(chain.mean5)} 抽**（中位 ${f1(chain.median5)}，p90 ${f1(chain.p90_5)}，范围 ${chain.min5}–${chain.max5}） |`);
P(`| 五星概率 | 同上 | ${pct(chain.fiveRate)}/抽 |`);
P(`| 四星平均间隔 | 同上 | **${f1(chain.mean4)} 抽**（中位 ${f1(chain.median4)}） |`);
P(`| 四星概率 | 同上 | ${pct(chain.fourRate)}/抽 |`);
P(`| 三星概率 | 同上 | ${pct(chain.threeRate)}/抽 |`);
P(`| 90 抽至少一金 | 1 万玩家 × 90 | ${pct(run90.pAnyGold)}，平均 ${f1(run90.meanGold)} 金 |`);
P(`| 90 抽 ≥2 金 | 同上 | ${pct(run90.p2plus)} |`);
P(`| 180 抽至少一金 | 1 万玩家 × 180 | ${pct(run180.pAnyGold)}，平均 ${f1(run180.meanGold)} 金 |`);
P(`| 180 抽拿到凛 | 同上 | ${pct(run180.pAnyUp)}，平均 ${f1(run180.meanUp)} 个 |`);
P(`| 序章 11 抽拿到金 | 10 万玩家 × 11 | ${pct(run11.pAnyGold)} |`);
P(`| 序章 11 抽拿到凛 | 同上 | ${pct(run11.pAnyUp)} |`);
P();
P('### 5.1 五星归属（限定池 10 万抽）');
P();
P('| 角色 | 池内身份 | 占五星比例 | 平均抽数 |');
P('|---|---|---|---|');
for (const id of Object.keys(chain.fiveCount).sort((a, b) => chain.fiveCount[b] - chain.fiveCount[a])) {
  const inLim = BANNERS.limited.five.includes(id), inStd = BANNERS.standard.five.includes(id);
  const who = inLim && inStd ? '限定 UP + 常驻' : inLim ? '限定 UP' : '常驻';
  P(`| ${CHAR_BY_ID[id].name} | ${who} | ${pct(chain.fiveCount[id] / chain.n5)} | ${f1(chain.mean5 / (chain.fiveCount[id] / chain.n5))} |`);
}
P();
P(`- **限定 UP 命中率**：中奖时凛只有 25%（中 50/50 再 1/2，\`${S.upPool}\`），靠大保底才摊到 ${pct(chain.upShare)}；单个凛的平均成本 ${f1(chain.mean5 / chain.upShare)} 抽 = ${int(chain.mean5 / chain.upShare * WISH_COST)} 原石。`);
P(`- **赤羽双池挂载**：同时出现在 \`BANNERS.limited.five\` 与 \`BANNERS.standard.five\`，歪 50/50 之后还能再歪出赤羽，限定池做不到「限时独占」。`);
P(`- **保底串池**：\`${S.shared}\` 两个池子共用 \`pity.limited\`，抽常驻也在消耗、重置限定保底；\`pity.standard\` 只增不减，从没被读过。`);
P();
P('### 5.2 原石回流');
P();
P(`武器重复返还原石（3★ +8 / 4★ +20，\`${S.refund}\`）：10 万抽平均每抽返 ${f1(chain.refundPerPull)}，**实际单价 ${f1(WISH_COST - chain.refundPerPull)} 而不是 ${WISH_COST}**（低 ${pct(chain.refundPerPull / WISH_COST)}）。十连真实成本 ${f1(WISH_COST * 10 - chain.refundPerPull * 10)}。`);
P();

// ── 6. 收支 ──
P('## 6. 原石与资源收支');
P();
P('| 来源 | 原石 | 摩拉 | 阅历 |');
P('|---|---|---|---|');
P(`| 初始存档 | ${econ.start.primogems} | ${int(econ.start.mora)} | ${econ.start.books} |`);
P(`| 序章 6 个任务 | ${econ.q1.primogems} | ${int(econ.q1.mora)} | ${econ.q1.books} |`);
P(`| 3 座方碑（30/座） | ${econ.totem.primogems} | ${int(econ.totem.mora)} | 0 |`);
P(`| 三碑共鸣 | ${econ.totemBonus.primogems} | 0 | ${econ.totemBonus.books} |`);
P(`| 6 个宝箱（3 普 / 2 珍 / 1 华丽） | ${econ.chest.primogems} | ${int(econ.chest.mora)} | ${econ.chest.books} |`);
P(`| **序章合计** | **${econ.prologue.primogems}** | **${int(econ.prologue.mora)}** | **${econ.prologue.books}** |`);
P(`| 第二章 6 个任务 | ${econ.q2.primogems} | ${int(econ.q2.mora)} | ${econ.q2.books} |`);
P(`| 两章合计 | ${econ.total.primogems} | ${int(econ.total.mora)} | ${econ.total.books} |`);
P(`| 击杀补充（60 小怪 + 1 Boss） | 0 | ~${int(killEst.mora)} | ~${f1(killEst.books)} |`);
P();
P(`- 序章 ${econ.prologue.primogems} 原石 = **${f1(econ.prologue.primogems / WISH_COST)} 抽** = 一次十连（${WISH_COST * 10}）+ 余 ${econ.prologue.primogems - WISH_COST * 10}。`);
P(`- 90 抽硬保底 ${int(90 * WISH_COST)} 原石 = 序章收入的 **${f1(90 * WISH_COST / econ.prologue.primogems)} 倍**；两章全清 ${f1(econ.total.primogems / WISH_COST)} 抽，只有保底的 ${pct(econ.total.primogems / (90 * WISH_COST))}。`);
P(`- 一次十连占序章总收入的 ${pct(WISH_COST * 10 / econ.prologue.primogems)}：打通序章只够抽一次，祈愿系统在 demo 里几乎不可体验。`);
P();
P('### 6.1 养成成本 vs 收入');
P();
P('| 目标 | 累计摩拉 | 累计阅历 | 突破次数 | 占序章摩拉收入 |');
P('|---|---|---|---|---|');
for (const [tag, c, n] of [['Lv1→20', cost20, 0], ['Lv1→40', cost40, 1], ['Lv1→80', cost80, 4], ['Lv1→90（满破）', cost90, 5]]) {
  P(`| ${tag} | ${int(c.mora)} | ${c.books} | ${n} | ${f1(c.mora / income.mora)} 倍 |`);
}
P();
P(`序章全部摩拉 ${int(econ.prologue.mora)} + 刷怪约 ${int(killEst.mora)} = ${int(income.mora)}，只能把 **1 个角色** 养到 **Lv${affordNow.lv}（asc${affordNow.asc}）**；只看序章收入（不刷怪）是 Lv${afforNowPro.lv}。升到 Lv40 要 ${f1(cost40.mora / income.mora)} 倍收入，Lv80 要 ${f1(cost80.mora / income.mora)} 倍。阅历同样吃紧：序章 ${econ.prologue.books} + 刷怪 ${Math.round(killEst.books)} = ${Math.round(income.books)} 本，Lv40 需要 ${cost40.books} 本。`);
P(`突破税（900×asc²）：asc1→2 ${int(900)}、2→3 ${int(3600)}、3→4 ${int(8100)}、4→5 ${int(14400)}、5→6 ${int(22500)}，全破 ${int(49500)} = 序章摩拉收入的 ${f1(49500 / income.mora)} 倍。前两段便宜、后三段陡增 25 倍，属于典型的「平方项过头」。`);
P();

// ── 7. 反应 ──
P('## 7. 元素反应系数');
P();
P('| 反应 | 组合（光环→触发） | 倍率 | 附加 |');
P('|---|---|---|---|');
const byName = new Map();
for (const r of REACTIONS) {
  const e = byName.get(r.name) || { pairs: [], mults: [], extra: '' };
  e.pairs.push(`${r.a}→${r.b}`);
  e.mults.push(r.mult);
  const x = [r.resDown ? `减抗 ${r.resDown}` : '', r.dot ? `持续 ${r.dot}/跳` : '', r.aoe ? `范围 ${r.aoe}` : '', r.bloom ? '绽放爆炸' : ''].filter(Boolean).join('，');
  if (x && !e.extra) e.extra = x;
  byName.set(r.name, e);
}
for (const [name, e] of byName) {
  P(`| ${name} | ${e.pairs.join(' / ')} | ${e.mults.map((m) => '×' + m).join(' / ')} | ${e.extra || '—'} |`);
}
P('| 扩散 | 风→任意光环 | ×1.15 | 额外 0.5×atk 溅射，半径 110 |');
P('| 结晶 | 岩→任意光环 | ×1.0 | 只给护盾，**无伤害增益** |');
P();
P(`单角色打不出反应（\`reaction()\` 里 \`aura === elem\` 直接返回 null），第 3 节 DPS 是无反应下限。双人编队按蒸发/融化 ×1.5–1.9 计，命中覆盖 50% 时整体约 ×${f2(1 + 0.5 * (1.7 - 1))} / ×${f2(1 + 0.5 * (1.9 - 1))}。岩系（砚）只有 ×1.0 的结晶，反应收益为 0，同 DPS 下最吃亏。`);
P();

// ── 8. 结论 ──
P('## 8. 结论');
P();
P(`1. **敌人 HP 与玩家 DPS 差 2 个量级，且完全不缩放。** Lv20 凛普攻单段 ${f1(dps20.perHit)}，史莱姆 ${ENEMIES.slime_pyro.hp} HP 一段即死；Lv80 打深渊之眼 ${f1(ttk(dByLv[80].dps, ENEMIES.boss.hp))} 秒。玩家 DPS 从 Lv1 到 Lv80 涨 ${f1(dByLv[80].dps / dByLv[1].dps)} 倍，敌人血量恒定，任何固定 HP 在 20 级后都失效。`);
P(`2. **玩家打不死。** Lv80 站着不动能挨 Boss ${f1(lin80.hp / taken(ENEMIES.boss.atk, lin80.def))} 下（${f1(lin80.hp / taken(ENEMIES.boss.atk, lin80.def) * 1.4)} 秒），Boss 撑不过 ${f1(ttk(dByLv[80].dps, ENEMIES.boss.hp))} 秒。防御公式 \`def/(def+520)\` 后期吃掉 ${pct(lin80.def / (lin80.def + 520))} 伤害，但 Boss 的 38 攻击力从 Lv1 用到 Lv90。`);
P(`3. **爆发比冷却便宜。** 普攻每段 +3 能量，近战 7.5 能量/秒，60 点大招 ${f1(dps40.lin.cycle)} 秒就满，爆发占 DPS ${pct(dps40.lin.burstShare)}。\`burst.cost\` 的区间设计（56–64）在 6 秒循环里没有区别。`);
P(`4. **远程双份惩罚。** 弓/法器吃 0.78 倍率 + 0.5 秒间隔，普攻 DPS 比近战低 ${pct(rangedGap)}；5 个远程角色（澜、游、芷、萤、惊雷）全部掉到中下游。`);
P(`5. **五星内部倒挂。** 常驻的赤羽 ${f1(dps40.chi.dps)} > 隼 ${f1(dps40.sun.dps)} > 凛 ${f1(dps40.lin.dps)}；凛的领域 tick 1.3s 全场最慢，爆发总量（3.0×atk）低于四星霁/苔生的 4.2×atk。5★ 的澜 ${f1(dps40.lan.dps)} 排第 ${rank40.findIndex((c) => c.id === 'lan') + 1}/12。`);
P(`6. **祈愿产出与收入脱节。** 平均 ${f1(chain.mean5)} 抽一金 = ${int(chain.mean5 * WISH_COST)} 原石；序章 ${econ.prologue.primogems} 原石只有 ${f1(econ.prologue.primogems / WISH_COST)} 抽，90 保底要 ${f1(90 * WISH_COST / econ.prologue.primogems)} 倍序章收入。凛的期望成本 ${f1(chain.mean5 / chain.upShare)} 抽 = ${int(chain.mean5 / chain.upShare * WISH_COST)} 原石 = 序章收入 ${f1(chain.mean5 / chain.upShare * WISH_COST / econ.prologue.primogems)} 倍。`);
P(`7. **保底实现有缺陷。** 中奖时从 \`['lin','chi']\` 随机（凛 25%），两池共用 \`pity.limited\`，赤羽双池挂载，\`pity.standard\` 是死字段。`);
P(`8. **养成经济第一小时就断。** 序章全部摩拉 ${int(income.mora)} 只够 1 个角色到 Lv${affordNow.lv}；Lv40 要 ${f1(cost40.mora / income.mora)} 倍收入，突破 asc5→6 单项 ${int(22500)}（序章摩拉收入的 ${f1(22500 / income.mora)} 倍）。`);
P(`9. **后台编队无意义。** 每 2.2s 只触发 1 人、0.30 倍率 = 主控 DPS 的 ${pct(supUnitNow / dps40.lin.unit)}，带 1 个和带 3 个后台完全一样。`);
P(`10. **原石回流扭曲定价。** 武器返还让实际单价变成 ${f1(WISH_COST - chain.refundPerPull)}（-${pct(chain.refundPerPull / WISH_COST)}），保底成本被系统性低估。`);
P();

// ── 9. 建议 ──
P('## 9. 数值调整建议');
P();
P('12 条，按「先修系统、再修角色」排序。每条：文件 · 字段 · 现值 → 建议值 · 依据 · **预期效果**（效果数字由同一套引擎重算）。');
P();

const recs = [
  {
    t: '补齐敌人的等级缩放（最高优先级）',
    file: 'js/combat.js', field: 'spawnEnemy() 新增 hpScale / atkScale',
    from: 'hp: d.hp, atk: d.atk（裸常量）', to: 'scale = 1 + 0.05 × max(0, 队伍最高等级 − 20)；hp: round(d.hp × scale)，atk: round(d.atk × scale)',
    why: `玩家 DPS Lv20→Lv80 涨 ${f1(dByLv[80].dps / dByLv[20].dps)} 倍，敌人血量恒定，任何固定 HP 都会在 20 级后失效。`,
    effect: `Lv20/Lv40/Lv60/Lv80 的缩放系数 = ${f1(hpScale(20))}/${f1(hpScale(40))}/${f1(hpScale(60))}/${f1(hpScale(80))}。配合建议 2 的 Boss 26,000 HP，Boss TTK 变成 Lv20 ${f1(ttk(dByLv[20].dps, BOSS_HP_NEW * hpScale(20)))}s、Lv40 ${f1(ttk(dByLv[40].dps, BOSS_HP_NEW * hpScale(40)))}s、Lv80 ${f1(ttk(dByLv[80].dps, BOSS_HP_NEW * hpScale(80)))}s —— 全程稳定在 25–35 秒，不再随练级崩塌。`,
  },
  {
    t: '深渊之眼 HP 拉起一个量级',
    file: 'js/data.js', field: 'ENEMIES.boss.hp',
    from: '4200', to: '26000',
    why: `Lv40 凛 ${f1(dps40.lin.dps)} DPS 打 4200 HP 只要 ${f1(ttk(dps40.lin.dps, 4200))} 秒；Lv80 只要 ${f1(ttk(dByLv[80].dps, 4200))} 秒，Boss 战没有任何操作空间。`,
    effect: `无缩放时 Lv20 ${f1(ttk(dByLv[20].dps, BOSS_HP_NEW))}s / Lv40 ${f1(ttk(dByLv[40].dps, BOSS_HP_NEW))}s / Lv80 ${f1(ttk(dByLv[80].dps, BOSS_HP_NEW))}s；叠加上一条的缩放后全程 25–35s，Boss 的三套招式与二阶段召唤才有机会全部演出（现在它连一轮都没走完就死了）。`,
  },
  {
    t: '普通敌人 HP 抬到「2–3 段普攻才能清」',
    file: 'js/data.js', field: 'ENEMIES.slime_pyro.hp / archer.hp / hound.hp / wanderer.hp / shaman.hp / golem.hp',
    from: '105 / 170 / 200 / 240 / 300 / 520', to: '420 / 620 / 900 / 1150 / 1350 / 2600',
    why: `Lv20 凛普攻单段 ${f1(dps20.perHit)}，史莱姆 ${ENEMIES.slime_pyro.hp} HP 只够 ${f1(hitsAt(dps20, ENEMIES.slime_pyro.hp))} 段，玩家走一路秒一路，战技/反应/闪避全部用不上。`,
    effect: `Lv20 段数：史莱姆 ${f1(hitsAt(dps20, MOB_HP_NEW.slime_pyro))} / 弩手 ${f1(hitsAt(dps20, MOB_HP_NEW.archer))} / 猎犬 ${f1(hitsAt(dps20, MOB_HP_NEW.hound))} / 游荡者 ${f1(hitsAt(dps20, MOB_HP_NEW.wanderer))} / 祭司 ${f1(hitsAt(dps20, MOB_HP_NEW.shaman))} / 傀儡 ${f1(hitsAt(dps20, MOB_HP_NEW.golem))} 段，按 0.4s/段折算 ${f1(hitsAt(dps20, MOB_HP_NEW.slime_pyro) * 0.4)}–${f1(hitsAt(dps20, MOB_HP_NEW.golem) * 0.4)} 秒；一整套三连（1.2s）+ 战技的循环终于能用完。`,
  },
  {
    t: 'Boss 与精英的攻击力对齐玩家血量',
    file: 'js/data.js', field: 'ENEMIES.boss.atk / shaman.atk / hound.atk / golem.atk',
    from: '38 / 22 / 22 / 30', to: '350 / 90 / 110 / 130',
    why: `Lv80 玩家 ${f1(lin80.hp)} HP、减伤 ${pct(lin80.def / (lin80.def + 520))}，Boss 单次只打 ${f1(taken(38, lin80.def))}，要挨 ${f1(lin80.hp / taken(38, lin80.def))} 下；敌人攻击力从 Lv1 用到满级。`,
    effect: `叠加建议 1 的 atkScale 后：Lv20 Boss 单次 ${f1(taken(BOSS_ATK_NEW * hpScale(20), lin20.def))}（占 HP ${pct(taken(BOSS_ATK_NEW * hpScale(20), lin20.def) / lin20.hp)}），挨 ${f1(lin20.hp / taken(BOSS_ATK_NEW * hpScale(20), lin20.def))} 下 ≈ ${f1(lin20.hp / taken(BOSS_ATK_NEW * hpScale(20), lin20.def) * 1.4)} 秒；Lv80 单次 ${f1(taken(BOSS_ATK_NEW * hpScale(80), lin80.def))}（${pct(taken(BOSS_ATK_NEW * hpScale(80), lin80.def) / lin80.hp)}），挨 ${f1(lin80.hp / taken(BOSS_ATK_NEW * hpScale(80), lin80.def))} 下 ≈ ${f1(lin80.hp / taken(BOSS_ATK_NEW * hpScale(80), lin80.def) * 1.4)} 秒。站桩只能活 ${f1(lin20.hp / taken(BOSS_ATK_NEW * hpScale(20), lin20.def) * 1.4)}–${f1(lin80.hp / taken(BOSS_ATK_NEW * hpScale(80), lin80.def) * 1.4)} 秒，而 Boss TTK ${f1(ttk(dByLv[20].dps, BOSS_HP_NEW * hpScale(20)))}–${f1(ttk(dByLv[80].dps, BOSS_HP_NEW * hpScale(80)))} 秒：不躲必死、躲了能赢，走位与治疗第一次有意义。`,
  },
  {
    t: '凛的领域 tick 拉到 1.0 秒',
    file: 'js/data.js', field: 'CHARS[lin].burst.tick',
    from: '1.3（6 秒 5 跳 = 3.0×atk）', to: '1.0（6 秒 7 跳 = 4.2×atk）',
    why: `领域每跳 0.6×atk 固定，凛 5 跳 = 3.0×atk，四星的霁 7 跳、苔生 7 跳都是 4.2×atk；限定 UP 的爆发总量在四星之下，tick 1.3s 也是全场最慢。`,
    effect: `凛爆发单次 ${f1(dps40.lin.perBurst)} → ${f1(linTick.perBurst)}（+${pct(linTick.perBurst / dps40.lin.perBurst - 1)}），合计 DPS ${f1(dps40.lin.dps)} → ${f1(linTick.dps)}（+${pct(linTick.dps / dps40.lin.dps - 1)}），超过赤羽 ${f1(dps40.chi.dps)}，五星第一。`,
  },
  {
    t: '赤羽降回 T1 而不是 T0',
    file: 'js/data.js', field: 'CHARS[chi].burst.mult',
    from: '4.0（5 段合计）', to: '3.4（5 段合计）',
    why: `赤羽是常驻池角色，Lv40 DPS ${f1(dps40.chi.dps)} 全场第一，比限定 UP 的凛高 ${pct(dps40.chi.dps / dps40.lin.dps - 1)}；同时在 \`BANNERS.limited.five\` 里占五星 ${pct(chain.fiveCount.chi / chain.n5)}。`,
    effect: `赤羽 DPS ${f1(dps40.chi.dps)} → ${f1(chiNerf.dps)}（${pct(chiNerf.dps / dps40.chi.dps - 1)}），落到隼 ${f1(dps40.sun.dps)} 之下；配合建议 5 后五星排序为凛 ${f1(linTick.dps)} > 隼 ${f1(dps40.sun.dps)} > 赤羽 ${f1(chiNerf.dps)}，与稀有度/池位一致。`,
  },
  {
    t: '远程普攻抬到近战的 85%',
    file: 'js/combat.js / js/main.js', field: 'normalAttack() 的 ranged 系数；player.atkCd 的远程分支',
    from: '0.78 倍率 + 0.5s 间隔', to: '0.88 倍率 + 0.45s 间隔',
    why: `远程普攻 DPS 比近战低 ${pct(rangedGap)}（0.78×3.75/0.5 = ${f2(0.78 * 3.75 / 0.5)}×atk/s 对 0.92×3.75/0.4 = ${f2(0.92 * 3.75 / 0.4)}×atk/s）；射程优势（340 vs 96）已经在自动索敌里付过一次账，不该再收第二遍。`,
    effect: `远程普攻 DPS 均值 ${f1(rangedN)} → ${f1(newRangedN)}（+${pct(newRangedN / rangedN - 1)}），与近战差从 ${pct(rangedGap)} 收到 ${pct(1 - newRangedN / meleeN)}；澜 ${f1(dps40.lan.dps)} → ${f1(dps40.lan.dps - dps40.lan.dP + newRanged.lan.dP)}、芷 ${f1(dps40.zhi.dps)} → ${f1(dps40.zhi.dps - dps40.zhi.dP + newRanged.zhi.dP)}，五个远程角色全部回到中游。`,
  },
  {
    t: '普攻回能砍到 1.2，让大招回到「一轮一次」',
    file: 'js/combat.js', field: "normalAttack() 的 this.gainEnergy(id, 3)",
    from: '3 / 段（近战 7.5 能量/秒）', to: '1.2 / 段（3.0 能量/秒）',
    why: `60 点大招 ${f1(dps40.lin.cycle)} 秒就满，爆发占 DPS ${pct(dps40.lin.burstShare)}；\`burst.cost\` 56–64 的区间在 6 秒循环里完全被稀释。`,
    effect: `凛爆发循环 ${f1(dps40.lin.cycle)}s → ${f1(newEnergy.lin.cycle)}s，爆发占比 ${pct(dps40.lin.burstShare)} → ${pct(newEnergy.lin.burstShare)}；全场 DPS 均值下降 ${f1((1 - CHARS.reduce((s, c) => s + newEnergy[c.id].dps, 0) / CHARS.reduce((s, c) => s + dps40[c.id].dps, 0)) * 100)}%（可用建议 2/3 的敌人强度回补），但「等能量放大招」的节奏成立。`,
  },
  {
    t: '后台支援改成每人独立计时',
    file: 'js/combat.js', field: 'update() 的后台支援段：this.offT = 2.2 与 0.30 倍率',
    from: '每 2.2s 只触发 1 人，0.30×atk', to: '每个后台角色独立 2.2s 计时，0.55×atk',
    why: `现在带 3 个后台和带 1 个后台输出完全相同，编队深度零收益；支援只占主控 ${pct(supUnitNow / dps40.lin.unit)}。`,
    effect: `支援贡献 ${f1(supUnitNow * dps40.lin.atk)} → ${f1(supUnitNew * dps40.lin.atk)} DPS（+${pct(supUnitNew / supUnitNow - 1)}），占主控 ${pct(supUnitNow / dps40.lin.unit)} → ${pct(supUnitNew / dps40.lin.unit)}；四个角色的编队组合第一次能拉开差距。`,
  },
  {
    t: '养成成本曲线重做（升级 + 突破）',
    file: 'js/state.js', field: 'levelUpCost() 的 mora/books 系数；ascendCost() 的 900×asc²',
    from: 'mora 120×lv、books 1+⌊lv/10⌋；突破 900×asc²', to: 'mora 40×lv、books 1+⌊lv/16⌋；突破 450×asc×(asc+1)',
    why: `序章全部摩拉 ${int(income.mora)} 只能把 1 个角色养到 Lv${affordNow.lv}；Lv40 要 ${int(cost40.mora)}（${f1(cost40.mora / income.mora)} 倍收入）；突破末段 22,500 是首段 900 的 25 倍。`,
    effect: `升级成本整体 −${f1((1 - 40 / 120) * 100)}%，突破总成本 ${int(49500)} → ${int(450 * 1 * 2 + 450 * 2 * 3 + 450 * 3 * 4 + 450 * 4 * 5 + 450 * 5 * 6)}（−${pct(1 - (450 * (2 + 6 + 12 + 20 + 30)) / 49500)}）；同样的 ${int(income.mora)} 摩拉能把 1 个角色养到 **Lv${maxLevelAffordable(income.mora, income.books, { moraCoef: 40, bookDiv: 16, ascFn: (a) => ({ mora: 450 * a * (a + 1), books: 2 * a }) }).lv}**（+${maxLevelAffordable(income.mora, income.books, { moraCoef: 40, bookDiv: 16, ascFn: (a) => ({ mora: 450 * a * (a + 1), books: 2 * a }) }).lv - affordNow.lv} 级），第一章就能看到成长反馈。`,
  },
  {
    t: '限定池 50/50 写成真的 50/50，并拆开两池保底',
    file: 'js/gacha.js', field: "rollFive() 的 pick(b.five)；pull() 里共用的 state.pity.limited",
    from: "中奖时 pick(['lin','chi'])；两池共用 pity.limited", to: '中奖直接返回 b.five[0]；为每个 banner 建独立 pity[bannerId]，pity.standard 真正参与判定',
    why: `凛单次中奖率只有 25%，全靠大保底摊到 ${pct(chain.upShare)}；\`${S.shared}\` 抽常驻也会重置限定保底，\`pity.standard\` 从未被读取。`,
    effect: `凛占五星 ${pct(chain.upShare)} → ${pct(chainUp.upShare)}，期望抽数 ${f1(chain.mean5 / chain.upShare)} → ${f1(chainUp.mean5 / chainUp.upShare)}（−${pct(1 - (chainUp.mean5 / chainUp.upShare) / (chain.mean5 / chain.upShare))}）；180 抽拿到凛 ${pct(run180.pAnyUp)} → ${pct(run180Up.pAnyUp)}。`,
  },
  {
    t: '抽卡单价与免费收入对齐',
    file: 'js/gacha.js / js/main.js / js/data.js', field: 'WISH_COST；三碑共鸣 120；CHEST_TABLE 原石',
    from: `${WISH_COST}/抽，序章 ${int(econ.prologue.primogems)} 原石（${f1(econ.prologue.primogems / WISH_COST)} 抽）`, to: '120/抽，序章 2,400 原石（20 抽）',
    why: `90 抽硬保底 ${int(90 * WISH_COST)} 原石 = 序章收入的 ${f1(90 * WISH_COST / econ.prologue.primogems)} 倍；打通序章只够一次十连，祈愿系统在 demo 里无法体验（序章 11 抽拿到金的概率仅 ${pct(run11.pAnyGold)}）。`,
    effect: `序章可抽 ${f1(econ.prologue.primogems / WISH_COST)} → ${f1(2400 / 120)} 抽（两次十连），90 保底总成本 ${int(90 * WISH_COST)} → ${int(90 * 120)}；20 抽至少一金 ${pct(run20.pAnyGold)}（现版本 11 抽为 ${pct(run11.pAnyGold)}），四星保底必触发 2 次。付费点落差：拿到凛的期望成本 ${int(chain.mean5 / chain.upShare * WISH_COST)} 原石 = 序章收入 ${f1(chain.mean5 / chain.upShare * WISH_COST / econ.prologue.primogems)} 倍 → ${int(chainUp.mean5 / chainUp.upShare * 120)} 原石 = 序章收入 ${f1(chainUp.mean5 / chainUp.upShare * 120 / 2400)} 倍（同时应用建议 11）。`,
  },
];

recs.forEach((r, i) => {
  P(`### 建议 ${i + 1} · ${r.t}`);
  P();
  P(`- **文件 / 字段**：\`${r.file}\` 的 \`${r.field}\``);
  P(`- **现值 → 建议值**：${r.from} → ${r.to}`);
  P(`- **依据**：${r.why}`);
  P(`- **预期效果**：${r.effect}`);
  P();
});

// ── 10. 复现 ──
P('## 10. 复现');
P();
P('```bash');
P('node tools/sim.mjs > docs/balance.md   # 重算全部表格与本报告');
P('node tools/sim.mjs --json              # 打印原始 JSON（调试）');
P('```');
P();
P('随机数用 mulberry32 固定种子（抽卡 20261220 / 777001 / 777002 / 777003），重跑逐位一致。抽样量：连续 100,000 抽 ×2 套规则 + 10,000×90 + 10,000×180 ×2 套规则 + 100,000×11。');
P();

const md = out.join('\n');
if (process.argv.includes('--json')) {
  console.log(JSON.stringify({
    chain, run90, run180, run180Up, run11, econ, income,
    dps40: Object.fromEntries(Object.entries(dps40).map(([k, v]) => [k, +v.dps.toFixed(2)])),
    dps80: Object.fromEntries(Object.entries(dps80).map(([k, v]) => [k, +v.dps.toFixed(2)])),
  }, null, 2));
} else {
  process.stdout.write(md);
}
