// ── 祈愿 ─────────────────────────────────────────────────────────
import { CHARS, CHAR_BY_ID, WEAPONS, BANNERS } from './data.js';
import { state, save, setPartySlot, partyIds, addWeapon, addRefine, refineOf, REFINE_CAP } from './state.js';
import { pick, chance, rnd, toast } from './util.js';

export const WISH_COST = 120;

export function pityInfo(){
  const p = state.pity;
  return {
    limited: p.limited, standard: p.standard, four: p.four,
    guaranteed: p.guaranteed, total: p.total,
    soft: Math.max(0, 74 - p.limited),
  };
}

function rollFive(bannerId){
  const b = BANNERS[bannerId];
  if(bannerId === 'limited'){
    if(state.pity.guaranteed){ state.pity.guaranteed = false; return CHAR_BY_ID[b.five[0]]; }
    if(chance(0.5)){ return CHAR_BY_ID[pick(b.five)]; }
    state.pity.guaranteed = true;
    return CHAR_BY_ID[pick(BANNERS.standard.five)];
  }
  return CHAR_BY_ID[pick(b.five)];
}
function rollFour(bannerId){
  const b = BANNERS[bannerId];
  const pool = b.four.map(id=>CHAR_BY_ID[id]).filter(c=> !state.chars[c.id].owned);
  if(pool.length) return { kind:'char', def: pick(pool) };
  return { kind:'weapon', def: pick(WEAPONS.filter(w=>w.rarity===4)) };
}
function rollThree(){
  return { kind:'weapon', def: pick(WEAPONS.filter(w=>w.rarity===3)) };
}

export function pull(bannerId, count=1){
  const total = count * WISH_COST;
  if(state.primogems < total){ toast('原石不足'); return null; }
  state.primogems -= total;
  state.pity.total += count;
  state.stats.wishes += count;
  const out = [];
  for(let i=0;i<count;i++){
    state.pity[bannerId] = (state.pity[bannerId] || 0) + 1;
    state.pity.four++;
    // 五星判定
    const p5 = state.pity[bannerId] || 0;
    let fiveChance = 0.006;
    if(p5 >= 90) fiveChance = 1;
    else if(p5 >= 74) fiveChance = 0.006 + (p5 - 73) * 0.062;
    if(Math.random() < fiveChance){
      const def = rollFive(bannerId);
      state.pity[bannerId] = 0; state.pity.four = 0;
      out.push(applyChar(def, 5));
      continue;
    }
    // 四星判定
    const p4 = state.pity.four;
    const fourChance = p4 >= 10 ? 1 : 0.051;
    if(Math.random() < fourChance){
      const r = rollFour(bannerId);
      state.pity.four = 0;
      if(r.kind === 'char') out.push(applyChar(r.def, 4));
      else out.push(applyWeapon(r.def));
      continue;
    }
    out.push(applyWeapon(rollThree().def));
  }
  save();
  return out;
}

function applyChar(def, rarity){
  const cs = state.chars[def.id];
  if(!cs.owned){
    cs.owned = true;
    if(partyIds().length < 4) setPartySlot(state.party.findIndex(x=>!x), def.id);
    return { kind:'char', id:def.id, name:def.name, title:def.title, rarity, isNew:true, elem:def.elem };
  }
  cs.cons = Math.min(6, cs.cons + 1);
  state.stella += rarity === 5 ? 10 : 2;
  return { kind:'char', id:def.id, name:def.name, title:def.title, rarity, isNew:false, cons:cs.cons, elem:def.elem };
}
function applyWeapon(def){
  // 首次获得进入武器库；重复则精炼；精炼满后转原石
  const isNew = addWeapon(def.id);
  let refined = false, refund = 0;
  if(!isNew){
    refined = addRefine(def.id);
    if(!refined) refund = def.rarity === 4 ? 20 : 8;
  }
  state.primogems += refund;
  return { kind:'weapon', id:def.id, name:def.name, rarity:def.rarity, refund, isNew,
           refine: refineOf(def.id), refined };
}
export function equipWeapon(charId, weaponId){
  const cs = state.chars[charId];
  if(!cs) return false;
  cs.weapon = weaponId; save(); return true;
}
