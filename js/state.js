// ── 存档 / 进度 ───────────────────────────────────────────────────
import { CHARS, CHAR_BY_ID, WEAPONS, ASCEND_CAP } from './data.js';
import { CHAPTERS } from './chapters.js';
import { store, clamp, toast, fmt } from './util.js';

export function titleOf(){
  const ng = state.ng || 0;
  if(ng <= 0) return '初响';
  if(ng === 1) return '回声';
  if(ng === 2) return '不灭的回响';
  return `第 ${ng + 1} 周目的回响`;
}
export const SAVE_KEY = 'primal-echo.save.v4';
export const LEGACY_KEYS = ['primal-echo.save.v3'];

export function newCharState(id, owned=false){
  return { owned, level:1, asc:1, weapon:null, cons:0, hp:1, talent:{ skill:1, burst:1 }, affinity:0 };
}

export function newState(seed=20261220){
  const chars = {};
  for(const c of CHARS) chars[c.id] = newCharState(c.id, false);
  // 初始赠送：凛（五星主角）+ 霁（四星）
  chars.lin.owned = true;
  chars.ji.owned = true;
  chars.lin.weapon = 'w1';
  return {
    v:3, seed, chapter: 1,
    profile: { name:'回响者', gender:'f' },
    primogems: 800, mora: 1500, books: 8, stella: 0,
    chars,
    party: ['lin','ji',null,null],
    active: 0,
    pos: { x: 0, y: 0 },
    world: { opened: [], totems: [], cleared: [], bossDead: false, waypoints: [], seed },
    pity: { limited: 0, standard: 0, four: 0, guaranteed: false, total: 0 },
    quest: { index: 0, progress: {} },
    chains: { 1: { index: 0, progress: {} }, 2: { index: 0, progress: {} }, 3: { index: 0, progress: {} } },
    worlds: { 1: null, 2: null, 3: null },
    stats: { kills: 0, chests: 0, wishes: 0, deaths: 0, reactions: 0, playtime: 0 },
    counters: { 1:{ kill:0, totem:0, chest:0, boss:0, talk:{} },
                2:{ kill:0, totem:0, chest:0, boss:0, talk:{} },
                3:{ kill:0, totem:0, chest:0, boss:0, talk:{} } },
    daily: { date:'', tasks:[] },
    ach: {},
    reactionsSeen: {},
    side: {},
    trial: { best: 0, runs: 0 },
    settings: { quality: 'high', reduceMotion: false, fontSize: 'm', contrast: 'normal', stick: 'mid' },
    weapons: ['w1','w2'],
    materials: { crystal: 0, revive: 1, healFood: 2, guardFood: 1 },
    weaponRef: { w1:1, w2:1 },
    flags: { introSeen: false, created: false, bossHint: false, tut: {}, hints: {} },
  };
}

export let state = newState();

export function load(){
  let raw = store.get(SAVE_KEY, null);
  let migrated = false;
  if(!raw){
    for(const k of LEGACY_KEYS){
      const old = store.get(k, null);
      if(old && old.chars){ raw = old; migrated = true; break; }
    }
  }
  if(!raw || !raw.chars) return false;
  // 补齐可能缺失的字段
  const base = newState(raw.seed ?? 20261220);
  state = Object.assign(base, raw);
  state.chars = Object.assign(base.chars, raw.chars || {});
  state.pity = Object.assign(base.pity, raw.pity || {});
  state.world = Object.assign(base.world, raw.world || {});
  state.quest = Object.assign(base.quest, raw.quest || {});
  state.chains = Object.assign(base.chains, raw.chains || {});
  if(!state.chains[1] || typeof state.chains[1].index !== 'number') state.chains[1] = { index: state.quest.index||0, progress: state.quest.progress||{} };
  if(!state.chains[2]) state.chains[2] = { index:0, progress:{} };
  if(!state.chains[3]) state.chains[3] = { index:0, progress:{} };
  state.worlds = Object.assign(base.worlds, raw.worlds || {});
  state.chapter = [1,2,3,4,5,6,7,8,9,10].includes(raw.chapter) ? raw.chapter : 1;
  state.ng = Math.max(0, raw.ng || 0);
  state.profile = Object.assign({ name:'回响者', gender:'f' }, raw.profile || {});
  if(!state.worlds[state.chapter]) state.worlds[state.chapter] = { opened:[], totems:[], bossDead:false };
  state.stats = Object.assign(base.stats, raw.stats || {});
  state.daily = Object.assign({ date:'', tasks:[] }, raw.daily || {});
  state.ach = Object.assign({}, raw.ach || {});
  state.reactionsSeen = Object.assign({}, raw.reactionsSeen || {});
  state.side = Object.assign({}, raw.side || {});
  state.trial = Object.assign({ best: 0, runs: 0 }, raw.trial || {});
  state.settings = Object.assign({ quality: 'high', reduceMotion: false, fontSize: 'm', contrast: 'normal', stick: 'mid' }, raw.settings || {});
  state.weapons = Array.isArray(raw.weapons) ? raw.weapons.slice() : ['w1','w2'];
  state.weaponRef = Object.assign({}, raw.weaponRef || {});
  state.materials = Object.assign({ crystal: 0, revive: 1, healFood: 2, guardFood: 1 }, raw.materials || {});
  for(const id of state.weapons) if(!state.weaponRef[id]) state.weaponRef[id] = 1;
  state.counters = Object.assign({ 1:{}, 2:{}, 3:{} }, raw.counters || {});
  for(const ch of [1,2,3]){
    const c = Object.assign({ kill:0, totem:0, chest:0, boss:0, talk:{} }, state.counters[ch] || {});
    if(typeof c.talk !== 'object' || c.talk === null) c.talk = {};
    state.counters[ch] = c;
  }
  if(!Array.isArray(state.party) || state.party.length !== 4) state.party = ['lin','ji',null,null];
  state.party = state.party.map(id => (id && state.chars[id]?.owned) ? id : null);
  if(!state.party[0]) state.party[0] = 'lin';
  state.v = 4;
  if(migrated){ save(); }
  return true;
}
export function save(){ store.set(SAVE_KEY, state); }
export function wipe(){ store.del(SAVE_KEY); for(const k of LEGACY_KEYS) store.del(k); state = newState(); }

// ── 队伍 ───────────────────────────────────────────────
export const partyIds = () => state.party.filter(Boolean);
export function setActive(i){
  if(!state.party[i]) return false;
  state.active = i; return true;
}
export function activeId(){ return state.party[state.active] || partyIds()[0] || 'lin'; }
export function activeDef(){ return CHAR_BY_ID[activeId()]; }
export function activeState(){ return state.chars[activeId()]; }

// ── 元素共鸣：队伍里同元素 2 人触发 ───────────────────
const RESONANCE = {
  pyro:    { name:'热诚之火', desc:'全队攻击力 +10%', atk:0.10 },
  hydro:   { name:'愈疗之水', desc:'全队生命上限 +15%', hp:0.15 },
  electro: { name:'迅雷之契', desc:'元素能量获取 +20%', energy:0.20 },
  cryo:    { name:'破冰之刃', desc:'暴击率 +10%', crit:0.10 },
  anemo:   { name:'疾风之约', desc:'移动速度 +8%', speed:0.08 },
  geo:     { name:'坚岩之诺', desc:'护盾强效 +15%', shield:0.15 },
  dendro:  { name:'草木之息', desc:'元素反应伤害 +8%', reaction:0.08 },
};
export function resonance(){
  const counts = {};
  for(const id of state.party){
    if(!id) continue;
    const c = CHAR_BY_ID[id];
    if(!c) continue;
    counts[c.elem] = (counts[c.elem] || 0) + 1;
  }
  const list = [];
  for(const [elem, n] of Object.entries(counts)){
    if(n >= 2 && RESONANCE[elem]) list.push(Object.assign({ elem }, RESONANCE[elem]));
  }
  return list;
}
export function resonanceBonus(){
  const b = { atk:0, hp:0, energy:0, crit:0, speed:0, shield:0, reaction:0 };
  for(const r of resonance()){
    for(const k of Object.keys(b)) if(r[k]) b[k] += r[k];
  }
  return b;
}

// ── 数值成长 ───────────────────────────────────────────
export function hasWeapon(wid){ return (state.weapons || []).includes(wid); }
export const REFINE_CAP = 5;
export function refineOf(wid){ return Math.min(REFINE_CAP, state.weaponRef?.[wid] || 1); }
export function refineMult(wid){ return 1 + 0.04 * (refineOf(wid) - 1); }
export function addRefine(wid){
  state.weaponRef = state.weaponRef || {};
  if(!state.weapons?.includes(wid)) return false;
  if(refineOf(wid) >= REFINE_CAP) return false;
  state.weaponRef[wid] = refineOf(wid) + 1; save(); return true;
}
export function addWeapon(wid){
  if(!wid) return false;
  state.weapons = state.weapons || [];
  if(state.weapons.includes(wid)) return false;
  state.weapons.push(wid); save(); return true;
}

export function weaponOf(id){
  const c = state.chars[id];
  return c?.weapon ? WEAPONS.find(w=>w.id===c.weapon) : null;
}
export function statsOf(id){
  const def = CHAR_BY_ID[id];
  const cs = state.chars[id];
  if(!def || !cs) return { hp:1000, atk:60, def:40, wAtk:0 };
  const lv = cs.level, asc = cs.asc;
  const ascMult = 1 + (asc-1) * 0.13;
  const rb = resonanceBonus();
  const hp  = Math.round(def.baseHP  * (1 + 0.072*(lv-1)) * ascMult * (1 + rb.hp));
  const atk = Math.round(def.baseATK * (1 + 0.058*(lv-1)) * ascMult * (1 + rb.atk) * (1 + affinityBonus(id)));
  const dfn = Math.round(def.baseDEF * (1 + 0.050*(lv-1)) * ascMult);
  const w = weaponOf(id);
  const wAtk = Math.round(atk * (w ? w.atk * refineMult(w.id) : 0));
  return { hp, atk: atk + wAtk, def: dfn, wAtk, base: atk };
}
export const levelCap = id => ASCEND_CAP[state.chars[id].asc] ?? 90;

// ── 天赋（战技 / 爆发专精）────────────────────────────
export function talentOf(id, which){
  const cs = state.chars[id];
  if(!cs) return 1;
  if(!cs.talent) cs.talent = { skill:1, burst:1 };
  return cs.talent[which] || 1;
}
export const TALENT_CAP = 10;
export function talentMult(id, which){ return 1 + 0.09 * (talentOf(id, which) - 1); }

// ── 好感度：上场击杀累积，满级给一点攻击加成 ───────────
export const AFFINITY_CAP = 10;
export function affinityOf(id){ return Math.min(AFFINITY_CAP, state.chars[id]?.affinity || 0); }
export function addAffinity(id, n=1){
  const cs = state.chars[id]; if(!cs || !cs.owned) return;
  cs.affinity = Math.min(AFFINITY_CAP, (cs.affinity || 0) + n);
}
export function affinityBonus(id){
  if(!state.party.includes(id)) return 0;
  return Math.min(0.05, affinityOf(id) * 0.005);
}
export function giftCost(id){ return 200 + affinityOf(id) * 150; }
export function doGift(id){
  const cs = state.chars[id];
  if(!cs || !cs.owned || affinityOf(id) >= AFFINITY_CAP) return false;
  const c = giftCost(id);
  if(state.mora < c) return false;
  state.mora -= c; cs.affinity = affinityOf(id) + 1; save(); return true;
}
export function talentCost(id, which){
  const lv = talentOf(id, which);
  return { books: 2 + lv, mora: 300 * lv };
}
export function canTalent(id, which){
  const lv = talentOf(id, which);
  if(lv >= TALENT_CAP) return false;
  const c = talentCost(id, which);
  return state.books >= c.books && state.mora >= c.mora;
}
export function doTalent(id, which){
  if(!canTalent(id, which)) return false;
  const c = talentCost(id, which);
  state.books -= c.books; state.mora -= c.mora;
  state.chars[id].talent[which] = talentOf(id, which) + 1;
  save(); return true;
}

export function levelUpCost(id){
  const cs = state.chars[id];
  return { books: 1 + Math.floor(cs.level/10), mora: 40 * cs.level };
}
export function canLevel(id){
  const cs = state.chars[id];
  if(!cs || !cs.owned) return false;
  if(cs.level >= levelCap(id)) return false;
  const c = levelUpCost(id);
  return state.books >= c.books && state.mora >= c.mora;
}
export function doLevel(id){
  const cs = state.chars[id];
  if(!canLevel(id)) return false;
  const c = levelUpCost(id);
  state.books -= c.books; state.mora -= c.mora; cs.level++;
  save(); return true;
}
export function ascendCost(id){
  const cs = state.chars[id];
  return {
    mora: 450 * cs.asc * (cs.asc + 1),
    books: cs.asc * 2,
    crystal: cs.asc >= 2 ? cs.asc * 2 : 0,   // 40 级之后的突破需要元素晶核
  };
}
export function canAscend(id){
  const cs = state.chars[id];
  if(!cs || !cs.owned || cs.asc >= 6) return false;
  if(cs.level < levelCap(id)) return false;
  const c = ascendCost(id);
  return state.mora >= c.mora && state.books >= c.books && (state.materials?.crystal || 0) >= (c.crystal || 0);
}
export function doAscend(id){
  const cs = state.chars[id];
  if(!canAscend(id)) return false;
  const c = ascendCost(id);
  state.mora -= c.mora; state.books -= c.books;
  if(c.crystal) state.materials.crystal = Math.max(0, (state.materials.crystal || 0) - c.crystal);
  cs.asc++;
  save(); return true;
}

// ── 资源 ───────────────────────────────────────────────
export function grant({primogems=0, mora=0, books=0}){
  state.primogems += primogems; state.mora += mora; state.books += books;
}
export function awardText({primogems=0, mora=0, books=0}){
  const p=[]; if(primogems)p.push('💎'+fmt(primogems)); if(mora)p.push('🪙'+fmt(mora)); if(books)p.push('📖'+fmt(books));
  return p.join('  ');
}

// ── 任务 ───────────────────────────────────────────────
export function chain(){
  if(!state.chains[state.chapter]) state.chains[state.chapter] = { index:0, progress:{} };
  return state.chains[state.chapter];
}
export const questList = () => (CHAPTERS[state.chapter] || CHAPTERS[1]).quests;
export const curQuest = () => questList()[chain().index] || null;
export function ctrs(){
  const ch = state.chapter;
  if(!state.counters[ch]) state.counters[ch] = { kill:0, totem:0, chest:0, boss:0, talk:{} };
  const c = state.counters[ch];
  if(typeof c.talk !== 'object' || c.talk === null) c.talk = {};
  for(const k of ['kill','totem','chest','boss']) if(typeof c[k] !== 'number') c[k] = 0;
  return c;
}
function counterValue(q){
  const c = ctrs();
  if(q.goal.type === 'talk'){
    if(q.npc) return c.talk[q.npc] || 0;
    return Object.values(c.talk).reduce((a,b)=>a+b,0);
  }
  return c[q.goal.type] || 0;
}
export function questProgress(){
  const q = curQuest(); if(!q) return { cur:0, need:0 };
  return { cur: Math.min(counterValue(q), q.goal.n), need: q.goal.n };
}

// 当前任务是否已被「之前做过的事」直接满足（例如先点亮了三座碑）
export function syncQuest(){
  let advanced = 0;
  while(true){
    const q = curQuest(); if(!q) break;
    if(counterValue(q) < q.goal.n) break;
    grant(q.reward);
    chain().index++;
    advanced++;
    if(advanced > 20) break;
  }
  if(advanced) save();
  return advanced;
}
export function noteProgress(type, n=1, npc=null){
  const c = ctrs();
  if(type === 'talk'){
    const key = npc || 'any';
    c.talk[key] = (c.talk[key] || 0) + n;
  } else {
    c[type] = (c[type] || 0) + n;
  }
  const q = curQuest();
  const matched = q && q.goal.type === type && (type !== 'talk' || !q.npc || q.npc === npc);
  if(matched && counterValue(q) >= q.goal.n){
    const r = q.reward;
    grant(r);
    chain().index++;
    save();
    syncQuest();
    return { done:true, quest:q, reward:r };
  }
  dailyProgress(type, n);
  checkAchievements();
  // 任务没对上，但计数器涨了：后面轮到这类任务时自动结算
  save();
  return { done:false, quest:q, cur: q ? Math.min(counterValue(q), q.goal.n) : 0, need: q ? q.goal.n : 0 };
}

// ── 队伍编成 ───────────────────────────────────────────
export function setPartySlot(slot, id){
  if(slot<0||slot>3) return;
  if(id){
    const dup = state.party.indexOf(id);
    if(dup >= 0 && dup !== slot) state.party[dup] = state.party[slot];
  }
  state.party[slot] = id || null;
  if(!state.party[state.active] && state.party[slot]) state.active = slot;
  save();
}
export function ownedChars(){ return CHARS.filter(c => state.chars[c.id]?.owned); }

// 队伍共用血量池的补充：只保存 0-1 的百分比
export function hpOf(id){ return clamp(state.chars[id]?.hp ?? 1, 0, 1); }
export function setHp(id, v){ if(state.chars[id]) state.chars[id].hp = clamp(v, 0, 1); }


// ── 复苏料理 ─────────────────────────────────────
export const REVIVE_COST = 800;
export function reviveAll(){
  if((state.materials.revive || 0) <= 0) return false;
  const dead = Object.keys(state.chars).filter(id=> state.chars[id].owned && hpOf(id) <= 0);
  if(!dead.length) return false;
  state.materials.revive--;
  for(const id of dead) setHp(id, 0.5);
  save(); return true;
}
export const HEAL_COST = 400, GUARD_COST = 600;
export function useHealFood(){
  if((state.materials.healFood || 0) <= 0) return false;
  state.materials.healFood--;
  for(const id of Object.keys(state.chars)) if(state.chars[id].owned) setHp(id, Math.min(1, hpOf(id) + 0.5));
  save(); return true;
}
export function buyHealFood(){
  if(state.mora < HEAL_COST) return false;
  state.mora -= HEAL_COST; state.materials.healFood = (state.materials.healFood || 0) + 1; save(); return true;
}
export function useGuardFood(){
  if((state.materials.guardFood || 0) <= 0) return false;
  state.materials.guardFood--; save(); return true;
}
export function buyGuardFood(){
  if(state.mora < GUARD_COST) return false;
  state.mora -= GUARD_COST; state.materials.guardFood = (state.materials.guardFood || 0) + 1; save(); return true;
}
export function buyRevive(){
  if(state.mora < REVIVE_COST) return false;
  state.mora -= REVIVE_COST;
  state.materials.revive = (state.materials.revive || 0) + 1;
  save(); return true;
}

// ── 每日委托 ─────────────────────────────────────
const DAILY_POOL = [
  { id:'dk', type:'kill',  need:6,  text:'清剿 6 名荒原敌人', reward:{ primogems:60, mora:600, books:1 } },
  { id:'dc', type:'chest', need:2,  text:'开启 2 个宝箱',      reward:{ primogems:50, mora:500, books:1 } },
  { id:'dt', type:'totem', need:1,  text:'与 1 座方碑共鸣',    reward:{ primogems:50, mora:400, books:1 } },
  { id:'db', type:'boss',  need:1,  text:'击败 1 名首领',      reward:{ primogems:120, mora:1200, books:2 } },
  { id:'dtalk', type:'talk', need:2, text:'与营地的人聊 2 次', reward:{ primogems:40, mora:300, books:1 } },
  { id:'dk2',   type:'kill',  need:10, text:'清剿 10 名敌人',     reward:{ primogems:90, mora:900, books:2 } },
  { id:'dc2',   type:'chest', need:3,  text:'开启 3 个宝箱',      reward:{ primogems:70, mora:700, books:1 } },
  { id:'dt2',   type:'totem', need:3,  text:'点亮 3 座方碑',      reward:{ primogems:90, mora:800, books:2 } },
];
export function todayKey(){ const d = new Date(); return `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`; }
export function refreshDaily(){
  if(state.daily.date === todayKey() && state.daily.tasks.length) return false;
  const pool = DAILY_POOL.slice();
  const picked = [];
  for(let i=0;i<3 && pool.length;i++){
    picked.push(Object.assign({ got:0, claimed:false, base: 0 }, pool.splice(Math.floor(Math.random()*pool.length),1)[0]));
  }
  state.daily = { date: todayKey(), tasks: picked };
  save();
  return true;
}
export function dailyProgress(type, n=1){
  refreshDaily();
  for(const t of state.daily.tasks){
    if(t.claimed || t.type !== type) continue;
    t.got = Math.min(t.need, (t.got||0) + n);
  }
  save();
}
export function claimDaily(id){
  const t = state.daily.tasks.find(x=>x.id===id);
  if(!t || t.claimed || t.got < t.need) return null;
  t.claimed = true; grant(t.reward); save(); return t.reward;
}

// ── 成就 ─────────────────────────────────────────
export const ACHIEVEMENTS = [
  { id:'first_blood', name:'初次回响', desc:'击败第一个敌人', test:()=> (state.counters[state.chapter]?.kill||0) >= 1 || state.stats.kills >= 1 },
  { id:'slayer',      name:'荒原清道夫', desc:'累计击败 25 名敌人', test:()=> state.stats.kills >= 25 },
  { id:'box',         name:'拾荒者的眼', desc:'累计开启 10 个宝箱', test:()=> state.stats.chests >= 10 },
  { id:'totem3',      name:'三碑共鸣', desc:'点亮任意章节的全部方碑', test:()=> (state.counters[state.chapter]?.totem||0) >= 3 },
  { id:'boss1',       name:'摘眼者', desc:'击败序章首领', test:()=> !!(state.worlds[1] && state.worlds[1].bossDead) },
  { id:'boss2',       name:'石心之下', desc:'击败第二章首领', test:()=> !!(state.worlds[2] && state.worlds[2].bossDead) },
  { id:'wish10',      name:'万有一握', desc:'累计祈愿 10 次', test:()=> state.stats.wishes >= 10 },
  { id:'wish90',      name:'保底的胜利', desc:'累计祈愿 90 次', test:()=> state.stats.wishes >= 90 },
  { id:'lv40',        name:'渐入佳境', desc:'任意角色达到 40 级', test:()=> Object.values(state.chars).some(c=> c.owned && c.level >= 40) },
  { id:'five',        name:'一线生机', desc:'任意角色达到 5 命', test:()=> Object.values(state.chars).some(c=> c.owned && c.cons >= 5) },
  { id:'react10',     name:'化学反应', desc:'累计触发 10 次元素反应', test:()=> (state.stats.reactions||0) >= 10 },
  { id:'react100',    name:'元素学者', desc:'累计触发 100 次元素反应', test:()=> (state.stats.reactions||0) >= 100 },
  { id:'slayer100',   name:'荒原噩梦', desc:'累计击败 100 名敌人', test:()=> state.stats.kills >= 100 },
  { id:'chest25',     name:'箱中自有', desc:'累计开启 25 个宝箱', test:()=> state.stats.chests >= 25 },
  { id:'trial5',      name:'回廊常客', desc:'深渊回廊到达第 5 波', test:()=> (state.trial?.best||0) >= 5 },
  { id:'ch5',         name:'半程', desc:'完成前五章主线', test:()=> [1,2,3,4,5].every(c=> (state.chains[c]?.index||0) >= 6) },
  { id:'ch10',        name:'三十幕', desc:'完成全部十章主线', test:()=> [1,2,3,4,5,6,7,8,9,10].every(c=> (state.chains[c]?.index||0) >= 6) },
  { id:'lv60',        name:'炉火纯青', desc:'任意角色达到 60 级', test:()=> Object.values(state.chars).some(c=> c.owned && c.level >= 60) },
  { id:'rich',        name:'摩拉堆山', desc:'摩拉累计超过 20000', test:()=> state.mora >= 20000 },
  { id:'team4',       name:'满编', desc:'四名角色全部上阵', test:()=> state.party.filter(Boolean).length === 4 },
  { id:'ending',      name:'风还在', desc:'走完第十章终章', test:()=> !!state.flags.ending },
  { id:'reactAll',    name:'反应学者', desc:'发现全部元素反应', test:()=> {
      const need = ['蒸发','融化','超导','感电','超载','绽放','激化','燃烧','扩散','结晶'];
      const seen = state.reactionsSeen || {};
      return need.every(k => !!seen[k]);
    } },
];
export function checkAchievements(){
  const got = [];
  for(const a of ACHIEVEMENTS){
    if(state.ach[a.id]) continue;
    let pass = false;
    try{ pass = !!a.test(); }catch(e){ pass = false; }
    if(pass){ state.ach[a.id] = Date.now(); got.push(a); }
  }
  if(got.length) save();
  return got;
}


// ── 支线（每章四件可领奖的事）────────────────────────
export const SIDE_GOALS = [
  { id:'side_kill',  name:'清剿此地', desc:'本章击败 12 名敌人', need:12, stat:'kill',
    reward:{ primogems:90, mora:800, books:2 } },
  { id:'side_chest', name:'搜刮一空', desc:'本章开启 6 个宝箱', need:6, stat:'chest',
    reward:{ primogems:120, mora:1000, books:2 } },
  { id:'side_totem', name:'碑石归位', desc:'本章点亮 3 座方碑', need:3, stat:'totem',
    reward:{ primogems:70, mora:600, books:1 } },
  { id:'side_boss',  name:'斩首', desc:'本章击败首领', need:1, stat:'boss',
    reward:{ primogems:150, mora:1500, books:3 } },
];
export function sideValue(goal){ return ctrs()[goal.stat] || 0; }
export function sideDone(goal){ return sideValue(goal) >= goal.need; }
export function sideClaimed(ch, id){ return !!state.side[ch + ':' + id]; }
export function claimSide(goal){
  const ch = state.chapter;
  if(!sideDone(goal) || sideClaimed(ch, goal.id)) return null;
  state.side[ch + ':' + goal.id] = Date.now();
  grant(goal.reward); save(); return goal.reward;
}


// ── 命座：C1–C6 的通用加成 ───────────────────────────
export const CONSTELLATIONS = [
  { lv:1, name:'初启', desc:'元素战技冷却 -10%', cdMul:0.10 },
  { lv:2, name:'低语', desc:'元素爆发所需能量 -8', energy:-8 },
  { lv:3, name:'回响', desc:'元素战技倍率 +12%', skillMul:0.12 },
  { lv:4, name:'共鸣', desc:'暴击率 +5%', crit:0.05 },
  { lv:5, name:'长夜', desc:'元素爆发倍率 +15%', burstMul:0.15 },
  { lv:6, name:'终章', desc:'击败敌人时回复 6 点能量', onKillEnergy:6 },
];
export function consOf(id){ return Math.min(6, state.chars[id]?.cons || 0); }
export function consBonus(id){
  const b = { cdMul:0, energy:0, skillMul:0, burstMul:0, crit:0, onKillEnergy:0 };
  const n = consOf(id);
  for(const c of CONSTELLATIONS){
    if(n >= c.lv){
      for(const k of Object.keys(b)) if(c[k]) b[k] += c[k];
    }
  }
  return b;
}
