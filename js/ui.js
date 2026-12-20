// ── 界面：HUD / 面板 / 祈愿结果 ───────────────────────────────────
import { CHAR_BY_ID, ELEMENTS, BANNERS, WEAPONS, CHEST_TABLE, ENEMIES, REACTIONS, APP_VERSION } from './data.js';
import { state, save, statsOf, activeId, levelCap, levelUpCost, canLevel, doLevel, questList, chain, refineOf, REFINE_CAP, titleOf, reviveAll, buyRevive, REVIVE_COST, useHealFood, buyHealFood, HEAL_COST, useGuardFood, buyGuardFood, GUARD_COST,
         refreshDaily, claimDaily, ACHIEVEMENTS, checkAchievements, todayKey, resonance,
         SIDE_GOALS, sideValue, sideDone, sideClaimed, claimSide,
         talentOf, talentCost, canTalent, doTalent, talentMult, TALENT_CAP, consOf, consBonus, CONSTELLATIONS,
         affinityOf, affinityBonus, giftCost, doGift, AFFINITY_CAP,
         ascendCost, canAscend, doAscend, ownedChars, setPartySlot, curQuest, questProgress,
         partyIds, hpOf, grant, awardText, wipe } from './state.js';
import { pull, WISH_COST, pityInfo, equipWeapon } from './gacha.js';
import { CHAPTERS, CHAPTER_COUNT } from './chapters.js';
const NPCS = Object.fromEntries(Object.values(CHAPTERS).flatMap(c=> Object.entries(c.npcs || {})).map(([id,n])=> [id, n]));
import { sfx, setAudio, audioOn, setVolume, audioVolume, setBusVolume } from './audio.js';
import { el, $, fmt, clamp, toast, isTouch, store, haptic } from './util.js';
import { SAVE_KEY } from './state.js';

let G = null;
let currentPanel = null;

export function initUI(game){
  G = game;
  document.body.classList.toggle('touch', isTouch);
  const root = $('#overlayRoot');
  root.addEventListener('click', e=>{
    if(e.target.classList.contains('overlay')) closePanel();
    const close = e.target.closest('[data-close]');
    if(close) closePanel();
  });
  // 快捷动作按钮
  const actHandler = (e)=>{
    const b = e.target.closest('[data-act]');
    if(!b) return;
    const act = b.dataset.act;
    if(act === 'attack') G.onAttack?.();
    if(act === 'skill')  G.onSkill?.();
    if(act === 'burst')  G.onBurst?.();
    if(act === 'heavy')  G.onHeavy?.();
    if(act === 'dodge')  G.onDodge?.();
    if(act === 'more'){ document.getElementById('moreMenu')?.classList.toggle('hidden'); }
    if(act === 'interact') G.onInteract?.();
    if(act === 'party') openPanel('party');
    if(act === 'wish')  openPanel('wish');
    if(act === 'bag')   openPanel('bag');
    if(act === 'map')   openPanel('map');
    if(act === 'menu')  openPanel('menu');
  };
  // 主攻按钮：长按 350ms = 重击，短按 = 普攻
  const atkBtn = document.getElementById('btnAttackBig');
  if(atkBtn){
    let holdT = null, held = false;
    const start = (e)=>{
      e.preventDefault();
      held = false;
      holdT = setTimeout(()=>{ held = true; G.onHeavy?.(); haptic?.(18); }, 350);
    };
    const end = (e)=>{
      e.preventDefault();
      if(holdT) clearTimeout(holdT);
      holdT = null;
      if(!held) G.onAttack?.();
    };
    atkBtn.addEventListener('pointerdown', start);
    atkBtn.addEventListener('pointerup', end);
    atkBtn.addEventListener('pointercancel', ()=>{ if(holdT) clearTimeout(holdT); holdT = null; });
    atkBtn.addEventListener('pointerleave', ()=>{ if(holdT) clearTimeout(holdT); holdT = null; });
  }
  $('#actions')?.addEventListener('click', actHandler);
  $('#moreMenu')?.addEventListener('click', actHandler);
}

export function isPanelOpen(){ return !!currentPanel; }
export function closePanel(){
  currentPanel = null;
  $('#overlayRoot').innerHTML = '';
}

const col = e => ELEMENTS[e]?.color || '#9bc0ff';
const portrait = (id, name, cls='') =>
  `<img class="pt ${cls}" src="assets/portraits/${id}.svg" alt="${name}" loading="lazy"
        onerror="this.style.display='none';this.parentNode.classList.add('noimg')">`;

// ── HUD ─────────────────────────────────────────
let lastPartySig = '';
export function updateHUD(){
  $('#primo').textContent = fmt(state.primogems);
  $('#mora').textContent = fmt(state.mora);
  $('#books').textContent = fmt(state.books);
  const ac = $('#achCount');
  if(ac){ ac.textContent = Object.keys(state.ach || {}).length + '/' + ACHIEVEMENTS.length; }

  // 队伍栏：结构不变就不重建 DOM（避免每 120ms 重建 33 张 img）
  const bar = $('#partyBar');
  const active = state.active;
  const sig = state.party.map(id=> id ? id + ':' + state.chars[id].level : '').join('|') + '#' + active;
  if(sig !== lastPartySig){
    lastPartySig = sig;
    bar.innerHTML = '';
    state.party.forEach((cid, i)=>{
      if(!cid) return;
      const def = CHAR_BY_ID[cid];
      const row = el('div', 'pc' + (i===active?' on':''));
      row.style.setProperty('--ec', col(def.elem));
      row.innerHTML = `
        <div class="ava">${portrait(cid, def.name)}<span class="ini">${def.name}</span></div>
        <div class="meta">
          <div class="nm"><span>${def.name}<i>Lv.${state.chars[cid].level}</i></span><span class="key">${i+1}</span></div>
          <div class="hp"><i></i></div>
          <div class="en"><i></i></div>
          <span class="shield" style="display:none">🛡</span>
        </div>`;
      row.onclick = ()=> G.onSwitch?.(i);
      bar.appendChild(row);
    });
  }
  state.party.forEach((cid, i)=>{
    if(!cid) return;
    const row = bar.children[i];
    if(!row) return;
    const def = CHAR_BY_ID[cid];
    const hpBar = row.querySelector?.('.hp i');
    const enBar = row.querySelector?.('.en i');
    const shieldDot = row.querySelector?.('.shield');
    if(shieldDot){
      const sh = i === state.active ? (G?.combat?.playerShield || 0) : 0;
      shieldDot.style.display = sh > 0.01 ? 'block' : 'none';
      shieldDot.style.opacity = String(Math.min(1, 0.35 + sh * 1.2));
    }
    if(hpBar) hpBar.style.width = Math.round(hpOf(cid)*100) + '%';
    if(enBar) enBar.style.width = Math.round(clamp((G?.combat?.energy?.[cid] || 0) / def.burst.cost, 0, 1)*100) + '%';
  });

  // 试炼进行中优先进度条
  if(G?.trial?.active){
    const qb2 = $('#questBar');
    qb2.innerHTML = `<div class="qt">深渊回廊</div><div>第 ${G.trial.wave} 波 · 最高 ${state.trial.best} 波</div>
      <div class="mini" style="margin-top:2px">清空当前波次自动结算原石与摩拉</div>`;
  } else {
  // 任务
  const q = curQuest();
  const qb = $('#questBar');
  if(q){
    const { cur, need } = questProgress();
    qb.innerHTML = `<div class="qt">${q.act || '当前委托'}</div><div>${q.title} · ${q.text}</div>
      <div class="mini" style="margin-top:2px">进度 ${cur}/${need}　奖励 ${awardText(q.reward)}</div>`;
  } else {
    const doneTxt = state.chapter === 2
      ? '台地立回去了。第三颗钉子在墟海底下——待续。'
      : '序章结束。去地图面板点「前往苍岩台地」继续主线。';
    qb.innerHTML = `<div class="qt">委托全部完成</div><div>${doneTxt}</div>`;
  }
  }

  // Boss 血条
  const bb2 = $('#bossBar');
  if(bb2){
    const boss = G?.combat?.enemies?.find(e => e.boss && !e.dead);
    bb2.classList.toggle('hidden', !boss);
    if(boss){
      $('#bossName').textContent = boss.name;
      const bar = $('#bossBar');
      if(boss.hitFlash > 0.05) bar.classList.add('hit'); else bar.classList.remove('hit');
      $('#bossHp').style.width = Math.round(Math.max(0, boss.hp/boss.maxHp)*100) + '%';
      $('#bossStag').style.width = Math.round((boss.stagger||0)*100) + '%';
    }
  }

  // 技能冷却
  const cid = activeId(), def = CHAR_BY_ID[cid];
  const cd = G?.combat?.cd?.[cid+'_skill'] || 0;
  const btn = $('#btnSkill');
  if(btn){
    const frac = cd > 0 ? cd / def.skill.cd : 0;
    btn.style.setProperty('--p', frac.toFixed(3));
    btn.classList.toggle('cooling', cd > 0);
    btn.style.setProperty('--ec', col(def.elem));
    const cdTxt = cd > 0 ? (cd < 1 ? cd.toFixed(1) : String(Math.ceil(cd))) : 'E';
    btn.innerHTML = `<div class="cdv"></div><span class="cdn">${cdTxt}</span>`;
    btn.classList.toggle('justready', cd === 0 && (def.skill.cd - (G?.combat?.cd?.[cid+'_skill']||0)) < 0.2 && (G?.combat?.cd?.[cid+'_skill']||0) === 0 && (btn.dataset.ready || '') === '0');
    btn.dataset.ready = cd > 0 ? '0' : '1';
    btn.title = def.skill.name;
  }
  const bb = $('#btnBurst');
  if(bb){
    const en = G?.combat?.energy?.[cid] || 0;
    const ready = en >= def.burst.cost;
    bb.classList.toggle('ready', ready);
    bb.innerHTML = `<span class="cdn">${ready ? 'Q' : Math.floor(en/def.burst.cost*100)+'%'}</span>`;
    bb.title = def.burst.name;
  }
}

// ── 面板 ─────────────────────────────────────────
export function openPanel(name, arg){
  currentPanel = name;
  const root = $('#overlayRoot');
  const wrap = el('div','overlay');
  const panel = el('div','panel');
  wrap.appendChild(panel);
  root.innerHTML = ''; root.appendChild(wrap);
  const B = {
    party: panelParty, wish: panelWish, bag: panelBag, map: panelMap, menu: panelMenu, char: panelChar,
    daily: panelDaily, ach: panelAch, trial: panelTrial, guide: panelGuide, side: panelSide, recall: panelRecall, codex: panelCodex,
  }[name];
  if(B) B(panel, arg);
  panel.querySelectorAll('[data-close]').forEach(b=> b.onclick = closePanel);
}

function head(panel, title, sub){
  const h = el('div','phead');
  h.innerHTML = `<div><h2>${title}</h2><div class="sub" style="margin:0">${sub||''}</div></div>
                 <div class="x" data-close>✕</div>`;
  panel.appendChild(h);
}

// 角色
function panelParty(panel){
  head(panel, '队伍与养成', `原石 ${fmt(state.primogems)}　摩拉 ${fmt(state.mora)}　阅历 ${fmt(state.books)}`);
  const wrap = el('div','grid cards');
  for(const c of ownedChars().sort((a,b)=> b.rarity - a.rarity)){
    const cs = state.chars[c.id], st = statsOf(c.id);
    const card = el('div','card s'+c.rarity);
    card.style.setProperty('--ec', col(c.elem));
    const inParty = state.party.indexOf(c.id);
    card.innerHTML = `
      <div class="top">
        <div class="avatar">${portrait(c.id, c.name)}<span class="ini">${c.name}</span></div>
        <div style="text-align:right">
          <div class="stars">${'★'.repeat(c.rarity)}</div>
          <div class="el">${c.title} · ${ELEMENTS[c.elem].name}</div>
        </div>
      </div>
      <div class="nm">${c.name} <span class="lv">Lv.${cs.level}/${levelCap(c.id)}　C${cs.cons}</span></div>
      <div class="stat"><span>攻击</span><b>${st.atk}</b></div>
      <div class="stat"><span>生命</span><b>${st.hp}</b></div>
      <div class="stat"><span>武器</span><b>${WEAPONS.find(w=>w.id===cs.weapon)?.name || '—'}</b></div>
      <div class="stat"><span>好感度</span><b>${'♥'.repeat(affinityOf(c.id)) || '—'} ${affinityOf(c.id)}/${AFFINITY_CAP}</b></div>
      <div class="chips">
        <span class="tag">${c.skill.name}</span><span class="tag">${c.burst.name}</span>
        <span class="tag">${inParty>=0 ? '队伍 '+(inParty+1)+'号位' : '待命'}</span>
      </div>
      <div class="mini" style="margin-top:6px;line-height:1.6">
        <b style="color:var(--ec)">E</b> ${c.skill.desc}<br>
        <b style="color:var(--ec)">Q</b> ${c.burst.desc}
      </div>`;
    const btns = el('div','row','');
    btns.style.marginTop = '8px'; btns.style.gap='6px';
    const lvBtn = el('button','btn ghost', `升级 ${levelUpCost(c.id).books}📖`);
    lvBtn.style.padding='6px 10px'; lvBtn.style.fontSize='11px'; lvBtn.disabled = !canLevel(c.id);
    lvBtn.onclick = ()=>{ if(doLevel(c.id)){ toast(`${c.name} 升至 Lv.${state.chars[c.id].level}`); panelParty(panel); updateHUD(); } };
    const ascBtn = el('button','btn ghost', `突破 →${levelCap(c.id)+ (state.chars[c.id].asc<6?1:0)}★`);
    ascBtn.style.padding='6px 10px'; ascBtn.style.fontSize='11px'; ascBtn.disabled = !canAscend(c.id);
    ascBtn.onclick = ()=>{ if(doAscend(c.id)){ toast(`${c.name} 突破成功，等级上限 ${levelCap(c.id)}`); panelParty(panel); updateHUD(); } };
    btns.append(lvBtn, ascBtn);
    card.appendChild(btns);
    // 编队
    const prow = el('div','row'); prow.style.marginTop='6px'; prow.style.gap='4px';
    for(let i=0;i<4;i++){
      const b = el('button','btn ghost', inParty===i ? '★' : String(i+1));
      b.style.cssText='padding:4px 8px;font-size:11px;min-width:28px';
      b.onclick = ()=>{ setPartySlot(i, c.id); panelParty(panel); updateHUD(); };
      prow.appendChild(b);
    }
    card.appendChild(prow);
    card.style.cursor = 'pointer';
    card.addEventListener('click', (e)=>{ if(e.target.tagName === 'BUTTON' || e.target.tagName === 'SELECT') return; openPanel('char', c.id); });
    wrap.appendChild(card);
  }
  panel.appendChild(wrap);
}

// 祈愿
function panelWish(panel){
  head(panel, '祈愿 · 万有一握', `每次 160 原石　当前原石 ${fmt(state.primogems)}`);
  const tabs = el('div','tabs');
  let cur = panel.dataset.banner || 'limited';
  panel.dataset.banner = cur;
  for(const key of ['limited','standard']){
    const t = el('div','tab'+(cur===key?' on':''), BANNERS[key].name);
    t.onclick = ()=>{ panel.dataset.banner = key; panelWishRefresh(panel); };
    tabs.appendChild(t);
  }
  panel.appendChild(tabs);
  const body = el('div');
  panel.appendChild(body);
  panelWishRefresh(panel, body);
}
function panelWishRefresh(panel, body){
  const key = panel.dataset.banner;
  const b = BANNERS[key];
  const p = pityInfo();
  if(body) panel._body = body;
  const host = panel._body;
  host.innerHTML = '';
  const wrap = el('div','wishwrap');
  const left = el('div');
  const banner = el('div','banner');
  banner.innerHTML = `
    <div class="big">${b.name.split(' · ')[1] || b.name}</div>
    <div class="mini" style="margin-top:6px">${b.desc}</div>
    <div class="names">
      ${b.five.map(id=>{ const c=CHAR_BY_ID[id]; return `<div class="mini-card"><span class="stars">★★★★★</span><br><b style="color:${col(c.elem)}">${c.name}</b> · ${c.title}</div>`; }).join('')}
      ${b.four.slice(0,2).map(id=>{ const c=CHAR_BY_ID[id]; return `<div class="mini-card"><span class="stars">★★★★</span><br><b style="color:${col(c.elem)}">${c.name}</b> · ${c.title}</div>`; }).join('')}
    </div>`;
  left.appendChild(banner);
  const right = el('div','wishbtns');
  const b1 = el('button','wishbtn', `祈愿 ×1<b>${WISH_COST} 原石</b>`);
  const b10 = el('button','wishbtn', `祈愿 ×10<b>${WISH_COST*10} 原石 · 保底四星</b>`);
  b1.disabled = state.primogems < WISH_COST;
  b10.disabled = state.primogems < WISH_COST*10;
  b1.onclick = ()=> doWish(key, 1, panel);
  b10.onclick = ()=> doWish(key, 10, panel);
  const pity = el('div','pitybar');
  pity.innerHTML = `五星保底：${key==='limited'?p.limited:p.standard}/90　${key==='limited' && p.guaranteed ? '<b>下次五星必定 UP</b>' : ''}<br>四星保底：${p.four}/10　累计祈愿 ${p.total}`;
  right.append(b1, b10, pity);
  wrap.append(left, right);
  host.appendChild(wrap);
}

let wishing = false;
function doWish(bannerId, n, panel){
  if(wishing) return;
  state.flags.tut = state.flags.tut || {}; state.flags.tut.gacha = true;
  wishing = true;
  const finishWish = ()=>{ wishing = false; };
  const sus = el('div','wishsus','<div style="text-align:center"><div class="star"></div><div class="txt">祈 愿 中</div></div>');
  document.getElementById('app').appendChild(sus);
  sfx.ui();
  setTimeout(()=>{
    sus.remove();
    const res = pull(bannerId, n);
    if(!res){ finishWish(); return; }
    showResults(res, ()=>{ closePanel(); openPanel('wish'); updateHUD(); finishWish(); });
    updateHUD();
  }, 720);
}

export function showResults(results, done){
  const maxR = Math.max(...results.map(r=>r.rarity));
  sfx.wish(maxR);
  const wrap = el('div','result');
  if(maxR >= 5){
    const burst = el('div','wishburst');
    setTimeout(()=>burst.remove(), 1200);
    document.getElementById('app').appendChild(burst);
    wrap.style.animationDelay = '0.35s';
  }
  const inner = el('div','result-inner');
  results.sort((a,b)=> b.rarity - a.rarity).forEach((r, i)=>{
    const c = el('div', 'rcard s'+r.rarity);
    c.style.animationDelay = (i*0.055)+'s';
    const starCol = r.rarity===5 ? '#ffc45a' : r.rarity===4 ? '#b98cff' : '#9fb3d1';
    c.innerHTML = `
      <div class="ic" style="color:${r.rarity>=4?starCol:'#9fb3d1'}">${r.kind==='char'
        ? portrait(r.id, r.name, 'rpt')
        : (r.rarity>=4 ? '⚔' : '⚔')}</div>
      <div class="n" style="color:${r.rarity===5?'#ffe0a3':r.rarity===4?'#e2d3ff':'#e6eefb'}">${r.name}</div>
      <div class="t">${'★'.repeat(r.rarity)}</div>
      <div class="t">${r.isNew ? 'NEW!' : r.kind==='char' ? '命座 +1' : (r.refined ? '精炼 R'+r.refine : '精炼已满 +'+r.refund+'💎')}</div>`;
    inner.appendChild(c);
  });
  const btn = el('button','btn','确定');
  btn.style.cssText = 'position:absolute;bottom:26px;left:50%;transform:translateX(-50%);padding:12px 44px';
  btn.onclick = ()=>{ wrap.remove(); done?.(); };
  wrap.appendChild(inner); wrap.appendChild(btn);
  wrap.onclick = e=>{ if(e.target === wrap){ wrap.remove(); done?.(); } };
  document.getElementById('app').appendChild(wrap);
}

// 背包
function panelBag(panel){
  head(panel, '行囊', `星辉 ${fmt(state.stella)}`);
  const box = el('div','grid');
  const res = el('div','card');
  res.innerHTML = `
    <div class="nm">资源</div>
    <div class="stat"><span>💎 原石</span><b>${fmt(state.primogems)}</b></div>
    <div class="stat"><span>🪙 摩拉</span><b>${fmt(state.mora)}</b></div>
    <div class="stat"><span>📖 冒险阅历</span><b>${fmt(state.books)}</b></div>
    <div class="stat"><span>✦ 星辉</span><b>${fmt(state.stella)}</b></div>
    <div class="stat"><span>💠 元素晶核</span><b>${fmt(state.materials?.crystal || 0)}</b></div>
    <div class="stat"><span>🍲 复苏料理</span><b>${fmt(state.materials?.revive || 0)}</b></div>
    <div class="stat"><span>🍖 回血料理</span><b>${fmt(state.materials?.healFood || 0)}</b></div>
    <div class="stat"><span>🛡 护盾料理</span><b>${fmt(state.materials?.guardFood || 0)}</b></div>
    <div class="stat"><span>击败敌人</span><b>${state.stats.kills}</b></div>
    <div class="stat"><span>开启宝箱</span><b>${state.stats.chests}</b></div>
    <div class="stat"><span>祈愿次数</span><b>${state.stats.wishes}</b></div>`;
  box.appendChild(res);
  const reviveCard = el('div','card');
  reviveCard.style.marginTop = '10px';
  reviveCard.innerHTML = `<div class="nm">复苏料理</div>
    <div class="mini" style="margin-top:4px">全队倒下的角色回到 50% 生命。购买 800🪙。</div>`;
  const rrow = el('div','row'); rrow.style.cssText = 'gap:8px;margin-top:8px';
  const useB = el('button','btn ghost','使用');
  useB.disabled = !(state.materials?.revive > 0);
  useB.onclick = ()=>{ if(reviveAll()){ toast('全队复活完毕'); openPanel('bag'); updateHUD(); } else toast('没有可用料理或没人倒下'); };
  const buyB = el('button','btn ghost', `购买（${REVIVE_COST}🪙）`);
  buyB.disabled = state.mora < REVIVE_COST;
  buyB.onclick = ()=>{ if(buyRevive()){ toast('买了一份复苏料理'); openPanel('bag'); } };
  rrow.append(useB, buyB);
  reviveCard.appendChild(rrow);
  // 回血料理
  const healRow = el('div','row'); healRow.style.cssText = 'gap:8px;margin-top:6px';
  const hUse = el('button','btn ghost', `回血 ×${state.materials.healFood || 0}`);
  hUse.disabled = !(state.materials.healFood > 0);
  hUse.onclick = ()=>{ if(useHealFood()){ toast('全队回血 50%'); openPanel('bag'); updateHUD(); } };
  const hBuy = el('button','btn ghost', `买回血（${HEAL_COST}🪙）`);
  hBuy.disabled = state.mora < HEAL_COST;
  hBuy.onclick = ()=>{ if(buyHealFood()){ toast('买了一份回血料理'); openPanel('bag'); } };
  healRow.append(hUse, hBuy);
  reviveCard.appendChild(healRow);
  // 护盾料理
  const gRow = el('div','row'); gRow.style.cssText = 'gap:8px;margin-top:6px';
  const gUse = el('button','btn ghost', `护盾 ×${state.materials.guardFood || 0}`);
  gUse.disabled = !(state.materials.guardFood > 0);
  gUse.onclick = ()=>{ if(useGuardFood()){ G?.applyGuardFood?.(); toast('护盾料理生效'); openPanel('bag'); } };
  const gBuy = el('button','btn ghost', `买护盾（${GUARD_COST}🪙）`);
  gBuy.disabled = state.mora < GUARD_COST;
  gBuy.onclick = ()=>{ if(buyGuardFood()){ toast('买了一份护盾料理'); openPanel('bag'); } };
  gRow.append(gUse, gBuy);
  reviveCard.appendChild(gRow);
  panel.appendChild(reviveCard);

  const w = el('div','card');
  const ownedW = (state.weapons||[]).map(id=> WEAPONS.find(x=>x.id===id)).filter(Boolean);
  w.innerHTML = `<div class="nm">武器库（${ownedW.length}）</div>
    ${ownedW.length ? ownedW.map(wp=>`<div class="stat"><span>${wp.name} <span class="stars">${'★'.repeat(wp.rarity)}</span> <span class="tag">R${refineOf(wp.id)}/${REFINE_CAP}</span></span>
      <b>${Math.round(wp.atk*refineOf(wp.id)*100)}%</b></div>`).join('') : '<div class="mini">还没有武器，去祈愿或打秘境</div>'}
    <div class="mini" style="margin-top:6px">重复武器自动转化为原石回馈。</div>`;
  box.appendChild(w);
  panel.appendChild(box);
  // 装备武器
  const eq = el('div','card'); eq.style.marginTop='10px';
  eq.innerHTML = `<div class="nm">武器装配</div>`;
  for(const c of ownedChars()){
    const row = el('div','row spread'); row.style.margin='6px 0';
    row.innerHTML = `<span class="mini">${c.name}</span>`;
    const sel = document.createElement('select');
    sel.style.cssText='background:#0d1a2c;color:#dbe7f8;border:1px solid rgba(140,180,235,.25);border-radius:8px;padding:4px 8px;font-size:11px';
    const owned = (state.weapons || []).map(id => WEAPONS.find(w=>w.id===id)).filter(Boolean);
    sel.innerHTML = `<option value="">— 无 —</option>` + owned.map(wp=>`<option value="${wp.id}" ${state.chars[c.id].weapon===wp.id?'selected':''}>${wp.name} (${'★'.repeat(wp.rarity)})</option>`).join('');
    sel.onchange = ()=>{ equipWeapon(c.id, sel.value || null); toast('已更换武器'); };
    row.appendChild(sel);
    eq.appendChild(row);
  }
  panel.appendChild(eq);
}

// 地图
function panelMap(panel){
  head(panel, '地图 · 风起之野', '点击传送锚点可快速移动');
  const c = document.createElement('canvas');
  c.width = 520; c.height = 520;
  c.style.cssText = 'width:100%;max-width:520px;border-radius:14px;border:1px solid rgba(140,180,235,.2);display:block;margin:0 auto';
  const ctx = c.getContext('2d');
  const size = 520;
  G.world.drawMinimap(ctx, G.player, size);
  panel.appendChild(c);

  const legend = el('div','chips');
  legend.innerHTML = `<span class="tag">🟡 宝箱</span><span class="tag">🔵 传送锚点</span>
    <span class="tag">🟣 深渊之眼</span><span class="tag">⚪ 元素方碑</span>`;
  panel.appendChild(legend);

  // 章节移动
  const ch = chain();
  const qs = questList();
  const CH_NAME = Object.fromEntries(Object.values(CHAPTERS).map(c=> [c.id, c.name]));
  if(G.switchChapter){
    const row = el('div','row'); row.style.marginTop = '10px'; row.style.gap = '8px';
    const done = ch.index >= qs.length;
    const nextCh = state.chapter + 1;
    if(done && nextCh <= CHAPTER_COUNT){
      const b = el('button','btn', `⇢ 前往 ${CH_NAME[nextCh]}`);
      b.onclick = ()=>{ closePanel(); G.switchChapter(nextCh); };
      row.appendChild(b);
    } else if(done && nextCh > CHAPTER_COUNT){
      const tip = el('div','mini','三十幕全部走完。回响者身上的钉子，还钉着。');
      tip.style.cssText = 'color:#ffe0a3';
      row.appendChild(tip);
    }
    if(state.chapter > 1){
      const b2 = el('button','btn ghost', `⇠ 返回 ${CH_NAME[state.chapter-1]}`);
      b2.onclick = ()=>{ closePanel(); G.switchChapter(state.chapter-1); };
      row.appendChild(b2);
    }
    if(row.children.length) panel.appendChild(row);
    const doneTip = el('div','mini', done
      ? '本章已完成，可以前往下一章。'
      : `本章进度 ${ch.index}/${qs.length}，做完才能开下一章。`);
    doneTip.style.cssText = 'margin-top:6px;color:#c8d8ee';
    panel.appendChild(doneTip);
  }

  const wps = G.world.pois.filter(p=>p.type==='waypoint');
  const list = el('div','grid'); list.style.marginTop='10px';
  for(const wp of wps){
    const b = el('button','btn ghost', `⇢ ${wp.name}`);
    b.onclick = ()=>{ G.teleport?.(wp); closePanel(); toast('已传送至 '+wp.name); };
    list.appendChild(b);
  }
  panel.appendChild(list);
}

// 菜单
function panelMenu(panel){
  const mins = Math.floor((state.stats.playtime || 0) / 60);
  const ngTxt = state.ng ? `　·　${state.ng + 1} 周目` : '';
  head(panel, '设置', `原初回响 · ${APP_VERSION}　第 ${state.chapter} 章 · ${(CHAPTERS[state.chapter]||CHAPTERS[1]).name}${ngTxt} · 游玩 ${mins} 分钟`);
  const box = el('div','grid');
  box.innerHTML = `
    <div class="card">
      <div class="nm">操作</div>
      <div class="mini" style="line-height:1.9">
        移动：WASD / 方向键 / 左下摇杆<br>
        普通攻击：J 或 点击画面<br>
        元素战技：K / E　元素爆发：L / Q<br>
        切换角色：1 / 2 / 3 / 4　互动：F　重击：H<br>
        冲刺：Shift　闪避：空格　转视角：拖动　缩放：滚轮/双指<br>
        面板：C 队伍 · G 祈愿 · B 行囊 · M 地图 · Esc 设置
      </div>
    </div>
    <div class="card">
      <div class="nm">元素反应</div>
      <div class="mini" style="line-height:1.85">
        火+水 蒸发 ×1.5~1.7　火+冰 融化 ×1.6~1.9<br>
        雷+冰 超导 ↓抗性　雷+水 感电 持续伤<br>
        火+雷 超载 范围爆　风+任意 扩散<br>
        岩+任意 结晶 护盾　草+水 绽放<br>
        草+雷 激化 ×1.45　火+草 燃烧<br>
        <span style="color:#9aa9bd">先手挂元素，再换人打反应，收益最高。</span>
      </div>
    </div>
    <div class="card">
      <div class="nm">存档与声音</div>
      <div class="mini">进度自动保存在本机浏览器，不上传任何数据。</div>
      <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
        <button class="btn ghost" id="btnAudio" style="padding:6px 12px;font-size:12px">🔊 音效：开</button>
        <button class="btn ghost" id="btnVolume" style="padding:6px 12px;font-size:12px">音量</button>
        <button class="btn ghost" id="btnExport" style="padding:6px 12px;font-size:12px">导出存档</button>
        <button class="btn ghost" id="btnImport" style="padding:6px 12px;font-size:12px">导入存档</button>
        <button class="btn ghost" id="btnDaily" style="padding:6px 12px;font-size:12px">每日委托</button>
        <button class="btn ghost" id="btnAch" style="padding:6px 12px;font-size:12px">成就</button>
        <button class="btn ghost" id="btnMode" style="padding:6px 12px;font-size:12px">切换 2D / 3D</button>
        <button class="btn ghost" id="btnTrial" style="padding:6px 12px;font-size:12px">深渊回廊</button>
        <button class="btn ghost" id="btnGuide" style="padding:6px 12px;font-size:12px">新手引导</button>
        <button class="btn ghost" id="btnQuality" style="padding:6px 12px;font-size:12px">画质：高</button>
        <button class="btn ghost" id="btnSide" style="padding:6px 12px;font-size:12px">支线目标</button>
        <button class="btn ghost" id="btnRecall" style="padding:6px 12px;font-size:12px">首领回忆</button>
        <button class="btn ghost" id="btnCodex" style="padding:6px 12px;font-size:12px">资料馆</button>
        <button class="btn ghost" id="btnMotion" style="padding:6px 12px;font-size:12px">动态效果：开</button>
        <button class="btn ghost" id="btnSfxVol" style="padding:6px 12px;font-size:12px">音效 100%</button>
        <button class="btn ghost" id="btnAmbVol" style="padding:6px 12px;font-size:12px">环境音 100%</button>
        <button class="btn ghost" id="btnCache" style="padding:6px 12px;font-size:12px">离线缓存：—</button>
        <button class="btn ghost" id="btnFont" style="padding:6px 12px;font-size:12px">字号：中</button>
        <button class="btn ghost" id="btnContrast" style="padding:6px 12px;font-size:12px">高对比：关</button>
        <button class="btn ghost" id="btnStick" style="padding:6px 12px;font-size:12px">摇杆灵敏度：中</button>
        <button class="btn ghost" id="btn3dInfo" style="padding:6px 12px;font-size:12px">3D 状态：—</button>
        <button class="btn ghost" id="btnDiag" style="padding:6px 12px;font-size:12px">复制诊断信息</button>
      </div>
    </div>`;
  panel.appendChild(box);
  const ab = panel.querySelector('#btnAudio');
  if(ab){
    const label = ()=> audioOn() ? '🔊 音效：' + Math.round(audioVolume()*100/0.28*28/28*100/100*100) + '%' : '🔇 音效：关';
    ab.textContent = audioOn() ? '🔊 音效：开' : '🔇 音效：关';
    ab.onclick = ()=>{
      if(audioOn()){ setAudio(false); ab.textContent = '🔇 音效：关'; }
      else { setVolume(0.28); ab.textContent = '🔊 音效：开'; }
      sfx.ui();
    };
  }
  const vb = panel.querySelector('#btnVolume');
  if(vb){
    vb.textContent = '音量：' + Math.round(audioVolume()/0.28*100) + '%';
    vb.onclick = ()=>{
      const steps = [0.08, 0.16, 0.28, 0.42];
      const cur = audioVolume();
      const next = steps[(steps.findIndex(v=>Math.abs(v-cur)<0.001)+1) % steps.length] ?? 0.28;
      setVolume(next);
      vb.textContent = '音量：' + Math.round(next/0.28*100) + '%';
      sfx.ui();
    };
  }
  const diag = panel.querySelector('#btnDiag');
  if(diag) diag.onclick = async ()=>{
    let info3d = null;
    try{ info3d = G?.get3dInfo?.() || null; }catch(e){}
    const payload = {
      版本: APP_VERSION,
      时间: new Date().toISOString(),
      章节: state.chapter, 周目: state.ng + 1, 称号: titleOf(),
      进度: Object.fromEntries(Object.entries(state.chains || {}).map(([k,v])=>[k, v.index])),
      角色: Object.fromEntries(Object.entries(state.chars).filter(([,c])=>c.owned).map(([k,c])=>[k, `Lv${c.level} A${c.asc} C${c.cons} R${refineOf(c.weapon)||0}`])),
      资源: { 原石: state.primogems, 摩拉: state.mora, 晶核: state.materials?.crystal || 0 },
      设置: state.settings,
      '3D': info3d,
      屏幕: { w: innerWidth, h: innerHeight, dpr: devicePixelRatio },
      成就: Object.keys(state.ach || {}).length,
    };
    const txt = JSON.stringify(payload, null, 1);
    try{ await navigator.clipboard.writeText(txt); toast('诊断信息已复制，可直接贴给我', 2600); }
    catch(e){ console.log(txt); toast('复制失败，已输出到控制台', 2600); }
  };
  const d3 = panel.querySelector('#btn3dInfo');
  if(d3 && G?.get3dInfo){
    const info = G.get3dInfo();
    d3.textContent = '3D 状态：' + (info.active ? '运行中' : info.hasWebGL ? (info.wanted === '3d' ? '待启用' : '可启用') : '设备不支持');
    d3.onclick = ()=>{
      const i2 = G.get3dInfo();
      toast(`3D：want=${i2.wanted} active=${i2.active} webgl=${i2.hasWebGL}${i2.error ? ' err=' + i2.error : ''}`, 3600);
    };
  }
  const stBtn = panel.querySelector('#btnStick');
  if(stBtn){
    const label = { low:'低', mid:'中', high:'高' };
    stBtn.textContent = '摇杆灵敏度：' + (label[state.settings?.stick] || '中');
    stBtn.onclick = ()=>{
      const order = ['low','mid','high'];
      state.settings = state.settings || {};
      state.settings.stick = order[(order.indexOf(state.settings.stick || 'mid') + 1) % order.length];
      save(); G?.refreshStick?.();
      stBtn.textContent = '摇杆灵敏度：' + label[state.settings.stick];
      sfx.ui();
    };
  }
  const hcBtn = panel.querySelector('#btnContrast');
  if(hcBtn){
    const paint = ()=> hcBtn.textContent = '高对比：' + (state.settings?.contrast === 'high' ? '开' : '关');
    paint();
    hcBtn.onclick = ()=>{
      state.settings = state.settings || {};
      state.settings.contrast = state.settings.contrast === 'high' ? 'normal' : 'high';
      save();
      document.body.classList.toggle('hc', state.settings.contrast === 'high');
      paint(); sfx.ui();
    };
  }
  const fb = panel.querySelector('#btnFont');
  if(fb){
    const label = { s:'小', m:'中', l:'大' };
    fb.textContent = '字号：' + (label[state.settings?.fontSize] || '中');
    fb.onclick = ()=>{
      const order = ['s','m','l'];
      const cur = state.settings?.fontSize || 'm';
      state.settings = state.settings || {};
      state.settings.fontSize = order[(order.indexOf(cur) + 1) % order.length];
      save();
      document.body.classList.remove('fs-s','fs-m','fs-l');
      document.body.classList.add('fs-' + state.settings.fontSize);
      fb.textContent = '字号：' + label[state.settings.fontSize];
      sfx.ui();
    };
  }
  const cb2 = panel.querySelector('#btnCache');
  if(cb2){
    const paint = (txt)=>{ cb2.textContent = txt; };
    if(navigator.storage && navigator.storage.estimate){
      navigator.storage.estimate().then(est=>{
        const mb = ((est.usage || 0) / 1048576).toFixed(1);
        paint('离线缓存：' + mb + ' MB');
      }).catch(()=> paint('离线缓存：—'));
    } else paint('离线缓存：—');
    cb2.onclick = async ()=>{
      try{
        const keys = await caches.keys();
        await Promise.all(keys.map(k=> caches.delete(k)));
        if(navigator.serviceWorker && navigator.serviceWorker.getRegistrations){
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map(r=> r.unregister()));
        }
        toast('离线缓存已清除，正在重新载入', 2000);
        setTimeout(()=> location.reload(), 800);
      }catch(e){ toast('清除失败：' + e.message, 2400); }
    };
  }
  const sv = panel.querySelector('#btnSfxVol');
  const av = panel.querySelector('#btnAmbVol');
  const volCfg = (state.settings.audio = state.settings.audio || { sfx: 1, ambient: 1 });
  if(sv){
    sv.textContent = '音效 ' + Math.round(volCfg.sfx*100) + '%';
    sv.onclick = ()=>{
      const steps = [1, 0.6, 0.3];
      const i = steps.findIndex(v=> Math.abs(v - volCfg.sfx) < 0.01);
      volCfg.sfx = steps[(i + 1) % steps.length];
      state.settings.audio = volCfg; save();
      setBusVolume('sfx', volCfg.sfx);
      sv.textContent = '音效 ' + Math.round(volCfg.sfx*100) + '%';
      sfx.ui();
    };
  }
  if(av){
    av.textContent = '环境音 ' + Math.round(volCfg.ambient*100) + '%';
    av.onclick = ()=>{
      const steps = [1, 0.5, 0];
      const i = steps.findIndex(v=> Math.abs(v - volCfg.ambient) < 0.01);
      volCfg.ambient = steps[(i + 1) % steps.length];
      state.settings.audio = volCfg; save();
      setBusVolume('ambient', volCfg.ambient);
      av.textContent = '环境音 ' + Math.round(volCfg.ambient*100) + '%';
    };
  }
  if(volCfg.sfx !== undefined) setBusVolume('sfx', volCfg.sfx);
  if(volCfg.ambient !== undefined) setBusVolume('ambient', volCfg.ambient);
  const mob = panel.querySelector('#btnMotion');
  if(mob){
    const on = !state.settings?.reduceMotion;
    mob.textContent = on ? '动态效果：开' : '动态效果：关';
    mob.onclick = ()=>{
      state.settings = state.settings || {};
      state.settings.reduceMotion = !state.settings.reduceMotion;
      save();
      mob.textContent = state.settings.reduceMotion ? '动态效果：关' : '动态效果：开';
      toast(state.settings.reduceMotion ? '已减少屏震与粒子（护眼/省电）' : '已恢复动态效果', 2200);
    };
  }
  const cb = panel.querySelector('#btnCodex');
  if(cb) cb.onclick = ()=> openPanel('codex');
  const rb = panel.querySelector('#btnRecall');
  if(rb) rb.onclick = ()=> openPanel('recall');
  const sb = panel.querySelector('#btnSide');
  if(sb) sb.onclick = ()=> openPanel('side');
  const qb = panel.querySelector('#btnQuality');
  if(qb){
    const label = { high:'高', mid:'中', low:'低' };
    qb.textContent = '画质：' + (label[state.settings?.quality] || '高');
    qb.onclick = ()=>{
      const order = ['high','mid','low'];
      const cur = state.settings?.quality || 'high';
      state.settings = state.settings || {};
      state.settings.quality = order[(order.indexOf(cur)+1) % order.length];
      save();
      qb.textContent = '画质：' + label[state.settings.quality];
      toast('画质切换为 ' + label[state.settings.quality] + '，重开页面后完全生效', 2400);
      sfx.ui();
    };
  }
  const gb = panel.querySelector('#btnGuide');
  if(gb) gb.onclick = ()=> openPanel('guide');
  const tb = panel.querySelector('#btnTrial');
  if(tb) tb.onclick = ()=> openPanel('trial');
  const mb = panel.querySelector('#btnMode');
  if(mb){
    const is3d = localStorage.getItem('pe.mode') === '3d';
    mb.textContent = is3d ? '当前 3D · 切回 2D' : '当前 2D · 试试 3D';
    mb.onclick = ()=>{
      try{ localStorage.setItem('pe.mode', is3d ? '2d' : '3d'); }catch(e){}
      location.reload();
    };
  }
  const db = panel.querySelector('#btnDaily');
  if(db) db.onclick = ()=> openPanel('daily');
  const hb = panel.querySelector('#btnAch');
  if(hb) hb.onclick = ()=> openPanel('ach');
  const eb = panel.querySelector('#btnExport');
  if(eb) eb.onclick = ()=> panelSave(panel, 'export');
  const ib = panel.querySelector('#btnImport');
  if(ib) ib.onclick = ()=> panelSave(panel, 'import');
  const row = el('div','row'); row.style.marginTop='12px'; row.style.gap='10px';
  const saveBtn = el('button','btn ghost','立即保存');
  saveBtn.onclick = ()=>{ save(); toast('已保存'); };
  const reset = el('button','btn ghost','清除存档并重开');
  reset.onclick = ()=>{
    if(confirm('确定清除全部进度？')){
      wipe(); location.reload();
    }
  };
  row.append(saveBtn, reset);
  panel.appendChild(row);
}

export function refreshIfOpen(){
  if(currentPanel) openPanel(currentPanel);
}


// ── 对话（打字机）─────────────────────────────────
let dlgState = null;
let dlgKeyHandler = null;
export function dialogueOpen(){ return !!dlgState; }
export function showDialogue(lines, onDone){
  // 上一段对话（含未正常结束的）先彻底清掉，避免旧闭包抢当前会话
  if(dlgKeyHandler){ window.removeEventListener('keydown', dlgKeyHandler); dlgKeyHandler = null; }
  dlgState = null;
  closePanel();
  currentPanel = 'dialogue';
  const root = $('#overlayRoot');
  root.innerHTML = '';
  const wrap = el('div','dlgwrap');
  const box = el('div','dlgbox');
  box.innerHTML = `
    <div class="dlgname"><span class="dot"></span><b id="dlgWho"></b><span class="dlgtitle" id="dlgTitle"></span></div>
    <div class="dlgtext" id="dlgText"></div>
    <div class="dlghint">点击继续 ▸</div>`;
  wrap.appendChild(box);
  root.appendChild(wrap);
  let i = 0, typing = false, timer = null, full = '';
  const whoEl = box.querySelector('#dlgWho');
  const titleEl = box.querySelector('#dlgTitle');
  const textEl = box.querySelector('#dlgText');
  const myState = { wrap };
  dlgState = myState;

  const render = ()=>{
    const line = lines[i];
    const isPlayer = line.who === 'player';
    const npc = isPlayer
      ? { name: state.profile?.name || '回响者', title:'回响者', color:'#e8c887' }
      : (NPCS[line.who] || { name: line.who, title:'', color:'#e8c887' });
    whoEl.textContent = npc.name;
    titleEl.textContent = npc.title || '';
    box.style.setProperty('--nc', npc.color || '#e8c887');
    full = String(line.text).replace(/\{name\}/g, state.profile?.name || '回响者');
    textEl.textContent = '';
    typing = true;
    let n = 0;
    clearInterval(timer);
    timer = setInterval(()=>{
      n += 2;
      textEl.textContent = full.slice(0, n);
      if(n >= full.length){ clearInterval(timer); typing = false; }
    }, 22);
  };
  const next = ()=>{
    if(dlgState !== myState) return;
    if(typing){ clearInterval(timer); textEl.textContent = full; typing = false; return; }
    i++;
    if(i >= lines.length){ finish(); return; }
    render();
    sfx.ui();
  };
  const finish = ()=>{
    if(dlgState !== myState) return;
    clearInterval(timer);
    if(dlgKeyHandler){ window.removeEventListener('keydown', dlgKeyHandler); dlgKeyHandler = null; }
    dlgState = null; currentPanel = null;
    root.innerHTML = '';
    onDone?.();
  };
  wrap.onclick = next;
  if(dlgKeyHandler) window.removeEventListener('keydown', dlgKeyHandler);
  dlgKeyHandler = (e)=>{
    if(!dlgState){ window.removeEventListener('keydown', dlgKeyHandler); dlgKeyHandler = null; return; }
    if(e.code === 'KeyF' || e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyJ'){ e.preventDefault(); next(); }
  };
  window.addEventListener('keydown', dlgKeyHandler);
  render();
}


// ── 角色详情 ──────────────────────────────────────
function panelChar(panel, id){
  panel.innerHTML = '';
  const c = CHAR_BY_ID[id];
  if(!c) { openPanel('party'); return; }
  const cs = state.chars[id], st = statsOf(id);
  head(panel, `${c.name} · ${c.title}`, `${'★'.repeat(c.rarity)}　${ELEMENTS[c.elem].name}属性　${c.weapon}`);
  const wrap = el('div','grid'); wrap.style.gridTemplateColumns = 'minmax(160px,220px) 1fr'; wrap.style.gap = '14px';
  const left = el('div');
  left.innerHTML = `<div style="border-radius:16px;overflow:hidden;border:1px solid rgba(232,200,135,.3);background:rgba(10,18,32,.6)">
      <img src="assets/portraits/${id}.svg" alt="${c.name}" style="width:100%;display:block">
    </div>`;
  const right = el('div');
  right.innerHTML = `
    <div class="stat"><span>等级</span><b>Lv.${cs.level} / ${levelCap(id)}</b></div>
    <div class="stat"><span>命座</span><b>C${cs.cons}</b></div>
    <div class="stat"><span>攻击力</span><b>${st.atk}</b></div>
    <div class="stat"><span>生命值</span><b>${st.hp}</b></div>
    <div class="stat"><span>防御力</span><b>${st.def}</b></div>
    <div class="stat"><span>武器</span><b>${WEAPONS.find(w=>w.id===cs.weapon)?.name || '—'}</b></div>
    <div class="card" style="margin-top:10px">
      <div class="row spread"><div class="nm" style="color:${col(c.elem)}">元素战技 · ${c.skill.name}</div>
        <span class="tag">专精 Lv.${talentOf(id,'skill')}/${TALENT_CAP}</span></div>
      <div class="mini" style="line-height:1.7">${c.skill.desc}<br>倍率 ${Math.round(c.skill.mult*talentMult(id,'skill')*100)}%　冷却 ${c.skill.cd}s</div>
      <button class="btn ghost" id="talS" style="padding:5px 10px;font-size:11px;margin-top:6px"
        ${canTalent(id,'skill') ? '' : 'disabled'}>升级专精（${talentCost(id,'skill').books}📖 / ${talentCost(id,'skill').mora}🪙）</button>
      <div class="row spread" style="margin-top:10px"><div class="nm" style="color:${col(c.elem)}">元素爆发 · ${c.burst.name}</div>
        <span class="tag">专精 Lv.${talentOf(id,'burst')}/${TALENT_CAP}</span></div>
      <div class="mini" style="line-height:1.7">${c.burst.desc}<br>倍率 ${Math.round(c.burst.mult*talentMult(id,'burst')*100)}%　能量 ${c.burst.cost}</div>
      <button class="btn ghost" id="talB" style="padding:5px 10px;font-size:11px;margin-top:6px"
        ${canTalent(id,'burst') ? '' : 'disabled'}>升级专精（${talentCost(id,'burst').books}📖 / ${talentCost(id,'burst').mora}🪙）</button>
    </div>`;
  const bs = panel.querySelector('#talS'), bb2 = panel.querySelector('#talB');
  if(bs) bs.onclick = ()=>{ if(doTalent(id,'skill')){ sfx.levelup(); toast('战技专精提升'); openPanel('char', id); } };
  if(bb2) bb2.onclick = ()=>{ if(doTalent(id,'burst')){ sfx.levelup(); toast('爆发专精提升'); openPanel('char', id); } };
  const acts = el('div','row'); acts.style.marginTop = '10px'; acts.style.gap = '8px';
  const up = el('button','btn', `升级 Lv.${cs.level} → ${levelCap(id) > cs.level ? cs.level+1 : '满'}`);
  up.disabled = !canLevel(id);
  up.onclick = ()=>{ if(doLevel(id)){ sfx.levelup(); openPanel('char', id); updateHUD(); } };
  const ac = ascendCost(id);
  const asc = el('button','btn ghost', `突破（${ac.books}📖 ${ac.mora}🪙${ac.crystal?' '+ac.crystal+'💠':''}）`);
  asc.disabled = !canAscend(id);
  asc.onclick = ()=>{ if(doAscend(id)){ sfx.levelup(); openPanel('char', id); updateHUD(); } };
  const gift = el('button','btn ghost', `赠礼（${giftCost(id)}🪙 → 好感 +1）`);
  gift.disabled = affinityOf(id) >= AFFINITY_CAP || state.mora < giftCost(id);
  gift.onclick = ()=>{ if(doGift(id)){ sfx.ui(); toast('好感度提升'); openPanel('char', id); } };
  acts.append(gift);
  const back = el('button','btn ghost','返回队伍');
  back.onclick = ()=> openPanel('party');
  acts.append(up, asc, back);
  right.appendChild(acts);
  wrap.append(left, right);
  panel.appendChild(wrap);
}


// ── 存档导入导出 ──────────────────────────────────
function panelSave(panel, mode){
  panel.innerHTML = '';
  head(panel, mode === 'export' ? '导出存档' : '导入存档',
    mode === 'export' ? '复制下面这串文本，换设备时导入即可。' : '把之前导出的文本粘进来，点导入会覆盖当前进度。');
  const ta = document.createElement('textarea');
  ta.style.cssText = 'width:100%;height:160px;border-radius:12px;background:#0d1a2c;color:#dbe7f8;border:1px solid rgba(140,180,235,.25);padding:10px;font-size:11px;line-height:1.5';
  ta.value = mode === 'export' ? JSON.stringify(state) : '';
  panel.appendChild(ta);
  const row = el('div','row'); row.style.marginTop = '10px'; row.style.gap = '8px';
  if(mode === 'export'){
    const copy = el('button','btn','复制');
    copy.onclick = async ()=>{
      try{ await navigator.clipboard.writeText(ta.value); toast('已复制存档'); }
      catch(e){ ta.select(); document.execCommand?.('copy'); toast('已选中，请手动复制'); }
    };
    row.appendChild(copy);
  } else {
    const load = el('button','btn','导入并重启');
    load.onclick = ()=>{
      try{
        const data = JSON.parse(ta.value);
        if(!data || !data.chars) throw new Error('格式不对');
        store.set(SAVE_KEY, data);
        toast('导入成功，正在重启');
        setTimeout(()=>location.reload(), 600);
      }catch(e){ toast('导入失败：' + e.message); }
    };
    row.appendChild(load);
  }
  const back = el('button','btn ghost','返回设置');
  back.onclick = ()=> openPanel('menu');
  row.appendChild(back);
  panel.appendChild(row);
}


// ── 每日委托 ──────────────────────────────────────
function panelDaily(panel){
  panel.innerHTML = '';
  refreshDaily();
  head(panel, '每日委托', `${todayKey()} · 每天 0 点刷新，做完记得领奖`);
  const grid = el('div','grid'); grid.style.gap = '10px';
  for(const t of state.daily.tasks){
    const card = el('div','card');
    card.innerHTML = `
      <div class="row spread"><div class="nm">${t.text}</div>
        <span class="tag">${t.claimed ? '已领取' : (t.got||0) + '/' + t.need}</span></div>
      <div class="bar" style="margin-top:8px"><i style="width:${Math.round((t.got||0)/t.need*100)}%"></i></div>
      <div class="mini" style="margin-top:6px">奖励 ${awardText(t.reward)}</div>`;
    const b = el('button','btn', t.claimed ? '已完成' : '领取奖励');
    b.style.marginTop = '8px';
    b.disabled = t.claimed || (t.got||0) < t.need;
    b.onclick = ()=>{
      const r = claimDaily(t.id);
      if(r){ sfx.chest(); toast('领取成功　' + awardText(r), 2200); openPanel('daily'); updateHUD(); }
    };
    card.appendChild(b);
    grid.appendChild(card);
  }
  panel.appendChild(grid);
}

// ── 成就 ─────────────────────────────────────────
function panelAch(panel){
  panel.innerHTML = '';
  checkAchievements();
  const got = ACHIEVEMENTS.filter(a=> state.ach[a.id]).length;
  head(panel, '成就', `已解锁 ${got}/${ACHIEVEMENTS.length}`);
  const grid = el('div','grid cards');
  for(const a of ACHIEVEMENTS){
    const done = !!state.ach[a.id];
    const card = el('div','card' + (done ? ' s5' : ''));
    card.innerHTML = `
      <div class="nm" style="color:${done ? '#ffe0a3' : '#93a7c4'}">${done ? '✦ ' : '· '}${a.name}</div>
      <div class="mini" style="margin-top:4px">${a.desc}</div>`;
    grid.appendChild(card);
  }
  panel.appendChild(grid);
}


// ── 深渊回廊（无尽波次）─────────────────────────────
function panelTrial(panel){
  panel.innerHTML = '';
  const on = !!G?.trial?.active;
  head(panel, '深渊回廊', on ? `进行中 · 第 ${G.trial.wave} 波` : '进去就别想着退，退了奖励照拿');
  const card = el('div','card');
  card.innerHTML = `
    <div class="stat"><span>最高波次</span><b>${state.trial.best}</b></div>
    <div class="stat"><span>进入次数</span><b>${state.trial.runs}</b></div>
    <div class="mini" style="margin-top:8px;line-height:1.8">
      每波敌人更强，清空当波即结算原石与摩拉。<br>
      队伍全灭会直接退出回廊，奖励保留。
    </div>`;
  panel.appendChild(card);
  const row = el('div','row'); row.style.marginTop='12px'; row.style.gap='10px';
  const b = el('button','btn', on ? '离开回廊' : '进入回廊');
  b.onclick = ()=>{
    if(on) G.endTrial?.(); else G.startTrial?.();
    closePanel(); updateHUD();
  };
  const back = el('button','btn ghost','返回设置');
  back.onclick = ()=> openPanel('menu');
  row.append(b, back);
  panel.appendChild(row);
}


// ── 新手引导清单 ─────────────────────────────────
function panelGuide(panel){
  panel.innerHTML = '';
  const t = state.flags.tut || {};
  const items = [
    ['move',  '用 WASD / 摇杆移动'],
    ['attack','普通攻击（J / 点击画面）'],
    ['skill', '元素战技（K / E）'],
    ['burst', '元素爆发（L / Q，能量满时）'],
    ['heavy', '重击（H / 重按钮，消耗体力）'],
    ['talk',  '和 NPC 对话（F）'],
    ['gacha', '祈愿一次（G）'],
    ['totem', '点亮一座方碑'],
    ['chest', '打开一个宝箱'],
  ];
  const done = items.filter(([k])=> t[k]).length;
  head(panel, '新手引导', `${done}/${items.length} 已掌握`);
  const grid = el('div','grid'); grid.style.gap='8px';
  for(const [k, label] of items){
    const row = el('div','card');
    row.innerHTML = `<div class="row spread"><span>${t[k] ? '✓' : '○'} ${label}</span>
      <span class="tag">${t[k] ? '已掌握' : '待尝试'}</span></div>`;
    grid.appendChild(row);
  }
  panel.appendChild(grid);
  const replay = el('button','btn ghost','重新播放新手教程');
  replay.style.marginTop = '10px';
  replay.onclick = ()=>{
    state.flags.tutStep = 0; state.flags.tut = {};
    save();
    closePanel();
    toast('教程已重置：跟着顶部提示走一遍', 2400);
  };
  panel.appendChild(replay);
  const tip = el('div','mini','提示：拖动画面可以转视角；移动时视角会自动回到背后。');
  tip.style.cssText = 'margin-top:10px;color:#c8d8ee';
  panel.appendChild(tip);
}


// ── 支线目标 ──────────────────────────────────────
function panelSide(panel){
  panel.innerHTML = '';
  const ch = state.chapter;
  head(panel, `支线目标 · 第 ${ch} 章`, '在本章完成，随时领奖，不占主线进度');
  const grid = el('div','grid'); grid.style.gap = '10px';
  for(const g of SIDE_GOALS){
    const val = Math.min(sideValue(g), g.need);
    const done = sideDone(g), claimed = sideClaimed(ch, g.id);
    const card = el('div','card' + (done ? ' s4' : ''));
    card.innerHTML = `
      <div class="row spread"><div class="nm">${g.name}</div>
        <span class="tag">${claimed ? '已领取' : val + '/' + g.need}</span></div>
      <div class="mini" style="margin-top:4px">${g.desc}　奖励 ${awardText(g.reward)}</div>
      <div class="bar" style="margin-top:8px"><i style="width:${Math.round(val/g.need*100)}%"></i></div>`;
    const b = el('button','btn', claimed ? '已领取' : done ? '领取奖励' : '未完成');
    b.style.marginTop = '8px'; b.disabled = claimed || !done;
    b.onclick = ()=>{
      const r = claimSide(g);
      if(r){ sfx.chest(); toast('领取成功　' + awardText(r), 2200); openPanel('side'); updateHUD(); }
    };
    card.appendChild(b);
    grid.appendChild(card);
  }
  panel.appendChild(grid);
}


// ── 首领回忆（重打任意章节首领）────────────────────
function panelRecall(panel){
  panel.innerHTML = '';
  head(panel, '首领回忆', '重打任意章节的首领，每次胜利 💎80 🪙600（不影响主线进度）');
  const grid = el('div','grid'); grid.style.gap = '8px';
  for(const c of Object.values(CHAPTERS)){
    const unlocked = (state.chains[c.id]?.index || 0) > 0 || c.id === 1;
    const card = el('div','card');
    card.innerHTML = `<div class="row spread"><div class="nm">${c.boss.name}</div>
      <span class="tag">${ELEMENTS[c.boss.elem]?.name || ''} · 第 ${c.id} 章</span></div>
      <div class="mini" style="margin-top:4px">${c.name}${unlocked ? '' : ' · 尚未抵达'}</div>`;
    const b = el('button','btn ghost', unlocked ? '挑战' : '未解锁');
    b.style.marginTop = '8px'; b.disabled = !unlocked;
    b.onclick = ()=>{ closePanel(); G.startRecall?.(c.id); };
    card.appendChild(b);
    grid.appendChild(card);
  }
  panel.appendChild(grid);
}


// ── 资料馆：敌人 / 宝箱 / 祈愿 / 反应 ────────────────
function panelCodex(panel){
  panel.innerHTML = '';
  head(panel, '资料馆', '数值与概率都来自游戏内真实配置');
  const tabs = el('div','tabs');
  const body = el('div');
  const views = {
    敌人(){ 
      return Object.entries(ENEMIES).map(([k,e])=>{
        const drop = e.boss ? '摩拉+晶核×5' : '摩拉 · 22% 阅历 · 8% 晶核';
        return `<div class="stat"><span>${e.name} <span class="tag">${ELEMENTS[e.elem]?.name||'无'}</span></span>
          <b>HP ${e.hp} · ATK ${e.atk}</b></div>
          <div class="mini" style="margin:-2px 0 6px 2px;color:#8fa6c6">掉落：${drop}</div>`;
      }).join('');
    },
    宝箱(){
      return Object.entries(CHEST_TABLE).map(([k,c])=>`<div class="stat"><span>${c.name}</span>
        <b>💎${c.primogems} 🪙${c.mora} 📖${c.books}</b></div>`).join('');
    },
    周目(){
      const ng = state.ng || 0;
      return `<div class="stat"><span>当前周目</span><b>${ng + 1} 周目 · ${titleOf()}</b></div>
        <div class="stat"><span>敌人强度</span><b>+${ng * 25}% 血量与攻击</b></div>
        <div class="stat"><span>摩拉掉落</span><b>×${(1 + ng * 0.5).toFixed(1)}</b></div>
        <div class="mini" style="margin-top:10px;line-height:1.9;color:#c8d8ee">
          <b style="color:#ffe9bd">会重置</b>：章节进度、任务、宝箱与方碑、机关门、秘境与回忆记录<br>
          <b style="color:#ffe9bd">会保留</b>：角色等级/突破/天赋/好感、武器与精炼、原石摩拉阅历晶核、成就、回廊最高波次、游玩时长
        </div>`;
    },
    手感(){
      return `<div class="stat"><span>轻击顿帧</span><b>32 ms（0.28× 时间流速）</b></div>
        <div class="stat"><span>暴击顿帧</span><b>55 ms</b></div>
        <div class="stat"><span>爆发顿帧</span><b>90 ms + 屏震 7</b></div>
        <div class="stat"><span>屏震</span><b>轻击 2.6 / 暴击 5 / 护盾破 4 / 爆发 7</b></div>
        <div class="stat"><span>暴击镜头</span><b>0.22 秒内轻微推近 8%</b></div>
        <div class="stat"><span>受击闪白</span><b>160 ms</b></div>
        <div class="stat"><span>音效音高</span><b>每次 ±8% 微扰</b></div>`;
    },
    机制(){
      return `<div class="stat"><span>护盾上限</span><b>60% 生命（岩壁 +50%，结晶碎片 +7%/次）</b></div>
        <div class="stat"><span>护盾减伤</span><b>受到的伤害 ×0.45</b></div>
        <div class="stat"><span>闪避无敌帧</span><b>0.28 秒</b></div>
        <div class="stat"><span>重击体力</span><b>32 点（上限 100）</b></div>
        <div class="stat"><span>冲刺消耗</span><b>26/秒</b></div>
        <div class="stat"><span>失衡</span><b>战技/重击累积，满值眩晕 2.4s</b></div>`;
    },
    祈愿(){
      return `<div class="stat"><span>五星基础概率</span><b>0.6%</b></div>
        <div class="stat"><span>软保底</span><b>第 74 抽起递增</b></div>
        <div class="stat"><span>硬保底</span><b>90 抽必出</b></div>
        <div class="stat"><span>四星保底</span><b>10 抽内必出</b></div>
        <div class="stat"><span>限定池</span><b>50% UP，歪了下次必中</b></div>
        <div class="stat"><span>单抽消耗</span><b>120 原石</b></div>`;
    },
    反应(){
      const seen = new Set();
      const rows = REACTIONS.filter(r=>{ const k = r.name; if(seen.has(k)) return false; seen.add(k); return true; })
        .map(r=>{
          const known = !!state.reactionsSeen[r.name];
          const recipe = `${ELEMENTS[r.a]?.name || '?'} + ${ELEMENTS[r.b]?.name || '?'}`;
          return `<div class="stat"><span>${known ? r.name : '？？？'}<span class="mini" style="color:#7d92b0"> ${recipe}</span></span>
            <b>${known ? '×' + r.mult : '未发现'}</b></div>`;
        }).join('');
      const n = Object.keys(state.reactionsSeen).length;
      return rows + `<div class="mini" style="margin-top:8px;color:#8fa6c6">已发现 ${n} 种反应，首次触发各奖励 💎20</div>
        <div class="mini" style="margin-top:10px">召唤练习假人：</div>
        <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">
          ${[['hydro','pyro','蒸发'],['cryo','pyro','融化'],['cryo','electro','超导'],['electro','hydro','感电'],['pyro','electro','超载'],['dendro','hydro','绽放']]
            .map(([a,b,n])=>`<button class="btn ghost" data-practice="${a},${b}" style="padding:5px 10px;font-size:11px">${n}</button>`).join('')}
        </div>`;
    },
  };
  let cur = '敌人';
  const render = ()=>{
    body.innerHTML = `<div class="card" style="line-height:2">${views[cur]()}</div>`;
  };
  for(const k of Object.keys(views)){
    const t = el('div','tab' + (k===cur?' on':''), k);
    t.onclick = ()=>{ cur = k; [...tabs.children].forEach(x=>x.classList.toggle('on', x===t)); render(); sfx.ui(); };
    tabs.appendChild(t);
  }
  panel.appendChild(tabs);
  panel.appendChild(body);
  render();
  panel.addEventListener('click', (e)=>{
    const btn = e.target && e.target.closest && e.target.closest('[data-practice]');
    if(btn){
      const pair = btn.getAttribute('data-practice').split(',');
      closePanel();
      G?.spawnPractice?.(pair);
    }
  });
}
