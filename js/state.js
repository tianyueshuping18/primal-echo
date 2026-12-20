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
export function questProgress(){
  const q = curQuest(); if(!q) return { cur:0, need:0 };
  const cur = chain().progress[q.id] || 0;
  return { cur: Math.min(cur, q.goal.n), need: q.goal.n };
}
export function noteProgress(type, n=1){
  const q = curQuest(); if(!q || q.goal.type !== type) return null;
  const ch = chain();
  ch.progress[q.id] = (ch.progress[q.id] || 0) + n;
  if(ch.progress[q.id] >= q.goal.n){
    const r = q.reward;
    grant(r);
    ch.index++;
    save();
    return { done:true, quest:q, reward:r };
  }
  save();
  return { done:false, quest:q, cur:ch.progress[q.id], need:q.goal.n };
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
