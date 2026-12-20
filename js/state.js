// ── 存档 / 进度 ───────────────────────────────────────────────────
import { CHARS, CHAR_BY_ID, WEAPONS, ASCEND_CAP } from './data.js';
import { STORY_QUESTS } from './story.js';
import { STORY_QUESTS as STORY2_QUESTS } from './story2.js';
import { store, clamp, toast, fmt } from './util.js';

export const SAVE_KEY = 'primal-echo.save.v3';

export function newCharState(id, owned=false){
  return { owned, level:1, asc:1, weapon:null, cons:0, hp:1 };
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
    primogems: 480, mora: 1200, books: 6, stella: 0,
    chars,
    party: ['lin','ji',null,null],
    active: 0,
    pos: { x: 0, y: 0 },
    world: { opened: [], totems: [], cleared: [], bossDead: false, waypoints: [], seed },
    pity: { limited: 0, standard: 0, four: 0, guaranteed: false, total: 0 },
    quest: { index: 0, progress: {} },
    chains: { 1: { index: 0, progress: {} }, 2: { index: 0, progress: {} } },
    worlds: { 1: null, 2: null },
    stats: { kills: 0, chests: 0, wishes: 0, deaths: 0 },
    counters: { 1:{ kill:0, totem:0, chest:0, boss:0, talk:{} },
                2:{ kill:0, totem:0, chest:0, boss:0, talk:{} } },
    flags: { introSeen: false, created: false, bossHint: false },
  };
}

export let state = newState();

export function load(){
  const raw = store.get(SAVE_KEY, null);
  if(!raw || raw.v !== 3) return false;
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
  state.worlds = Object.assign(base.worlds, raw.worlds || {});
  state.chapter = raw.chapter === 2 ? 2 : 1;
  state.profile = Object.assign({ name:'回响者', gender:'f' }, raw.profile || {});
  if(!state.worlds[state.chapter]) state.worlds[state.chapter] = { opened:[], totems:[], bossDead:false };
  state.stats = Object.assign(base.stats, raw.stats || {});
  state.counters = Object.assign({ 1:{}, 2:{} }, raw.counters || {});
  for(const ch of [1,2]){
    const c = Object.assign({ kill:0, totem:0, chest:0, boss:0, talk:{} }, state.counters[ch] || {});
    if(typeof c.talk !== 'object' || c.talk === null) c.talk = {};
    state.counters[ch] = c;
  }
  if(!Array.isArray(state.party) || state.party.length !== 4) state.party = ['lin','ji',null,null];
  state.party = state.party.map(id => (id && state.chars[id]?.owned) ? id : null);
  if(!state.party[0]) state.party[0] = 'lin';
  return true;
}
export function save(){ store.set(SAVE_KEY, state); }
export function wipe(){ store.del(SAVE_KEY); state = newState(); }

// ── 队伍 ───────────────────────────────────────────────
export const partyIds = () => state.party.filter(Boolean);
export function setActive(i){
  if(!state.party[i]) return false;
  state.active = i; return true;
}
export function activeId(){ return state.party[state.active] || partyIds()[0] || 'lin'; }
export function activeDef(){ return CHAR_BY_ID[activeId()]; }
export function activeState(){ return state.chars[activeId()]; }

// ── 数值成长 ───────────────────────────────────────────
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
  const hp  = Math.round(def.baseHP  * (1 + 0.072*(lv-1)) * ascMult);
  const atk = Math.round(def.baseATK * (1 + 0.058*(lv-1)) * ascMult);
  const dfn = Math.round(def.baseDEF * (1 + 0.050*(lv-1)) * ascMult);
  const w = weaponOf(id);
  const wAtk = Math.round(atk * (w ? w.atk : 0));
  return { hp, atk: atk + wAtk, def: dfn, wAtk, base: atk };
}
export const levelCap = id => ASCEND_CAP[state.chars[id].asc] ?? 90;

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
export function ascendCost(id){ const cs=state.chars[id]; return { mora: 450 * cs.asc * (cs.asc + 1), books: cs.asc * 2 }; }
export function canAscend(id){
  const cs = state.chars[id];
  if(!cs || !cs.owned || cs.asc >= 6) return false;
  if(cs.level < levelCap(id)) return false;
  const c = ascendCost(id);
  return state.mora >= c.mora && state.books >= c.books;
}
export function doAscend(id){
  const cs = state.chars[id];
  if(!canAscend(id)) return false;
  const c = ascendCost(id);
  state.mora -= c.mora; state.books -= c.books; cs.asc++;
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
export const questList = () => state.chapter === 2 ? STORY2_QUESTS : STORY_QUESTS;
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
