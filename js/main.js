// ── 主循环：场景 / 输入 / 相机 / 互动 ─────────────────────────────
import { World, T, CHAPTER_MAP } from './world.js';
import { Combat } from './combat.js';
import { CHARS, CHAR_BY_ID, ELEMENTS, CHEST_TABLE, WEAPONS } from './data.js';
import { CHAPTERS } from './chapters.js';
import { sfx, unlockAudio, setAmbient } from './audio.js';
import { state, load, save, newState, setActive, activeId, activeDef, statsOf, grant, titleOf, SAVE_KEY, LEGACY_KEYS, consBonus,
         hpOf, setHp, noteProgress, awardText, partyIds, curQuest, syncQuest as S_sync,
         resonance, resonanceBonus, addWeapon } from './state.js';
import { initUI, updateHUD, openPanel, closePanel, isPanelOpen, showResults, showDialogue, dialogueOpen } from './ui.js';
import { clamp, dist, lerp, toast, rnd, fmt, isTouch, $, haptic } from './util.js';

// 老浏览器 roundRect 兜底
if(typeof CanvasRenderingContext2D !== 'undefined' && !CanvasRenderingContext2D.prototype.roundRect){
  CanvasRenderingContext2D.prototype.roundRect = function(x,y,w,h,r){
    r = Math.min(typeof r === 'number' ? r : 0, w/2, h/2);
    this.moveTo(x+r,y); this.arcTo(x+w,y,x+w,y+h,r); this.arcTo(x+w,y+h,x,y+h,r);
    this.arcTo(x,y+h,x,y,r); this.arcTo(x,y,x+w,y,r); this.closePath(); return this;
  };
}

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
let W = 0, H = 0, DPR = Math.min(2, window.devicePixelRatio || 1);

let world, combat;
const cam = { x: 0, y: 0 };
let camYaw = 0;                 // 相机方位角：拖动旋转，移动时自动回正
let camZoom = 1;                // 2D 缩放
let camPitch = 0.42;            // 3D 俯仰
const ROT_SPEED = 5.2;          // 回正速度（弧度/秒）
const player = { x: 0, y: 0, r: 13, face: 0, speed: 214, stamina: 100, dashT: 0, dashX: 0, dashY: 0, atkCd: 0, moving: false, anim: 0 };
const keys = new Set();
let started = false, bossSpawned = false, lastSave = 0, hudT = 0, miniT = 0, promptPoi = null;
const particles = [];
const weatherP = [];
let lightning = 0;
const ghosts = [];
const ripples = [];
let lastLocName = '';
let idleT = 0;
let lastDragAt = 0;
const stuck = { t:0, x:0, y:0 };
let fpsAvg = 60, fpsT = 0, autoQ = false;
const trial = { active:false, wave:0, gap:0, back:{ x:0, y:0 } };
const chamber = { active:false, stage:0, back:{ x:0, y:0 } };

function resize(){
  W = window.innerWidth; H = window.innerHeight;
  try{ refreshStickTuning(); }catch(e){}
  const q = (state.settings && state.settings.quality) || 'high';
  const cap = q === 'low' ? 1 : q === 'mid' ? 1.5 : 2;
  DPR = Math.min(cap, window.devicePixelRatio || 1);
  canvas.width = Math.floor(W*DPR); canvas.height = Math.floor(H*DPR);
  canvas.style.width = W+'px'; canvas.style.height = H+'px';
  if(view3d) view3d.resize();
  ctx.setTransform(DPR,0,0,DPR,0,0);
}
window.addEventListener('resize', resize);

// ── 横屏优先 ─────────────────────────────────────
let allowPortrait = false;
try{ allowPortrait = sessionStorage.getItem('pe.allowPortrait') === '1'; }catch(e){}
function isPortrait(){ return window.innerHeight > window.innerWidth * 1.02; }
function checkOrient(){
  document.body.classList.toggle('portrait', isTouch && isPortrait() && !allowPortrait);
  resize();
}
window.addEventListener('orientationchange', ()=> setTimeout(checkOrient, 80));
function tryLandscape(){
  const el = document.documentElement;
  const hint = document.getElementById('landscapeHint');
  const go = (ok)=>{
    if(!ok && hint) hint.textContent = '这个浏览器不让网页强制转向：请把手机横过来，会自动切换。';
    if(typeof screen !== 'undefined' && screen.orientation && screen.orientation.lock){
      screen.orientation.lock('landscape').then(()=>{ if(hint) hint.textContent = ''; }).catch(()=>{});
    }
    checkOrient();
  };
  if(el.requestFullscreen){
    el.requestFullscreen().then(()=>go(true)).catch(()=>go(false));
  } else go(false);
}

// ── 初始化 ───────────────────────────────────────
let view3d = null, ThreeViewClass = null, mode3d = false;
function wantedMode(){
  try{
    const q = new URLSearchParams(location.search).get('mode');
    if(q === '3d' || q === '2d') return q;
    return localStorage.getItem('pe.mode') === '3d' ? '3d' : '2d';
  }catch(e){ return '2d'; }
}
function fallbackTo2D(msg){
  if(!mode3d && !view3d) return;
  mode3d = false;
  try{ view3d?.dispose?.(); }catch(e){}
  view3d = null;
  try{ localStorage.setItem('pe.mode','2d'); }catch(e){}
  document.body.classList.remove('mode3d');
  const c3 = document.getElementById('game3d');
  if(c3) c3.style.display = 'none';
  canvas.style.display = 'block';
  toast(msg || '3D 不可用，已切回 2D', 3000);
}

async function init3D(){
  if(wantedMode() !== '3d') return false;
  try{
    const mod = await import('./three-view.js');
    ThreeViewClass = mod.ThreeView;
    if(!ThreeViewClass.available()){ toast('这台设备没有 WebGL，回到 2D 模式', 2600); return false; }
    const c = document.createElement('canvas');
    c.id = 'game3d';
    c.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none';
    canvas.parentNode.insertBefore(c, canvas);
    canvas.style.display = 'none';
    view3d = new ThreeViewClass(c, world);
    bindInput(c);
    c.addEventListener('webglcontextlost', ()=>{ fallbackTo2D('显卡上下文丢失，已切回 2D'); }, false);
    mode3d = true;
    document.body.classList.add('mode3d');
    return true;
  }catch(err){
    window.__dsh3dError = String(err && err.message || err);
    console.warn('3D 初始化失败，回退 2D', err);
    toast('3D 初始化失败，已回到 2D 模式', 2600);
    view3d = null; mode3d = false;
    return false;
  }
}

function applyContrast(){
  document.body.classList.toggle('hc', state.settings?.contrast === 'high');
}

function applyFontSize(){
  const fs = state.settings?.fontSize || 'm';
  document.body.classList.remove('fs-s','fs-m','fs-l');
  document.body.classList.add('fs-' + fs);
}

function hideBoot(){
  const b = document.getElementById('boot');
  if(b && !b.classList.contains('gone')){
    b.classList.add('gone');
    setTimeout(()=> b.remove(), 400);
  }
}

// 只要有真实触摸发生，就认定为触屏设备（部分 WebView 的 matchMedia 不可靠）
function ensureTouchMode(){
  if(document.body.classList.contains('touch')) return;
  document.body.classList.add('touch');
  const st = document.getElementById('stick');
  if(st) st.style.display = 'grid';
}
window.addEventListener('touchstart', ensureTouchMode, { passive: true, once: true });

function boot(){
  resize();
  const had = load();
  buildWorld(state.chapter || 1, true);
  // 玩家位置
  const camp = world.pois.find(p=>p.type==='camp');
  const cx = (camp.tx+0.5)*world.ts, cy = (camp.ty+0.5)*world.ts + 60;
  if(state.pos && state.pos.x > 0 && state.pos.y > 0 && !world.blockedPx(state.pos.x, state.pos.y)){
    player.x = state.pos.x; player.y = state.pos.y;
  } else { player.x = cx; player.y = cy; }
  cam.x = player.x; cam.y = player.y;

  const game = {
    get world(){ return world }, get combat(){ return combat }, player,
    onSwitch: (i)=>{
      const now = performance.now();
      if(now - (window.__lastSwitchAt || 0) < 320) return;   // 防连点误切
      window.__lastSwitchAt = now;
      if(!setActive(i)) return;
      updateHUD(); sfx.switchChar();
      const def2 = activeDef();
      combat.ring(player.x, player.y, 92, ELEMENTS[def2.elem].color, 0.32);
      const near = combat.targetNear(player.x, player.y, 150);
      if(near) combat.hitEnemy(near, { atk: statsOf(activeId()).atk, mult: 0.55, elem: def2.elem });
      toast('切换：'+CHAR_BY_ID[activeId()].name, 900);
    },
    onAttack: ()=> doAttack(),
    onSkill:  ()=> doSkill(),
    onDodge:  ()=> doDodge(),
    onHeavy:  ()=> doHeavy(),
    onBurst:  ()=> doBurst(),
    onInteract: ()=> interact(),
    teleport: (wp)=>{ player.x = (wp.tx+0.5)*world.ts; player.y = (wp.ty+0.5)*world.ts + 24; healAll(); },
    switchChapter,
    startTrial, endTrial, startRecall,
    applyGuardFood: ()=>{ combat.playerShield = Math.min(0.6, (combat.playerShield || 0) + 0.3); },
    spawnPractice: (pair)=>{
      const [a, b] = Array.isArray(pair) ? pair : ['hydro', 'pyro'];
      combat.spawnDummy(a, player.x - 70, player.y + 10);
      combat.spawnDummy(b, player.x + 70, player.y + 10);
      toast(`练习假人已就位：先 ${ELEMENTS[b].name} 再 ${ELEMENTS[a].name} 试试`, 3200);
    },
    get trial(){ return trial; },
    get chapter(){ return state.chapter },
  };
  combat.onBossDead = ()=>{
    view3d?.refreshPois?.();
    if(!combat.recallMode && state.chapter === 10) setTimeout(()=>{ if(!state.flags.ending) showEnding(); }, 1400);
  };
  combat.onPartyWipe = ()=>{ if(trial.active) endTrial(); };
  combat.onPhase2 = (b)=> cinematic('第 二 阶 段', (b?.name || '首领') + ' · 形态变化');
  game.state = state;            // 方便控制台调试 / 自动化验收
  game.getCam = ()=> ({ yaw: camYaw, pitch: camPitch, zoom: camZoom });
  game.getPrompt = ()=> promptPoi ? { type: promptPoi.type, npc: promptPoi.npc || null, id: promptPoi.id || null } : null;
  game.get3dInfo = ()=> ({
    wanted: wantedMode(), active: mode3d, healthy: view3d ? view3d.isHealthy() : null,
    hasWebGL: (()=>{ try{ const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); }catch(e){ return false; } })(),
    error: window.__dsh3dError || null,
  });
  game.firstFrameAt = null;
  game.save = save;
  window.__game = game;
  initUI(game);
  updateHUD();
  init3D().then(ok => { if(ok) toast('3D 模式已开启 · 拖动画面转视角', 2600); });
  requestAnimationFrame(loop);
  // 首次进入提示
  if(window.__dshSwUpdated) setTimeout(()=> toast('已有新版本，刷新页面即可用上', 3200), 2200);
  if(!state.flags.gestureTips){
    const tp = document.getElementById('tips');
    if(tp){
      tp.classList.remove('hidden');
      const ok = document.getElementById('tipsOk');
      const close = ()=>{ tp.classList.add('hidden'); state.flags.gestureTips = true; save(); };
      if(ok) ok.onclick = close;
      tp.onclick = (e)=>{ if(e.target === tp) close(); };
    }
  }
  if(!state.flags.introSeen){
    state.flags.introSeen = true; save();
    setTimeout(()=>toast('WASD 移动 · J 攻击 · K 战技 · L 爆发 · F 互动', 4200), 700);
  }
  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) persist(); });
  window.addEventListener('beforeunload', persist);
}

function buildWorld(chapter, keepPos){
  const cfg = CHAPTER_MAP[chapter] || CHAPTER_MAP[1];
  world = new World(cfg.seed, cfg.theme, chapter);
  const ws = state.worlds[chapter] || (state.worlds[chapter] = { opened:[], totems:[], bossDead:false });
  state.world = ws;
  for(const p of world.pois){
    if(p.type === 'chest') p.opened = ws.opened.includes(p.id);
    if(p.type === 'totem') p.lit = ws.totems.includes(p.id);
    if(p.type === 'boss')  p.dead = ws.bossDead;
    if(p.type === 'gate')  p.open = !!ws.gateOpen;
  }
  combat = new Combat(world);
  for(const poi of world.pois){
    if(poi.type === 'prop' && !poi.broken) combat.spawnProp(poi);
  }
  const camp = world.pois.find(p=>p.type==='camp');
  const cx = (camp.tx+0.5)*world.ts, cy = (camp.ty+0.5)*world.ts + 60;
  combat.spawnPoint = { x: cx, y: cy };
  bossSpawned = !!ws.bossDead;
  if(!keepPos){
    player.x = cx; player.y = cy;
    cam.x = cx; cam.y = cy;
    lastLocName = '';
  }
}

function switchChapter(n){
  if(n === state.chapter) return;
  closePanel();
  state.worlds[state.chapter] = state.world;
  state.chapter = n;
  state.flags = state.flags || {};
  save();
  state.chapterStart = state.chapterStart || {};
  state.chapterStart[n] = Date.now();
  buildWorld(n, false);
  try{ setAmbient(world.theme); }catch(e){}
  if(mode3d && ThreeViewClass && view3d){
    try{
      view3d.dispose();
      view3d = new ThreeViewClass(document.getElementById('game3d'), world);
    }catch(err){ console.warn('3D 重建失败', err); }
  }
  S_sync();
  persist();
  updateHUD();
  toast('抵达 ' + (CHAPTER_MAP[n]?.name || ''), 2200);
}

function startTrial(){
  if(trial.active) return;
  const boss = world.pois.find(p=>p.type==='boss');
  trial.back = { x: player.x, y: player.y };
  trial.active = true; trial.wave = 0; trial.gap = 1.2;
  if(boss){
    player.x = (boss.tx+0.5)*world.ts;
    player.y = (boss.ty+0.5)*world.ts + 220;
  }
  state.trial.runs++;
  combat.reset();
  toast('深渊回廊：坚持到最后的波次', 2600);
  updateHUD();
}

function startRecall(ch){
  if(trial.active || chamber.active) { toast('先结束当前挑战', 1600); return; }
  if(combat.enemies.some(e=>e.boss && !e.dead)){ toast('首领还在场上', 1600); return; }
  const cfg = CHAPTERS[ch];
  const at = world.pois.find(p=>p.type==='boss');
  if(!at) return;
  player.x = (at.tx+0.5)*world.ts;
  player.y = (at.ty+0.5)*world.ts + 220;
  const b = combat.spawnBoss(at, cfg.boss, ch);
  if(b){ b.name = '回忆 · ' + cfg.boss.name; combat.recallMode = true; sfx.boss(); toast(`回忆战：${cfg.boss.name}`, 2400); }
}

function startChamber(){
  if(chamber.active || state.world.chamberCleared) return;
  const boss = world.pois.find(p=>p.type==='boss');
  chamber.back = { x: player.x, y: player.y };
  chamber.active = true; chamber.stage = 1;
  if(boss){ player.x = (boss.tx+0.5)*world.ts; player.y = (boss.ty+0.5)*world.ts + 200; }
  combat.reset();
  const types = ['golem','shaman','golem'];
  types.forEach((t, i)=>{
    const a = (i/types.length)*Math.PI*2;
    const e = combat.spawnEnemy(t, player.x + Math.cos(a)*120, player.y + Math.sin(a)*120);
    if(e){ e.maxHp = Math.round(e.maxHp*1.6); e.hp = e.maxHp; e.atk = Math.round(e.atk*1.2); e.elite = true; }
  });
  toast('秘境开启：击破守卫', 2600);
  updateHUD();
}

function chamberTick(){
  if(!chamber.active) return;
  if(combat.enemies.some(e=>!e.dead && !e.prop)) return;
  if(chamber.stage === 1){
    // 守卫清空 → 幻影首领
    chamber.stage = 2;
    const ghost = combat.spawnEnemy('boss', player.x + 90, player.y + 40, null);
    if(ghost){
      ghost.name = '秘境幻影';
      ghost.maxHp = Math.round(ghost.maxHp * 0.55);
      ghost.hp = ghost.maxHp;
      ghost.atk = Math.round(ghost.atk * 0.9);
      sfx.boss();
      toast('秘境幻影现身！', 2600);
    }
    updateHUD();
    return;
  }
  chamber.active = false; chamber.stage = 0;
  state.world.chamberCleared = true;
  grant({ primogems: 320, mora: 3000, books: 8 });
  const pool = WEAPONS.filter(w=>w.rarity>=4);
  const drop = pool[Math.floor(Math.random()*pool.length)];
  const isNew = addWeapon(drop.id);
  toast(`秘境通关　💎320 🪙3000 📖8　${isNew ? '获得武器：'+drop.name : '武器重复：'+drop.name}`, 3600);
  player.x = chamber.back.x; player.y = chamber.back.y;
  combat.reset();
  save(); updateHUD();
}

function endTrial(){
  if(!trial.active) return;
  trial.active = false;
  player.x = trial.back.x; player.y = trial.back.y;
  combat.reset();
  toast(`离开回廊 · 最高 ${state.trial.best} 波`, 2400);
  save(); updateHUD();
}

function showChapterSummary(ch){
  if(document.getElementById('chsum')) return;
  const cfg = CHAPTERS[ch] || CHAPTERS[1];
  const c = state.counters[ch] || { kill:0, chest:0, totem:0, boss:0 };
  const start = (state.chapterStart && state.chapterStart[ch]) || Date.now();
  const mins = Math.max(1, Math.round((Date.now() - start) / 60000));
  const w = document.createElement('div');
  w.id = 'chsum'; w.className = 'endwrap';
  w.innerHTML = `
    <div>
      <div class="etitle">${cfg.name}</div>
      <div class="esub">幕 终 · 第 ${ch} 章结算</div>
      <div class="ecard" style="margin-top:18px">
        <span>用时</span><b>${mins} 分钟</b>
        <span>击败</span><b>${c.kill}</b>
        <span>宝箱</span><b>${c.chest}</b>
        <span>方碑</span><b>${c.totem}</b>
        <span>首领</span><b>${c.boss ? '已击破' : '—'}</b>
        <span>主线</span><b>${cfg.quests.length} 幕全清</b>
      </div>
      <div class="mini" style="margin-top:12px;color:#8fa6c6">进度已自动保存，可在设置里导出存档</div>
      <div class="enter" id="chsumClose">继续</div>
    </div>`;
  document.getElementById('app').appendChild(w);
  sfx.wish(4);
  w.querySelector('#chsumClose').onclick = ()=> w.remove();
}

function showEnding(){
  if(document.getElementById('endwrap')) return;
  const w = document.createElement('div');
  w.id = 'endwrap'; w.className = 'endwrap';
  const total = Object.keys(state.chains).length;
  w.innerHTML = `
    <div>
      <div class="etitle">风 还 在</div>
      <div class="esub">P R I M A L &nbsp; E C H O &nbsp;·&nbsp; 全 剧 终 &nbsp;·&nbsp; ${titleOf()}</div>
      <div class="elines">
        ${state.ng > 0
          ? '第二次走进环里，你认得每一块石头。<br>它们也认得你——所以才更用力地试探你。<br>回响者，这一次你留下了什么？'
          : '十座碑，十颗钉子。<br>你把它们一颗颗钉回去，风就没有停。<br>回响者，这个名字以后会有别人来听。'}
      </div>
      <div class="ecard">
        <span>章节</span><b>${total} / 10</b>
        <span>击败敌人</span><b>${state.stats.kills}</b>
        <span>开启宝箱</span><b>${state.stats.chests}</b>
        <span>祈愿次数</span><b>${state.stats.wishes}</b>
        <span>元素反应</span><b>${state.stats.reactions || 0}</b>
        <span>深渊回廊</span><b>第 ${state.trial.best} 波</b>
      </div>
      <div class="mini" style="margin-top:14px;color:#8fa6c6">进度已自动保存；设置里可导出存档，也能重开新旅程</div>
      <div class="enter" id="btnEndingClose">回到风里</div>
      <div class="stayportrait" id="btnNgPlus" style="margin-top:12px">开启二周目（敌人更强，保留角色与武器）</div>
    </div>`;
  document.getElementById('app').appendChild(w);
  sfx.levelup();
  setTimeout(()=>sfx.wish(5), 700);
  state.flags.ending = true; save();
  w.querySelector('#btnEndingClose').onclick = ()=> w.remove();
  const ngBtn = w.querySelector('#btnNgPlus');
  if(ngBtn) ngBtn.onclick = ()=>{
    state.ng = (state.ng || 0) + 1;
    grant({ primogems: 2000, mora: 12000, books: 20 });
    for(const id of Object.keys(state.chains)) state.chains[id] = { index: 0, progress: {} };
    for(const id of Object.keys(state.worlds)) state.worlds[id] = { opened: [], totems: [], bossDead: false };
    state.counters = { 1:{kill:0,totem:0,chest:0,boss:0,talk:{}}, 2:{kill:0,totem:0,chest:0,boss:0,talk:{}}, 3:{kill:0,totem:0,chest:0,boss:0,talk:{} } };
    for(const ch of [4,5,6,7,8,9,10]) state.counters[ch] = { kill:0, totem:0, chest:0, boss:0, talk:{} };
    state.flags.actEnd = {}; state.flags.ending = false;
    state.chapter = 1;
    save();
    w.remove();
    toast('二周目开启：💎2000 🪙12000 📖20', 3200);
    setTimeout(()=> location.reload(), 900);
  };
}

function trialTick(dt){
  if(!trial.active) return;
  const alive = combat.enemies.some(e=>!e.dead);
  if(alive){ trial.gap = 1.6; return; }
  trial.gap -= dt;
  if(trial.gap > 0) return;
  trial.wave++;
  if(trial.wave > state.trial.best){ state.trial.best = trial.wave; }
  const pool = ['wanderer','archer','slime_pyro','slime_hydro','hound','golem','shaman'];
  const boost = state.flags.ending ? 1.35 : 1;
  const n = 2 + Math.min(6, Math.floor(trial.wave/2));
  const r = 150 + trial.wave*6;
  for(let i=0;i<n;i++){
    const a = (i/n)*Math.PI*2 + Math.random();
    const type = pool[(trial.wave + i) % pool.length];
    const e = combat.spawnEnemy(type, player.x + Math.cos(a)*r, player.y + Math.sin(a)*r);
    if(e){
      const mul = (1 + trial.wave*0.12) * boost;
      e.maxHp = Math.round(e.maxHp*mul); e.hp = e.maxHp;
      e.atk = Math.round(e.atk*(1 + trial.wave*0.06) * boost);
    }
  }
  const rw = state.flags.ending ? 1.5 : 1;
  grant({ primogems: Math.round((30 + trial.wave*10)*rw), mora: Math.round((200 + trial.wave*80)*rw), books: trial.wave % 3 === 0 ? 1 : 0 });
  toast(`第 ${trial.wave} 波`, 1400);
  trial.gap = 2.2;
  updateHUD();
}

function persist(){
  state.pos = { x: player.x, y: player.y };
  save();
}

function healAll(){
  for(const id of Object.keys(state.chars)) if(state.chars[id].owned) setHp(id, 1);
  combat.energy = {};
  toast('队伍已完全治愈');
  updateHUD();
}

// ── 输入 ─────────────────────────────────────────
const KEYMAP = { KeyJ:'attack', KeyK:'skill', KeyL:'burst', KeyF:'interact', KeyE:'skill', KeyQ:'burst',
  KeyC:'party', KeyG:'wish', KeyB:'bag', KeyM:'map', Escape:'menu', KeyI:'bag' };

window.addEventListener('keydown', e=>{
  if(e.repeat) return;
  const k = e.code;
  if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(k)) e.preventDefault();
  keys.add(k);
  if(k === 'Space' && started && !isPanelOpen()){ doDodge(); return; }
  if(k === 'KeyH' && started && !isPanelOpen()){ doHeavy(); return; }
  if(k === 'Digit1' || k === 'Digit2' || k === 'Digit3' || k === 'Digit4'){
    const i = Number(k.slice(-1)) - 1; setActive(i); updateHUD(); return;
  }
  const act = KEYMAP[k];
  if(!act) return;
  if(dialogueOpen()) return;
  if(isPanelOpen()){ if(k === 'Escape') closePanel(); return; }
  if(act === 'attack') doAttack();
  if(act === 'skill') doSkill();
  if(act === 'burst') doBurst();
  if(act === 'interact') interact();
  if(['party','wish','bag','map','menu'].includes(act)) openPanel(act);
});
window.addEventListener('keyup', e=> keys.delete(e.code));

// 触摸摇杆
const stick = document.getElementById('stick'), knob = document.getElementById('knob');
// ── 输入：固定底座摇杆 + 右侧拖拽视角 + 点按攻击 ─────────────
const stickState = { active:false, id:null, bx:0, by:0, vx:0, vy:0 };
let STICK_R = 64;
let STICK_DEAD = 0.12;
function refreshStickTuning(){
  const sens = state.settings?.stick || 'mid';
  STICK_R = Math.round(clamp(H * 0.145, 52, 84));
  STICK_DEAD = sens === 'high' ? 0.12 : sens === 'low' ? 0.18 : 0.15;
}
const dragState = { active:false, moved:false, id:null, x:0, y:0, lx:0, ly:0 };
let pinchDist = 0;

function stickBase(){
  const r = stick.getBoundingClientRect();
  return { x: r.left + r.width/2, y: r.top + r.height/2 };
}
function stickBegin(x, y, id){
  const b = stickBase();
  // 混合模式：按在摇杆附近用固定底座；按在左下角其它位置则把底座挪到手指处（跟手）
  const nearBase = Math.hypot(x - b.x, y - b.y) < 110;
  stickState.active = true; stickState.id = id ?? null;
  stickState.bx = nearBase ? b.x : x;
  stickState.by = nearBase ? b.y : y;
  if(!nearBase){
    const r = stick.getBoundingClientRect();
    stick.style.left = (x - r.width/2) + 'px';
    stick.style.top = (y - r.height/2) + 'px';
    stick.style.bottom = 'auto';
  }
  stickState.vx = 0; stickState.vy = 0;
  stick.style.opacity = '1';
  stick.classList.add('on');
  knob.style.transform = 'translate(0px,0px)';
  haptic(6);
  stickMove(x, y);
}
function stickMove(x, y){
  if(!stickState.active) return;
  const dx = x - stickState.bx, dy = y - stickState.by;
  const m = Math.hypot(dx, dy);
  stickState.sprint = m > STICK_R * 1.35;
  const k = m > STICK_R ? STICK_R / m : 1;
  knob.style.transform = `translate(${(dx*k).toFixed(1)}px,${(dy*k).toFixed(1)}px)`;
  stick.classList.toggle('sprint', !!stickState.sprint);
  const mag = Math.min(1, m / STICK_R);
  if(mag < STICK_DEAD){ stickState.vx = 0; stickState.vy = 0; return; }
  const amp = Math.pow((mag - STICK_DEAD) / (1 - STICK_DEAD), 1.3);
  stickState.vx = (dx / (m || 1)) * amp;
  stickState.vy = (dy / (m || 1)) * amp;
}
function stickEnd(){
  stickState.active = false; stickState.vx = 0; stickState.vy = 0;
  knob.style.transform = '';
  stick.classList.remove('on'); stick.classList.remove('sprint');
  stick.style.opacity = '';
}
function inStickZone(x, y){ return x < W * 0.5 && y > H * 0.5; }

function bindInput(target){
  const isTouchOnly = ('ontouchstart' in window) && !window.PointerEvent;
  const pt = (e)=>{
    const t = (e.changedTouches && e.changedTouches[0]) || (e.touches && e.touches[0]) || e;
    return { x: t.clientX, y: t.clientY, id: (t.identifier != null ? t.identifier : e.pointerId) ?? 0 };
  };

  const onDown = (e)=>{
    unlockAudio();
    if(isPanelOpen() || !started) return;
    const p = pt(e);
    if(inStickZone(p.x, p.y)){ stickBegin(p.x, p.y, p.id); e.preventDefault?.(); return; }
    dragState.active = true; dragState.moved = false; dragState.id = p.id;
    dragState.x = dragState.lx = p.x; dragState.y = dragState.ly = p.y;
  };
  const onMove = (e)=>{
    const p = pt(e);
    if(stickState.active){ stickMove(p.x, p.y); e.preventDefault?.(); return; }
    if(!dragState.active || (dragState.id != null && p.id !== dragState.id)) return;
    const total = Math.hypot(p.x - dragState.x, p.y - dragState.y);
    if(!dragState.moved && total > 12) dragState.moved = true;
    if(dragState.moved){
      camYaw -= (p.x - dragState.lx) * 0.0075;
      camYaw = Math.atan2(Math.sin(camYaw), Math.cos(camYaw));
      camPitch = clamp(camPitch + (p.y - dragState.ly) * 0.003, 0.2, 0.95);
      dragState.lx = p.x; dragState.ly = p.y;
      lastDragAt = performance.now();
    }
  };
  const onUp = (e)=>{
    const p = pt(e);
    if(stickState.active){ stickEnd(); return; }
    if(!dragState.active) return;
    const wasDrag = dragState.moved;
    dragState.active = false;
    if(wasDrag || isPanelOpen() || !started) return;
    doAttack();
    const dx = p.x - W/2, dy = p.y - H/2;
    const ca = Math.cos(camYaw), sa = Math.sin(camYaw);
    player.face = Math.atan2(dy*ca + dx*sa, dx*ca - dy*sa);
  };

  if(isTouchOnly){
    target.addEventListener('touchstart', onDown, { passive:false });
    target.addEventListener('touchmove', onMove, { passive:false });
    target.addEventListener('touchend', onUp, { passive:true });
    target.addEventListener('touchcancel', ()=>{ stickEnd(); dragState.active = false; }, { passive:true });
  } else {
    target.addEventListener('pointerdown', onDown);
    target.addEventListener('pointermove', (e)=>{ if(stickState.active) e.preventDefault?.(); onMove(e); });
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', ()=>{ stickEnd(); dragState.active = false; });
  }

  // 滚轮缩放（桌面）
  target.addEventListener('wheel', (e)=>{ e.preventDefault(); camZoom = clamp(camZoom - e.deltaY * 0.0012, 0.8, 1.9); }, { passive:false });

  // 双指缩放
  target.addEventListener('touchstart', (e)=>{
    if(e.touches.length === 2) pinchDist = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  }, { passive:true });
  target.addEventListener('touchmove', (e)=>{
    if(e.touches.length === 2 && pinchDist){
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      camZoom = clamp(camZoom * (d / pinchDist), 0.8, 1.9);
      pinchDist = d;
    }
  }, { passive:true });
  target.addEventListener('touchend', ()=>{ pinchDist = 0; }, { passive:true });
}
bindInput(canvas);

function markTut(key){
  if(!state.flags.tut) state.flags.tut = {};
  if(!state.flags.tut[key]){ state.flags.tut[key] = true; save(); }
  const steps = { move:1, attack:2, skill:3, talk:4 };
  if(steps[key] !== undefined && (state.flags.tutStep || 0) < steps[key]){
    state.flags.tutStep = steps[key];
    save(); updateTutorial();
  }
}

const TUT_STEPS = [
  '用左下摇杆（或 WASD）移动',
  '点「攻」或画面任意处攻击最近敌人',
  '按 E 释放元素战技',
  '走近岚，按 F 和他对话',
];

function updateTutorial(){
  const bar = document.getElementById('tutBar');
  if(!bar) return;
  const step = state.flags.tutStep || 0;
  const done = step >= TUT_STEPS.length || (state.chains[state.chapter] || {}).index >= 1;
  if(done){ bar.classList.add('hidden'); return; }
  bar.classList.remove('hidden');
  const t = document.getElementById('tutStep');
  const txt = document.getElementById('tutText');
  if(t) t.textContent = (step + 1) + '/' + TUT_STEPS.length;
  if(txt) txt.textContent = TUT_STEPS[step];
}
function doAttack(){
  if(player.atkCd > 0) return;
  const def = activeDef();
  player.atkCd = def.weapon === '弓' || def.weapon === '法器' ? 0.45 : 0.38;
  combat.normalAttack(player);
  markTut('attack');
}
function doDodge(){
  if(player.stamina < 16) return;
  player.stamina -= 16;
  player.dashT = 0.17;
  haptic(10);
  player.dashX = Math.cos(player.face)*470;
  player.dashY = Math.sin(player.face)*470;
  combat.invuln = Math.max(combat.invuln, 0.28);
  sfx.step();
}
function doHeavy(){
  if(player.stamina < 32) { toast('体力不足', 900); return; }
  if((combat.heavyCd || 0) > 0) return;
  player.stamina -= 32;
  if(combat.heavyAttack(player)) markTut('heavy');
  updateHUD();
}

function flashBtn(id){
  const b = document.getElementById(id);
  if(!b) return;
  b.classList.add('deny');
  setTimeout(()=> b.classList.remove('deny'), 220);
  haptic(14);
}
function doSkill(){
  const before = combat.cd[activeId()+'_skill'] || 0;
  if(before > 0){ flashBtn('btnSkill'); return; }
  if(combat.useSkill(player)){ markTut('skill'); updateHUD(); }
}
function doBurst(){
  const def = activeDef();
  const need = Math.max(20, def.burst.cost + (consBonus(activeId()).energy || 0));
  if((combat.energy[activeId()] || 0) < need){ flashBtn('btnBurst'); return; }
  if(combat.useBurst(player)){ markTut('burst'); updateHUD(); }
}

// ── 互动 ─────────────────────────────────────────
function nearestPoi(){
  // 任务指定的 NPC 优先（出生点常和传送锚点重叠，按 F 应该先说话）
  const q0 = curQuest();
  if(q0 && q0.goal.type === 'talk'){
    const want = q0.npc;
    const target = world.pois.find(p=>p.type==='npc' && p.npc === want);
    if(target){
      const d0 = Math.hypot((target.tx+0.5)*world.ts - player.x, (target.ty+0.5)*world.ts - player.y);
      if(d0 < 220) return target;
    }
  }
  const npcs = world.pois.filter(p=>p.type==='npc' && !(p.npc === 'mo' && !state.world.bossDead));
  for(const npc of npcs){
    const d = Math.hypot((npc.tx+0.5)*world.ts - player.x, (npc.ty+0.5)*world.ts - player.y);
    if(d < 120) return npc;
  }
  let best = null, bd = 78;
  for(const p of world.pois){
    const px = (p.tx+0.5)*world.ts, py = (p.ty+0.5)*world.ts;
    const d = Math.hypot(px-player.x, py-player.y);
    if(d < bd){
      if(p.type==='chest' && p.opened) continue;
      if(p.type==='totem' && p.lit) continue;
      if(p.type==='boss') continue;
      if(p.type==='plate' || p.type==='prop') continue;
      if(p.type==='camp') continue;
      if(p.type==='npc' && p.npc === 'mo' && !state.world.bossDead) continue;
      bd = d; best = p;
    }
  }
  return best;
}
const BARK_POOL = [
  '路还长。先把眼前这群清干净。',
  '你身上的回响比上个月亮了。是好事，也未必。',
  '我在这儿等了很多年，等的人不是你，但也不差。',
  '别信碑上的字。写字的都没活下来。',
  '这地方以前不叫这个名字。改名的原因，没人肯说。',
  '如果要走，就把灯留下。灯比人可靠。',
];

function talkTo(p){
  const cfg = CHAPTERS[state.chapter] || CHAPTERS[1];
  const D = cfg.dialogues || {};
  const npcIds = Object.keys(cfg.npcs || {});
  const guide = npcIds[0];
  const qi = (state.chains[state.chapter] || { index: 0 }).index;
  let lines = null;

  if(p.npc === guide){
    if(state.chapter === 10 && state.flags.ending && D.epilogue) lines = D.epilogue;
    else if(qi === 0) lines = D.intro;
    else if(qi === 1) lines = [{ who: guide, text: '还没清干净。清了再回来，我才敢往下说。' }];
    else if(qi === 2) lines = [{ who: guide, text: '补给还没备齐。箱子在那里，别客气。' }];
    else if(qi === 3) lines = D.midway;
    else if(qi === 4) lines = [{ who: guide, text: '前面的路开着。灯我留着，你去吧。' }];
    else lines = [{ who: guide, text: '事情办完了。风把你的名字带走了，带到很远。' }];
  } else if(p.npc === 'mo'){
    lines = state.world.bossDead ? D.afterBoss : [{ who:'mo', text:'……还没到时候。先把拦路的东西挪开。' }];
  } else {
    const h = String(p.npc).split('').reduce((a,c)=> a + c.charCodeAt(0), 0);
    lines = [{ who: p.npc, text: BARK_POOL[h % BARK_POOL.length] }];
  }
  if(!lines) return;
  showDialogue(lines, ()=>{
    markTut('talk');
    const r = noteProgress('talk', 1, p.npc);
    if(r?.done) toast(`任务完成：${r.quest.title}　${awardText(r.reward)}`, 3000);
    updateHUD(); persist();
  });
}

function interact(){
  const p = nearestPoi();
  if(!p){ 
    if(combat.enemies.length) return;
    toast('附近没有可互动的东西', 1100); return;
  }
  if(p.type === 'chest'){
    p.opened = true;
    state.world.opened.push(p.id);
    const c = CHEST_TABLE[p.kind];
    grant({ primogems:c.primogems, mora:c.mora, books:c.books });
    state.stats.chests++;
    toast(`开启${c.name}　${awardText(c)}`, 2400);
    combat.effects.push({ kind:'beam', x:(p.tx+0.5)*world.ts, y:(p.ty+0.5)*world.ts, life:0.9, max:0.9 });
    combat.ring((p.tx+0.5)*world.ts, (p.ty+0.5)*world.ts, 60, '#ffe9b0', 0.6);
    sfx.chest();
    const r = noteProgress('chest');
    if(r?.done) setTimeout(()=>toast(`任务完成：${r.quest.title}　${awardText(r.reward)}`, 3000), 900);
    markTut('chest');
    view3d?.refreshPois?.();
    persist(); updateHUD();
  } else if(p.type === 'totem'){
    p.lit = true;
    state.world.totems.push(p.id);
    grant({ primogems:30, mora:150 });
    toast('元素方碑亮起　💎30 🪙150');
    combat.ring((p.tx+0.5)*world.ts, (p.ty+0.5)*world.ts, 90, '#ffe6a8', 0.8);
    sfx.skill('geo');
    markTut('totem');
    const r = noteProgress('totem');
    if(r?.done) setTimeout(()=>toast(`任务完成：${r.quest.title}　${awardText(r.reward)}`, 3000), 900);
    const all = world.pois.filter(x=>x.type==='totem');
    if(all.every(x=>x.lit)){
      grant({ primogems:120, books:2 });
      setTimeout(()=>toast('三碑共鸣，地脉馈赠：💎120 📖2', 3200), 1500);
    }
    view3d?.refreshPois?.();
    persist(); updateHUD();
  } else if(p.type === 'gate'){
    if(p.open && !state.world.chamberCleared) startChamber();
    else if(state.world.chamberCleared) toast('这座秘境已经清空了', 1800);
    else toast('门还闭着：点亮三块机关石', 2000);
  } else if(p.type === 'waypoint'){
    healAll();
  } else if(p.type === 'npc'){
    talkTo(p);
  }
}

// ── 循环 ─────────────────────────────────────────
let last = performance.now();
function inputBlocked(){
  const tp = document.getElementById('tips');
  if(tp && !tp.classList.contains('hidden')) return true;
  return false;
}

function loop(now){
  if(!window.__game.firstFrameAt){ window.__game.firstFrameAt = Math.round(now); hideBoot(); }
  const dt = clamp((now - last)/1000, 0, 0.05);
  last = now;
  if(started && !isPanelOpen() && !inputBlocked()) update(dt, now/1000);
  else if(started) update(0, now/1000);
  render(now/1000);
  requestAnimationFrame(loop);
}

let prevPX = null, prevPY = null;
function update(dt, t){
  if(combat.hitstop > 0 && !reduceMotion()) dt *= 0.28;
  if(combat.slowmo > 0){ combat.slowmo -= dt; dt *= 0.4; }
  // 移动
  let mx = 0, my = 0;
  if(keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if(keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if(keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if(keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if(stickState.active){ mx += stickState.vx; my += stickState.vy; }
  const m = Math.hypot(mx,my);
  player.moving = m > 0.12;
  if(player.moving){ markTut('move'); idleT = 0; } else idleT += dt;
  state.stats.playtime = (state.stats.playtime || 0) + dt;
  const hints = (state.flags.hints = state.flags.hints || {});
  if(!hints.move && idleT > 10){ hints.move = true; toast('用 WASD / 左下摇杆移动，右下角是攻击与技能', 4200); save(); }
  if(!hints.talk && idleT > 26){ hints.talk = true; toast('营地里的岚在等你：走近后按 F 对话', 4200); save(); }
  if(player.moving && Math.random() < dt*3){
    const nx = player.x + Math.cos(player.face)*22, ny = player.y + Math.sin(player.face)*22;
    if(world.inWater(nx, ny)) ripples.push({ x:nx, y:ny, life:0.9, max:0.9 });
  }
  for(const rp of ripples) rp.life -= dt;
  for(let i=ripples.length-1;i>=0;i--) if(ripples[i].life <= 0) ripples.splice(i,1);
  if(player.moving){
    // 屏幕输入按相机方位旋转到世界方向
    const a = -camYaw, ca = Math.cos(a), sa = Math.sin(a);
    const nx = (mx*ca - my*sa)/m, ny = (mx*sa + my*ca)/m;
    let sp = player.speed * (1 + (resonanceBonus?.()?.speed || 0));
    if(stickState.sprint && stickState.active) sp *= 1.55;
    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');
    if(sprint && player.stamina > 1){ sp *= 1.62; player.stamina = Math.max(0, player.stamina - 26*dt); }
    else player.stamina = Math.min(100, player.stamina + 20*dt);
    if(player.dashT > 0){
      player.dashT -= dt;
      const p2 = world.moveCircle(player.x, player.y, player.r, player.dashX*dt, player.dashY*dt);
      player.x = p2.x; player.y = p2.y;
    } else {
      const p2 = world.moveCircle(player.x, player.y, player.r, nx*sp*dt, ny*sp*dt);
      player.x = p2.x; player.y = p2.y;
      player.face = Math.atan2(ny, nx);
    }
    player.anim += dt*7;
  } else {
    player.stamina = Math.min(100, player.stamina + 24*dt);
    if(player.dashT > 0){
      player.dashT -= dt;
      const p2 = world.moveCircle(player.x, player.y, player.r, player.dashX*dt, player.dashY*dt);
      player.x = p2.x; player.y = p2.y;
    }
  }
  player.atkCd = Math.max(0, player.atkCd - dt);

  // 脱困（BGI 思路）：按住方向却几乎不动超过 0.6 秒，就横向蹭一下
  if(player.moving){
    stuck.t += dt;
    if(stuck.t > 0.6){
      const moved = Math.hypot(player.x - stuck.x, player.y - stuck.y);
      if(moved < 3){
        const side = Math.random() < 0.5 ? 1 : -1;
        const ang = Math.atan2(stickState.active ? stickState.vy : 0, stickState.active ? stickState.vx : 1) + Math.PI/2 * side;
        const nx = player.x + Math.cos(ang) * 14, ny = player.y + Math.sin(ang) * 14;
        if(!world.blockedPx(nx, ny)){ player.x = nx; player.y = ny; }
        else if(!world.blockedPx(player.x, player.y + 14 * side)){ player.y += 14 * side; }
      }
      stuck.t = 0; stuck.x = player.x; stuck.y = player.y;
    }
  } else { stuck.t = 0; stuck.x = player.x; stuck.y = player.y; }
  if(player.dashT > 0 && Math.random() < 0.9) ghosts.push({ x: player.x, y: player.y, life: 0.26, max: 0.26, face: player.face });

  // 相机方位：移动时自动回到背后视角（拖动后 1.2 秒再开始回正）
  const sinceDrag = performance.now() - lastDragAt;
  if(player.moving && sinceDrag > 1200 && Math.abs(camYaw) > 0.001){
    const target = 0;
    let d = ((target - camYaw + Math.PI) % (Math.PI*2) + Math.PI*2) % (Math.PI*2) - Math.PI;
    camYaw += clamp(d, -1, 1) * Math.min(1, ROT_SPEED*dt);
    if(Math.abs(camYaw) < 0.004) camYaw = 0;
  }

  // 相机：朝移动方向前瞻一小段 + 临界阻尼跟随
  if(prevPX === null){ prevPX = player.x; prevPY = player.y; }
  const leadX = clamp((player.x - prevPX) / Math.max(dt, 0.001) * 0.12, -120, 120);
  const leadY = clamp((player.y - prevPY) / Math.max(dt, 0.001) * 0.12, -120, 120);
  prevPX = player.x; prevPY = player.y;
  const camTX = player.x + leadX, camTY = player.y + leadY;
  const k = Math.min(1, dt * 12);
  cam.x = lerp(cam.x, camTX, k);
  cam.y = lerp(cam.y, camTY, k);
  const span = Math.hypot(W, H) + 160;
  cam.x = world.pxW <= span ? world.pxW/2 : clamp(cam.x, span/2, world.pxW - span/2);
  cam.y = world.pxH <= span ? world.pxH/2 : clamp(cam.y, span/2, world.pxH - span/2);

  updateWeather(dt);
  trialTick(dt);
  chamberTick();
  combat.update(dt, player);
  // 体力耗尽
  if(hpOf(activeId()) <= 0 && partyIds().every(id=>hpOf(id) <= 0)) combat.partyWipe();

  // Boss 触发
  const bp = world.pois.find(p=>p.type==='boss');
  const bossQuest = curQuest()?.goal.type === 'boss';
  if(bp && !state.world.bossDead && !bossSpawned){
    const bx = (bp.tx+0.5)*world.ts, by = (bp.ty+0.5)*world.ts;
    if(bossQuest && Math.hypot(bx-player.x, by-player.y) < 300){
      bossSpawned = true;
      sfx.boss();
      const cfgB = CHAPTERS[state.chapter] || CHAPTERS[1];
      combat.spawnBoss(bp, cfgB.boss);
      showDialogue(cfgB.dialogues.bossIntro);
    }
  }
  if(bp && !state.world.bossDead && !bossQuest && !state.flags.bossHint &&
     Math.hypot((bp.tx+0.5)*world.ts-player.x, (bp.ty+0.5)*world.ts-player.y) < 300){
    state.flags.bossHint = true; save();
    toast('裂界的气息压得人说不出话——先把方碑点亮', 3000);
  }
  if(bp && !state.world.bossDead && !combat.enemies.some(e=>e.boss)){
    const bx = (bp.tx+0.5)*world.ts, by = (bp.ty+0.5)*world.ts;
    if(Math.hypot(bx-player.x, by-player.y) > 900) bossSpawned = false;
  }

  // 章末「幕终」过场（每章一次）
  const qList = (CHAPTERS[state.chapter] || CHAPTERS[1]).quests;
  const chainIdxNow = (state.chains[state.chapter] || { index: 0 }).index;
  if(chainIdxNow >= qList.length){
    state.flags.actEnd = state.flags.actEnd || {};
    if(!state.flags.actEnd[state.chapter]){
      state.flags.actEnd[state.chapter] = true; save();
      const chNow = state.chapter;
      cinematic('幕 终', (CHAPTERS[chNow] || CHAPTERS[1]).name);
      setTimeout(()=> showChapterSummary(chNow), 1600);
    }
  }

  // 地名横幅
  const ln = locName();
  if(ln !== lastLocName){ lastLocName = ln; showLocBanner(ln); }

  // 机关石：站上去保持 1 秒点亮，8 秒后熄灭
  if(!trial.active){
    for(const pl of world.pois){
      if(pl.type !== 'plate') continue;
      const px = (pl.tx+0.5)*world.ts, py = (pl.ty+0.5)*world.ts;
      const near = Math.hypot(px-player.x, py-player.y) < 46;
      pl.hold = near ? (pl.hold || 0) + dt : 0;
      if(near && pl.hold > 0.8 && !pl.active){ pl.active = true; pl.until = t + 8; sfx.skill('geo'); }
      if(pl.active && pl.until && t > pl.until){ pl.active = false; }
    }
    const plates = world.pois.filter(p=>p.type==='plate');
    const gate = world.pois.find(p=>p.type==='gate');
    if(gate && !gate.open && plates.length && plates.every(p=>p.active)){
      gate.open = true;
      state.world.gateOpen = true;
      grant({ primogems: 150, mora: 1200, books: 3 });
      toast('秘境门开启　💎150 🪙1200 📖3', 3200);
      combat.ring((gate.tx+0.5)*world.ts, (gate.ty+0.5)*world.ts, 120, '#8fd8ff', 1.1);
      if(!world.pois.some(p=>p.id==='gate-chest')){
        const cx2 = gate.tx, cy2 = gate.ty + 2;
        world.pois.push({ type:'chest', kind:'luxurious', name:'华丽宝箱', id:'gate-chest', tx:cx2, ty:cy2, opened:false });
      }
      view3d?.refreshPois?.();
      save(); updateHUD();
    }
  }

  // NPC 任务标记
  const q = curQuest();
  for(const p of world.pois){
    if(p.type !== 'npc') continue;
    if(p.npc === 'mo')  p.marker = state.world.bossDead && q?.goal.type === 'talk';
    else p.marker = q?.goal.type === 'talk' && (state.chains[state.chapter]?.index === 0);
  }

  // 交互提示
  promptPoi = nearestPoi();

  // 粒子
  if(particles.length < 26 && Math.random() < 0.4){
    particles.push({ x: cam.x + rnd(W/2,-W/2), y: cam.y + rnd(H/2,-H/2), vy: rnd(-8,-22), life: rnd(4,2), max:4, r: rnd(1.8,0.8) });
  }
  for(const p of particles){ p.y += p.vy*dt; p.life -= dt; }
  for(const g of ghosts) g.life -= dt;
  for(let i=ghosts.length-1;i>=0;i--) if(ghosts[i].life <= 0) ghosts.splice(i,1);
  for(let i=particles.length-1;i>=0;i--) if(particles[i].life <= 0) particles.splice(i,1);

  // HUD 与地图节流
  hudT += dt; miniT += dt;
  if(hudT > 0.12){ hudT = 0; updateHUD(); updateComboUI(); updateLowHp(); updateTutorial(); }

  // 自适应画质：持续低帧率时降档（每档只降一次，避免抖动）
  if(dt > 0){
    fpsAvg = fpsAvg * 0.94 + (1 / Math.max(dt, 0.001)) * 0.06;
    fpsT += dt;
    if(fpsT > 4 && !autoQ){
      fpsT = 0;
      const q = state.settings?.quality || 'high';
      if(fpsAvg < 40 && q === 'high'){
        state.settings.quality = 'mid'; autoQ = true; save();
        toast('帧率偏低，已自动切到中画质（可在设置里改回）', 2600);
      } else if(fpsAvg < 28 && q === 'mid'){
        state.settings.quality = 'low'; autoQ = true; save();
        toast('帧率仍然偏低，已切到低画质', 2600);
      }
    }
  }
  if(miniT > 0.35){ miniT = 0; drawMini(); }
  if(t - lastSave > 6){ lastSave = t; persist(); }
}

function showLocBanner(name){
  const b = document.getElementById('locBanner');
  if(!b) return;
  b.textContent = name;
  b.classList.remove('show');
  void b.offsetWidth;
  b.classList.add('show');
}

function drawMini(){
  const mc = document.getElementById('minimap');
  if(!mc) return;
  const mctx = mc.getContext('2d');
  world.drawMinimap(mctx, player, mc.width);
  $('#locName').textContent = locName();
}
function locName(){
  const t = world.tileAt(Math.floor(player.x/world.ts), Math.floor(player.y/world.ts));
  const cfg = CHAPTERS[state.chapter] || CHAPTERS[1];
  const home = cfg.name;
  let base = t === T.WATER ? home + ' · 浅滩'
    : t === T.STONE ? home + ' · 石阶'
    : t === T.SAND ? home + ' · 营地'
    : home;
  const b = world.pois.find(p=>p.type==='boss');
  if(b && Math.hypot((b.tx+0.5)*world.ts - player.x, (b.ty+0.5)*world.ts - player.y) < 400) base = '深渊裂界';
  return base;
}

// ── 渲染 ─────────────────────────────────────────
const QUALITY = { high: 1, mid: 0.6, low: 0.32 };
function reduceMotion(){
  if(state.settings?.reduceMotion) return true;
  try{ return matchMedia('(prefers-reduced-motion: reduce)').matches; }catch(e){ return false; }
}
function weatherCount(cfg){
  const q = (state.settings && state.settings.quality) || 'high';
  const rm = reduceMotion() ? 0.35 : 1;
  return Math.max(4, Math.round(cfg.count * (QUALITY[q] ?? 1) * rm));
}
function mkWeather(cfg){
  const p = { x: Math.random()*W, y: Math.random()*H, a: 0.35 + Math.random()*0.5, s: 0.4 + Math.random()*1.1, ph: Math.random()*6.28 };
  if(cfg.kind === 'rain'){ p.vx = 60; p.vy = cfg.speed; }
  else if(cfg.kind === 'snow'){ p.vx = 12; p.vy = cfg.speed * (0.5 + Math.random()*0.7); }
  else if(cfg.kind === 'ember'){ p.vx = (Math.random()-0.5)*22; p.vy = cfg.speed * (0.5+Math.random()); }
  else if(cfg.kind === 'leaf'){ p.vx = 26; p.vy = cfg.speed * (0.4+Math.random()); }
  else { p.vx = (Math.random()-0.5)*18; p.vy = cfg.speed * (0.4+Math.random()); }
  return p;
}

function updateWeather(dt){
  if(!world) return;
  const cfg = world.weather();
  const target = weatherCount(cfg);
  while(weatherP.length < target) weatherP.push(mkWeather(cfg));
  if(weatherP.length > target) weatherP.length = target;
  for(const p of weatherP){
    p.ph += dt*2;
    p.x += p.vx*dt; p.y += p.vy*dt;
    if(p.y > H+10){ p.y = -10; p.x = Math.random()*W; }
    if(p.y < -10){ p.y = H+10; p.x = Math.random()*W; }
    if(p.x > W+10) p.x = -10;
    if(p.x < -10) p.x = W+10;
  }
  if(cfg.kind === 'storm' && Math.random() < dt*0.12) lightning = 0.5;
  if(lightning > 0) lightning = Math.max(0, lightning - dt*2.4);
}

function drawWeather(){
  if(!world) return;
  const cfg = world.weather();
  ctx.save();
  for(const p of weatherP){
    const tw = 0.55 + Math.sin(p.ph)*0.45;
    ctx.globalAlpha = p.a * (cfg.kind === 'firefly' || cfg.kind === 'spark' || cfg.kind === 'mote' ? tw : 1);
    ctx.fillStyle = cfg.color;
    switch(cfg.kind){
      case 'rain': {
        ctx.strokeStyle = cfg.color; ctx.lineWidth = 1.1;
        ctx.globalAlpha = p.a*0.8;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - 3, p.y - 14*p.s); ctx.stroke();
        break;
      }
      case 'snow': {
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.1 + p.s, 0, 7); ctx.fill();
        break;
      }
      case 'leaf': {
        ctx.globalAlpha = p.a*0.85;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, 3*p.s, 1.4*p.s, p.ph, 0, 7); ctx.fill();
        break;
      }
      case 'ember':
      case 'spark': {
        ctx.globalAlpha = p.a * tw * 0.28;
        ctx.beginPath(); ctx.arc(p.x, p.y, 6*p.s, 0, 7); ctx.fill();
        ctx.globalAlpha = p.a * tw;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2*p.s, 0, 7); ctx.fill();
        break;
      }
      case 'bubble': {
        ctx.globalAlpha = p.a*0.5;
        ctx.strokeStyle = cfg.color; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, 2 + p.s*2, 0, 7); ctx.stroke();
        break;
      }
      case 'void': {
        ctx.globalAlpha = p.a*0.5;
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.6 + p.s, 0, 7); ctx.fill();
        break;
      }
      default: {
        ctx.beginPath(); ctx.arc(p.x, p.y, 1.4*p.s, 0, 7); ctx.fill();
      }
    }
  }
  ctx.restore();
  if(lightning > 0){
    ctx.fillStyle = `rgba(200,225,255,${(lightning*0.35).toFixed(3)})`;
    ctx.fillRect(0,0,W,H);
  }
}

function render(t){
  if(!world) return;
  if(mode3d && view3d){
    const dt = Math.min(0.05, (t - (render.lastT || t)));
    render.lastT = t;
    try{
      if(!view3d.isHealthy()){ fallbackTo2D('3D 上下文异常，已切回 2D'); }
      else {
      view3d.render(dt, { player, combat, camYaw, camPitch, moving: player.moving, def: activeDef() });
      updateHint3D();
      drawVignette2D();
      return;
      }
    }catch(err){
      console.warn('3D 渲染异常，切回 2D', err);
      fallbackTo2D('3D 渲染出错，已切回 2D');
    }
  }
  ctx.clearRect(0,0,W,H);
  const sh = reduceMotion() ? 0 : (combat.shake || 0);
  const span = Math.hypot(W, H) / camZoom + 200;
  ctx.save();
  ctx.translate(W/2, H/2);
  if(sh > 0.2) ctx.translate(rnd(sh, -sh), rnd(sh, -sh));
  ctx.rotate(-camYaw);
  const punchZoom = camZoom * (1 + (combat.critPunch || 0) * 0.08);
  ctx.scale(punchZoom, punchZoom);
  world.draw(ctx, cam, span, t);
  for(const rp of ripples){
    const k = 1 - rp.life/rp.max;
    ctx.globalAlpha = (1-k)*0.55;
    ctx.strokeStyle = '#bfe7ff'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(rp.x - cam.x, rp.y - cam.y, 6 + k*22, 0, 7); ctx.stroke();
    ctx.globalAlpha = 1;
  }
  drawParticles();
  drawPlayer(t);
  combat.draw(ctx, cam, span, t);
  ctx.restore();
  combat.drawNumbers(ctx, cam, camYaw, W, H);
  drawWeather();
  drawQuestPointer();
  drawPrompt();
  drawVignette(t);
}

function drawParticles(){
  ctx.globalAlpha = .5;
  for(const p of particles){
    const a = clamp(p.life/p.max, 0, 1) * 0.5;
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffe9b8';
    ctx.beginPath(); ctx.arc(p.x - cam.x, p.y - cam.y, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const LOOK = {
  lin:  { hair:'#ff8a5c', cloth:'#57281f', trim:'#ffd9a8' },
  lan:  { hair:'#7fd0ff', cloth:'#173a55', trim:'#c8ecff' },
  sun:  { hair:'#c9a6ff', cloth:'#2a2150', trim:'#eadcff' },
  yan:  { hair:'#ffcf5c', cloth:'#3d3120', trim:'#ffe9b0' },
  ji:   { hair:'#bfeeff', cloth:'#1e3a47', trim:'#e6faff' },
  you:  { hair:'#8ef0c8', cloth:'#1d3f37', trim:'#d8fff0' },
  zhi:  { hair:'#b6e87a', cloth:'#2a3a1e', trim:'#e8ffcb' },
  ying: { hair:'#ffb37a', cloth:'#4a2a1c', trim:'#ffe0bd' },
  chi:  { hair:'#ff6a4a', cloth:'#5a1f18', trim:'#ffc9a8' },
  mu:   { hair:'#a8dcff', cloth:'#1d3346', trim:'#dcf3ff' },
  jing: { hair:'#d0a8ff', cloth:'#2b2350', trim:'#efe0ff' },
  tai:  { hair:'#c8f09a', cloth:'#263a20', trim:'#eeffd6' },
};

function drawWeapon(ctx, weapon, c, t){
  ctx.save();
  ctx.rotate(-0.5 + Math.sin(t*2)*0.05);
  if(weapon === '双手剑'){
    ctx.fillStyle='#cfd8e6'; ctx.fillRect(6, -3, 26, 6);
    ctx.fillStyle='#8a97a8'; ctx.fillRect(4, -5, 4, 10);
    ctx.fillStyle=c; ctx.fillRect(2, -2, 4, 4);
  } else if(weapon === '单手剑'){
    ctx.fillStyle='#dfe8f5'; ctx.fillRect(6, -2, 20, 4);
    ctx.fillStyle='#8a97a8'; ctx.fillRect(4, -4, 3, 8);
  } else if(weapon === '长柄'){
    ctx.fillStyle='#9a7248'; ctx.fillRect(2, -1.5, 34, 3);
    ctx.fillStyle='#e6eefc'; ctx.beginPath(); ctx.moveTo(36,-4); ctx.lineTo(46,0); ctx.lineTo(36,4); ctx.closePath(); ctx.fill();
  } else if(weapon === '弓'){
    ctx.strokeStyle='#caa06a'; ctx.lineWidth=2.4;
    ctx.beginPath(); ctx.arc(10, 0, 13, -1.25, 1.25); ctx.stroke();
    ctx.strokeStyle='rgba(255,255,255,.75)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.moveTo(13.5,-12); ctx.lineTo(13.5,12); ctx.stroke();
  } else { // 法器
    ctx.fillStyle=c; ctx.globalAlpha=.85;
    ctx.beginPath(); ctx.arc(14, -8 + Math.sin(t*3)*2.5, 5.5, 0, 7); ctx.fill();
    ctx.globalAlpha=.35; ctx.beginPath(); ctx.arc(14, -8 + Math.sin(t*3)*2.5, 9, 0, 7); ctx.fill();
    ctx.globalAlpha=1;
  }
  ctx.restore();
}

function drawHeroGfx(c, o){
  const { x, y, def, look, gender='f', face=0, bob=0, t=0, withWeapon=true, scale=1, back=false } = o;
  const elemCol = ELEMENTS[def.elem].color;
  c.save();
  c.translate(x, y);
  if(scale !== 1) c.scale(scale, scale);

  // 影子
  c.fillStyle = 'rgba(0,0,0,.34)';
  c.beginPath(); c.ellipse(0, 13, 14, 5.4, 0, 0, 7); c.fill();

  // 元素光环
  const g = c.createRadialGradient(0,-4,2,0,-4,36);
  g.addColorStop(0, ELEMENTS[def.elem].glow); g.addColorStop(1,'rgba(0,0,0,0)');
  c.globalAlpha = .5; c.fillStyle = g;
  c.beginPath(); c.arc(0,-4,36,0,7); c.fill(); c.globalAlpha = 1;

  // 披风 / 肩甲
  c.fillStyle = look.cloth;
  if(gender === 'm'){
    c.beginPath(); c.moveTo(-9,-4+bob*0.3); c.lineTo(0,17+bob*0.3); c.lineTo(9,-4+bob*0.3); c.closePath(); c.fill();
    c.fillStyle = look.trim; c.globalAlpha = .35;
    c.beginPath(); c.roundRect(-10,-6+bob*0.3, 20, 6, 3); c.fill(); c.globalAlpha = 1;
  } else {
    c.beginPath(); c.moveTo(-8, -3+bob*0.3); c.lineTo(-2, 18+bob*0.3); c.lineTo(2, 18+bob*0.3); c.lineTo(8, -3+bob*0.3);
    c.closePath(); c.fill();
  }
  // 身体
  c.fillStyle = look.trim; c.globalAlpha=.22;
  c.beginPath(); c.roundRect(gender==='m'?-7:-6.2, -6+bob*0.3, gender==='m'?14:12.4, 17, 5); c.fill(); c.globalAlpha=1;
  // 头
  c.fillStyle = '#f7e6cd';
  c.beginPath(); c.arc(0, -13+bob, 7.2, 0, 7); c.fill();
  // 头发（性别差异）
  c.fillStyle = look.hair;
  if(back){
    // 背面：整颗后脑的头发 + 后颈
    c.beginPath(); c.arc(0, -13+bob, 7.9, 0, 7); c.fill();
    if(gender === 'f'){
      c.beginPath(); c.ellipse(0, -6+bob, 7.2, 9, 0, 0, 7); c.fill();
      c.beginPath(); c.ellipse(-6.8, -10+bob, 2.4, 5.8, .3, 0, 7); c.fill();
      c.beginPath(); c.ellipse(6.8, -10+bob, 2.4, 5.8, -.3, 0, 7); c.fill();
    } else {
      c.beginPath(); c.ellipse(0, -9+bob, 7.4, 6, 0, 0, 7); c.fill();
    }
  } else {
    c.beginPath(); c.arc(0, -15.5+bob, 7.6, Math.PI*1.02, Math.PI*1.98); c.fill();
    if(gender === 'f'){
      c.beginPath(); c.ellipse(-6.6, -10+bob, 2.4, 5.6, .32, 0, 7); c.fill();
      c.beginPath(); c.ellipse(6.6, -10+bob, 2.4, 5.6, -.32, 0, 7); c.fill();
      c.beginPath(); c.moveTo(-7.4,-14+bob); c.quadraticCurveTo(0,-24+bob, 7.4,-14+bob); c.closePath(); c.fill();
    } else {
      c.beginPath(); c.ellipse(-5.6, -13.4+bob, 2.2, 3.4, .3, 0, 7); c.fill();
      c.beginPath(); c.ellipse(5.6, -13.4+bob, 2.2, 3.4, -.3, 0, 7); c.fill();
    }
  }
  // 眼睛（背面不画）
  if(!back){
    const ex = Math.cos(face)*1.6, ey = Math.sin(face)*1.2;
    c.fillStyle = '#2a2233';
    c.beginPath(); c.arc(-2.4+ex, -12+ey+bob, 1.1, 0, 7); c.arc(2.4+ex, -12+ey+bob, 1.1, 0, 7); c.fill();
  }
  // 武器
  if(withWeapon) drawWeapon(c, def.weapon, elemCol, t);
  c.restore();
}

function drawPlayer(t){
  const x = player.x - cam.x, y = player.y - cam.y;
  const def = activeDef();
  const look = LOOK[def.id] || { hair:'#e8c887', cloth:'#1b2a3d', trim:'#ffffff' };
  const gender = state.profile?.gender === 'm' ? 'm' : 'f';
  const bob = player.moving ? Math.sin(player.anim)*2.4 : Math.sin(t*2)*1.2;

  // 闪避残影
  for(const g of ghosts){
    const a = clamp(g.life/g.max, 0, 1);
    ctx.globalAlpha = a*0.32;
    ctx.fillStyle = ELEMENTS[def.elem].color;
    ctx.beginPath(); ctx.ellipse(g.x - cam.x, g.y - cam.y - 4, 8, 13, 0, 0, 7); ctx.fill();
    ctx.globalAlpha = 1;
  }

  // 背对相机时只看到背面：屏幕朝向 = 世界朝向 - 方位角
  const sface = player.face - camYaw;
  const back = Math.sin(sface) < -0.12;
  drawHeroGfx(ctx, { x, y, def, look, gender, face: player.face - camYaw, bob, t, back, scale: 1.28 });

  const hp = hpOf(activeId());
  if(hp < 1){
    const w = 64;
    ctx.fillStyle = 'rgba(4,10,18,.7)'; ctx.fillRect(x-w/2, y-40, w, 6);
    ctx.fillStyle = hp > .3 ? '#63e08d' : '#ff6b6b'; ctx.fillRect(x-w/2+1, y-39, (w-2)*hp, 4);
  }
}

function questTarget(){
  const q = curQuest();
  if(!q) return null;
  const t = q.goal.type;
  if(t === 'talk'){
    const npcId = q.npc || Object.keys((CHAPTERS[state.chapter]||CHAPTERS[1]).npcs)[0];
    const poi = world.pois.find(p=>p.type==='npc' && p.npc===npcId);
    return poi ? { x:(poi.tx+0.5)*world.ts, y:(poi.ty+0.5)*world.ts, label: poi.name || 'NPC' } : null;
  }
  if(t === 'boss'){ const p = world.pois.find(x=>x.type==='boss'); return p ? { x:(p.tx+0.5)*world.ts, y:(p.ty+0.5)*world.ts, label:'首领' } : null; }
  if(t === 'totem'){ const near = world.pois.filter(p=>p.type==='totem' && !p.lit)[0]; return near ? { x:(near.tx+0.5)*world.ts, y:(near.ty+0.5)*world.ts, label:'方碑' } : null; }
  if(t === 'chest'){ const near = world.pois.filter(p=>p.type==='chest' && !p.opened)[0]; return near ? { x:(near.tx+0.5)*world.ts, y:(near.ty+0.5)*world.ts, label:'宝箱' } : null; }
  return null;
}

function drawQuestPointer(){
  const tg = questTarget();
  if(!tg || trial.active) return;
  const dx = tg.x - cam.x, dy = tg.y - cam.y;
  const ca = Math.cos(-camYaw), sa = Math.sin(-camYaw);
  const sx = W/2 + dx*ca - dy*sa, sy = H/2 + dx*sa + dy*ca;
  const margin = 54;
  const onScreen = sx > margin && sx < W-margin && sy > margin && sy < H-margin;
  if(onScreen) return;
  const ang = Math.atan2(sy - H/2, sx - W/2);
  const rx = Math.min(W/2 - margin, Math.abs(Math.cos(ang)) * (W/2 - margin) / Math.max(0.001, Math.abs(Math.cos(ang))));
  const px = W/2 + Math.cos(ang) * (Math.min(W,H)/2 - margin);
  const py = H/2 + Math.sin(ang) * (Math.min(W,H)/2 - margin);
  ctx.save();
  ctx.translate(clamp(px, margin, W-margin), clamp(py, margin, H-margin));
  ctx.rotate(ang);
  ctx.globalAlpha = 0.75 + Math.sin(performance.now()/300)*0.15;
  ctx.fillStyle = '#ffe08a';
  ctx.beginPath(); ctx.moveTo(13,0); ctx.lineTo(-7,-8); ctx.lineTo(-7,8); ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.globalAlpha = 0.85; ctx.fillStyle = '#ffe9bd'; ctx.font = '600 10px system-ui'; ctx.textAlign='center';
  ctx.fillText(tg.label, clamp(px, margin+30, W-margin-30), clamp(py, margin, H-margin) + 22);
  ctx.restore();
}

function drawPrompt(){
  if(!promptPoi) return;
  const dx = (promptPoi.tx+0.5)*world.ts - cam.x;
  const dy = (promptPoi.ty+0.5)*world.ts - cam.y;
  const ca = Math.cos(-camYaw), sa = Math.sin(-camYaw);
  const x = W/2 + dx*ca - dy*sa;
  const y = H/2 + dx*sa + dy*ca - 86;
  const label = promptPoi.type==='chest' ? 'F 开启宝箱'
    : promptPoi.type==='totem' ? 'F 共鸣方碑'
    : promptPoi.type==='npc' ? `F 与${promptPoi.name || '对方'}对话`
    : promptPoi.type==='gate' ? (promptPoi.open ? 'F 进入秘境' : 'F 查看秘境门')
    : 'F 恢复';
  ctx.font = '600 12px system-ui';
  const w = ctx.measureText(label).width + 22;
  ctx.fillStyle = 'rgba(8,16,28,.9)';
  ctx.beginPath(); ctx.roundRect(x-w/2, y-13, w, 26, 13); ctx.fill();
  ctx.strokeStyle = 'rgba(232,200,135,.6)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#ffe9bd'; ctx.textAlign = 'center'; ctx.fillText(label, x, y+4); ctx.textAlign = 'left';
}

function cinematic(t1, t2){
  const el2 = document.createElement('div');
  el2.className = 'cine';
  el2.innerHTML = `<div class="txt"><div class="t1">${t1}</div><div class="t2">${t2 || ''}</div></div>`;
  document.getElementById('app').appendChild(el2);
  setTimeout(()=>el2.remove(), 1500);
}

function updateComboUI(){
  const el2 = document.getElementById('combo');
  if(!el2) return;
  const c = combat.combo || 0;
  if(c >= 2){
    el2.innerHTML = c + ' 连击<small>' + (combat.comboT > 0 ? 'COMBO' : '') + '</small>';
    el2.classList.add('on');
  } else el2.classList.remove('on');
}

function updateLowHp(){
  const hp = hpOf(activeId());
  document.body.classList.toggle('lowhp', hp > 0 && hp < 0.3);
}

function updateHint3D(){
  const el2 = document.getElementById('hint3d');
  if(!el2) return;
  if(promptPoi){
    const label = promptPoi.type==='chest' ? 'F 开启宝箱'
      : promptPoi.type==='totem' ? 'F 共鸣方碑'
      : promptPoi.type==='npc' ? `F 与${promptPoi.name || '对方'}对话`
      : 'F 恢复';
    el2.textContent = label;
    el2.classList.add('show');
  } else {
    el2.classList.remove('show');
  }
}

function drawVignette2D(){
  let f = document.getElementById('hitflash');
  if(!f){
    f = document.createElement('div'); f.id = 'hitflash'; f.className = 'hitflash';
    document.getElementById('app').appendChild(f);
  }
  f.style.opacity = combat.hitFlash > 0 ? String(Math.min(0.35, combat.hitFlash * 0.9)) : '0';
}

function drawVignette(t){
  if(combat.hitFlash > 0){
    ctx.fillStyle = `rgba(255,60,60,${combat.hitFlash*0.3})`;
    ctx.fillRect(0,0,W,H);
  }
  const g = ctx.createRadialGradient(W/2,H/2, Math.min(W,H)*0.35, W/2,H/2, Math.max(W,H)*0.78);
  g.addColorStop(0,'rgba(0,0,0,0)'); g.addColorStop(1,'rgba(2,6,12,.55)');
  ctx.fillStyle = g; ctx.fillRect(0,0,W,H);
}

// ── 标题 ─────────────────────────────────────────
const title = document.getElementById('titleScreen');
const createScreen = document.getElementById('createScreen');
const PLAYER_LOOK = { hair:'#ffd9a8', cloth:'#243b5a', trim:'#ffe9c8' };
const PLAYER_DEF = { name:'回响者', elem:'anemo', weapon:'单手剑' };
let previewTimer = null;

function startGame(){
  title.classList.add('hidden');
  createScreen.classList.add('hidden');
  if(previewTimer){ clearInterval(previewTimer); previewTimer = null; }
  started = true;
  last = performance.now();
  applyFontSize();
  applyContrast();
  updateTutorial();
  const ng = state.ng || 0;
  document.body.classList.remove('ng1','ng2','ng3');
  if(ng === 1) document.body.classList.add('ng1');
  else if(ng === 2) document.body.classList.add('ng2');
  else if(ng >= 3) document.body.classList.add('ng3');
  updateHUD();
}

function paintPreview(){
  const cv = document.getElementById('avatarPreview');
  if(!cv) return;
  const c = cv.getContext('2d');
  const g = state.profile?.gender === 'm' ? 'm' : 'f';
  c.clearRect(0,0,cv.width,cv.height);
  const bg = c.createRadialGradient(cv.width/2, cv.height*0.55, 8, cv.width/2, cv.height*0.55, cv.width*0.62);
  bg.addColorStop(0,'rgba(90,130,190,.22)'); bg.addColorStop(1,'rgba(0,0,0,0)');
  c.fillStyle = bg; c.fillRect(0,0,cv.width,cv.height);
  drawHeroGfx(c, { x: cv.width/2, y: cv.height*0.62, def: PLAYER_DEF, look: PLAYER_LOOK, gender: g,
                   face: 0, bob: Math.sin(Date.now()/520)*1.6, t: Date.now()/1000, scale: 1.9 });
}

function showCreate(){
  createScreen.classList.remove('hidden');
  const pick = document.getElementById('genderPick');
  [...pick.children].forEach(el => {
    el.classList.toggle('on', el.dataset.g === (state.profile?.gender || 'f'));
    el.onclick = ()=>{
      state.profile = state.profile || {};
      state.profile.gender = el.dataset.g;
      [...pick.children].forEach(x => x.classList.toggle('on', x === el));
      paintPreview(); sfx.ui();
    };
  });
  const input = document.getElementById('nameInput');
  input.value = state.profile?.name && state.profile.name !== '回响者' ? state.profile.name : '';
  input.oninput = ()=> paintPreview();
  paintPreview();
  if(previewTimer) clearInterval(previewTimer);
  previewTimer = setInterval(paintPreview, 90);
  document.getElementById('btnCreate').onclick = ()=>{
    const raw = (input.value || '').trim().slice(0, 8);
    state.profile = { name: raw || '回响者', gender: state.profile?.gender || 'f' };
    state.flags = state.flags || {};
    state.flags.created = true;
    save();
    sfx.levelup();
    startGame();
    setTimeout(()=>toast(`欢迎，${state.profile.name}。`, 2600), 500);
  };
}

document.getElementById('btnEnter').onclick = ()=>{
  unlockAudio(); sfx.chest();
  try{ setAmbient((world && world.theme) || 'meadow'); }catch(e){}
  if(!state.flags?.created){ title.classList.add('hidden'); showCreate(); return; }
  startGame();
};
document.getElementById('btnReset').onclick = ()=>{
  if(confirm('清除全部进度并重新开始？')){
    // 清掉所有版本的存档键（v3 旧键 + v4 当前键）
    try{
      const keys = [];
      for(let i=0;i<localStorage.length;i++){
        const k = localStorage.key(i);
        if(k && k.startsWith('primal-echo.save')) keys.push(k);
      }
      for(const k of [SAVE_KEY, ...LEGACY_KEYS, ...keys]) { try{ localStorage.removeItem(k); }catch(e){} }
    }catch(e){}
    location.reload();
  }
};
document.getElementById('btnLandscape').onclick = ()=>{ tryLandscape(); };
document.getElementById('btnStayPortrait').onclick = ()=>{
  allowPortrait = true;
  try{ sessionStorage.setItem('pe.allowPortrait','1'); }catch(e){}
  checkOrient();
  toast('已切换为竖屏布局（将就着玩）', 2000);
};
document.addEventListener('contextmenu', e=> e.preventDefault());
checkOrient();
boot();
