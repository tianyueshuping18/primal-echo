// ── 主循环：场景 / 输入 / 相机 / 互动 ─────────────────────────────
import { World, T } from './world.js';
import { Combat } from './combat.js';
import { CHARS, CHAR_BY_ID, ELEMENTS, CHEST_TABLE, QUESTS } from './data.js';
import { state, load, save, newState, setActive, activeId, activeDef, statsOf, grant,
         hpOf, setHp, noteProgress, awardText, partyIds } from './state.js';
import { initUI, updateHUD, openPanel, closePanel, isPanelOpen, showResults } from './ui.js';
import { clamp, dist, lerp, toast, rnd, fmt, isTouch, $ } from './util.js';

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
const player = { x: 0, y: 0, r: 13, face: 0, speed: 196, stamina: 100, dashT: 0, dashX: 0, dashY: 0, atkCd: 0, moving: false, anim: 0 };
const keys = new Set();
let started = false, bossSpawned = false, lastSave = 0, hudT = 0, miniT = 0, promptPoi = null;
const particles = [];

function resize(){
  W = window.innerWidth; H = window.innerHeight;
  DPR = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(W*DPR); canvas.height = Math.floor(H*DPR);
  canvas.style.width = W+'px'; canvas.style.height = H+'px';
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
  const go = ()=>{
    if(typeof screen !== 'undefined' && screen.orientation && screen.orientation.lock){
      screen.orientation.lock('landscape').catch(()=>{});
    }
    checkOrient();
  };
  if(el.requestFullscreen) el.requestFullscreen().then(go).catch(go);
  else go();
}

// ── 初始化 ───────────────────────────────────────
function boot(){
  resize();
  const had = load();
  world = new World(state.world.seed || state.seed);
  combat = new Combat(world);
  // 恢复世界状态
  for(const p of world.pois){
    if(p.type === 'chest') p.opened = state.world.opened.includes(p.id);
    if(p.type === 'totem') p.lit = state.world.totems.includes(p.id);
    if(p.type === 'boss')  p.dead = state.world.bossDead;
  }
  // 玩家位置
  const camp = world.pois.find(p=>p.type==='camp');
  const cx = (camp.tx+0.5)*world.ts, cy = (camp.ty+0.5)*world.ts + 60;
  if(state.pos && state.pos.x > 0 && state.pos.y > 0 && !world.blockedPx(state.pos.x, state.pos.y)){
    player.x = state.pos.x; player.y = state.pos.y;
  } else { player.x = cx; player.y = cy; }
  cam.x = player.x; cam.y = player.y;
  combat.spawnPoint = { x: cx, y: cy };

  const game = {
    get world(){ return world }, get combat(){ return combat }, player,
    onSwitch: (i)=>{ if(setActive(i)){ updateHUD(); toast('切换：'+CHAR_BY_ID[activeId()].name, 900); } },
    onAttack: ()=> doAttack(),
    onSkill:  ()=> doSkill(),
    onBurst:  ()=> doBurst(),
    onInteract: ()=> interact(),
    teleport: (wp)=>{ player.x = (wp.tx+0.5)*world.ts; player.y = (wp.ty+0.5)*world.ts + 24; healAll(); },
  };
  window.__game = game;
  initUI(game);
  updateHUD();
  requestAnimationFrame(loop);
  // 首次进入提示
  if(!state.flags.introSeen){
    state.flags.introSeen = true; save();
    setTimeout(()=>toast('WASD 移动 · J 攻击 · K 战技 · L 爆发 · F 互动', 4200), 700);
  }
  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) persist(); });
  window.addEventListener('beforeunload', persist);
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
  if(k === 'Digit1' || k === 'Digit2' || k === 'Digit3' || k === 'Digit4'){
    const i = Number(k.slice(-1)) - 1; setActive(i); updateHUD(); return;
  }
  const act = KEYMAP[k];
  if(!act) return;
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
const stickState = { active:false, id:null, dx:0, dy:0, ox:0, oy:0 };
function stickStart(e){
  if(!isTouch || isPanelOpen()) return;
  const t = e.changedTouches ? e.changedTouches[0] : e;
  const rect = stick.getBoundingClientRect();
  stickState.active = true; stickState.id = e.pointerId ?? null;
  stickState.ox = rect.left + rect.width/2; stickState.oy = rect.top + rect.height/2;
  stickMove(e);
}
function stickMove(e){
  if(!stickState.active) return;
  if(e.pointerId != null && stickState.id != null && e.pointerId !== stickState.id) return;
  const t = e.changedTouches ? e.changedTouches[0] : e;
  let dx = t.clientX - stickState.ox, dy = t.clientY - stickState.oy;
  const m = Math.hypot(dx,dy) || 1, lim = 46;
  const k = Math.min(1, lim/m);
  stickState.dx = dx*k; stickState.dy = dy*k;
  knob.style.transform = `translate(${stickState.dx}px,${stickState.dy}px)`;
}
function stickEnd(){
  stickState.active = false; stickState.dx = 0; stickState.dy = 0;
  knob.style.transform = '';
}
if(stick){
  stick.addEventListener('pointerdown', e=>{ e.preventDefault(); stick.setPointerCapture?.(e.pointerId); stickStart(e); });
  stick.addEventListener('pointermove', e=>{ if(stickState.active) { e.preventDefault(); stickMove(e); } });
  stick.addEventListener('pointerup', e=>{ e.preventDefault(); stickEnd(); });
  stick.addEventListener('pointercancel', stickEnd);
}

// 点击攻击（画面上非 UI 区域）
canvas.addEventListener('pointerdown', e=>{
  if(isPanelOpen() || !started) return;
  if(e.pointerType === 'touch'){
    // 右侧区域点击 = 攻击
    if(e.clientX < W*0.55) return;
  }
  doAttack();
  player.face = Math.atan2(e.clientY - H/2, e.clientX - W/2);
});

function doAttack(){
  if(player.atkCd > 0) return;
  const def = activeDef();
  player.atkCd = def.weapon === '弓' || def.weapon === '法器' ? 0.5 : 0.4;
  combat.normalAttack(player);
}
function doSkill(){ if(combat.useSkill(player)) updateHUD(); }
function doBurst(){ if(combat.useBurst(player)) updateHUD(); }

// ── 互动 ─────────────────────────────────────────
function nearestPoi(){
  let best = null, bd = 78;
  for(const p of world.pois){
    const px = (p.tx+0.5)*world.ts, py = (p.ty+0.5)*world.ts;
    const d = Math.hypot(px-player.x, py-player.y);
    if(d < bd){
      if(p.type==='chest' && p.opened) continue;
      if(p.type==='totem' && p.lit) continue;
      if(p.type==='boss') continue;
      if(p.type==='camp') continue;
      bd = d; best = p;
    }
  }
  return best;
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
    const r = noteProgress('chest');
    if(r?.done) setTimeout(()=>toast(`任务完成：${r.quest.title}　${awardText(r.reward)}`, 3000), 900);
    persist(); updateHUD();
  } else if(p.type === 'totem'){
    p.lit = true;
    state.world.totems.push(p.id);
    grant({ primogems:30, mora:150 });
    toast('元素方碑亮起　💎30 🪙150');
    const r = noteProgress('totem');
    if(r?.done) setTimeout(()=>toast(`任务完成：${r.quest.title}　${awardText(r.reward)}`, 3000), 900);
    const all = world.pois.filter(x=>x.type==='totem');
    if(all.every(x=>x.lit)){
      grant({ primogems:120, books:2 });
      setTimeout(()=>toast('三碑共鸣，地脉馈赠：💎120 📖2', 3200), 1500);
    }
    persist(); updateHUD();
  } else if(p.type === 'waypoint'){
    healAll();
  }
}

// ── 循环 ─────────────────────────────────────────
let last = performance.now();
function loop(now){
  const dt = clamp((now - last)/1000, 0, 0.05);
  last = now;
  if(started && !isPanelOpen()) update(dt, now/1000);
  else if(started) update(0, now/1000);
  render(now/1000);
  requestAnimationFrame(loop);
}

function update(dt, t){
  // 移动
  let mx = 0, my = 0;
  if(keys.has('KeyA') || keys.has('ArrowLeft')) mx -= 1;
  if(keys.has('KeyD') || keys.has('ArrowRight')) mx += 1;
  if(keys.has('KeyW') || keys.has('ArrowUp')) my -= 1;
  if(keys.has('KeyS') || keys.has('ArrowDown')) my += 1;
  if(stickState.active){ mx += stickState.dx/46; my += stickState.dy/46; }
  const m = Math.hypot(mx,my);
  player.moving = m > 0.12;
  if(player.moving){
    const nx = mx/m, ny = my/m;
    let sp = player.speed;
    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight') || keys.has('Space');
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

  // 相机
  cam.x = lerp(cam.x, player.x, Math.min(1, dt*7));
  cam.y = lerp(cam.y, player.y, Math.min(1, dt*7));
  cam.x = clamp(cam.x, W/2*0.6, world.pxW - W/2*0.6);
  cam.y = clamp(cam.y, H/2*0.6, world.pxH - H/2*0.6);

  combat.update(dt, player);
  // 体力耗尽
  if(hpOf(activeId()) <= 0 && partyIds().every(id=>hpOf(id) <= 0)) combat.partyWipe();

  // Boss 触发
  const bp = world.pois.find(p=>p.type==='boss');
  if(bp && !state.world.bossDead && !bossSpawned){
    const bx = (bp.tx+0.5)*world.ts, by = (bp.ty+0.5)*world.ts;
    if(Math.hypot(bx-player.x, by-player.y) < 460){
      bossSpawned = true;
      combat.spawnBoss(bp);
      toast('深渊之眼苏醒！', 2600);
    }
  }
  if(bp && !state.world.bossDead && !combat.enemies.some(e=>e.boss)){
    const bx = (bp.tx+0.5)*world.ts, by = (bp.ty+0.5)*world.ts;
    if(Math.hypot(bx-player.x, by-player.y) > 900) bossSpawned = false;
  }

  // 交互提示
  promptPoi = nearestPoi();

  // 粒子
  if(particles.length < 26 && Math.random() < 0.4){
    particles.push({ x: cam.x + rnd(W/2,-W/2), y: cam.y + rnd(H/2,-H/2), vy: rnd(-8,-22), life: rnd(4,2), max:4, r: rnd(1.8,0.8) });
  }
  for(const p of particles){ p.y += p.vy*dt; p.life -= dt; }
  for(let i=particles.length-1;i>=0;i--) if(particles[i].life <= 0) particles.splice(i,1);

  // HUD 与地图节流
  hudT += dt; miniT += dt;
  if(hudT > 0.12){ hudT = 0; updateHUD(); }
  if(miniT > 0.35){ miniT = 0; drawMini(); }
  if(t - lastSave > 6){ lastSave = t; persist(); }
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
  let base = t === T.STONE ? '苍岩台地' : t === T.SAND ? '风起营地' : '风起之野';
  const b = world.pois.find(p=>p.type==='boss');
  if(b && Math.hypot((b.tx+0.5)*world.ts - player.x, (b.ty+0.5)*world.ts - player.y) < 400) base = '深渊裂界';
  return base;
}

// ── 渲染 ─────────────────────────────────────────
function render(t){
  ctx.clearRect(0,0,W,H);
  if(!world) return;
  world.draw(ctx, cam, W, H, t);
  drawParticles();
  drawPlayer(t);
  combat.draw(ctx, cam, W, H, t);
  drawPrompt();
  drawVignette(t);
}

function drawParticles(){
  ctx.globalAlpha = .5;
  for(const p of particles){
    const a = clamp(p.life/p.max, 0, 1) * 0.5;
    ctx.globalAlpha = a;
    ctx.fillStyle = '#ffe9b8';
    ctx.beginPath(); ctx.arc(p.x - cam.x + W/2, p.y - cam.y + H/2, p.r, 0, 7); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawPlayer(t){
  const x = player.x - cam.x + W/2, y = player.y - cam.y + H/2;
  const def = activeDef();
  const c = ELEMENTS[def.elem].color;
  const bob = player.moving ? Math.sin(player.anim)*2.2 : Math.sin(t*2)*1.1;
  ctx.save();
  ctx.translate(x, y);
  // 影子
  ctx.fillStyle = 'rgba(0,0,0,.34)';
  ctx.beginPath(); ctx.ellipse(0, 12, 13, 5, 0, 0, 7); ctx.fill();
  // 元素光环
  const g = ctx.createRadialGradient(0,-4,2,0,-4,34);
  g.addColorStop(0, ELEMENTS[def.elem].glow); g.addColorStop(1,'rgba(0,0,0,0)');
  ctx.globalAlpha = .55; ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(0,-4,34,0,7); ctx.fill(); ctx.globalAlpha = 1;
  // 身体
  ctx.fillStyle = '#1b2a3d';
  ctx.beginPath(); ctx.roundRect(-7, -6+bob*0.3, 14, 18, 5); ctx.fill();
  // 披风（元素色）
  ctx.fillStyle = c; ctx.globalAlpha = .9;
  ctx.beginPath(); ctx.moveTo(-8, -2+bob*0.3); ctx.lineTo(0, 15+bob*0.3); ctx.lineTo(8, -2+bob*0.3); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1;
  // 头
  ctx.fillStyle = '#f6e3c8';
  ctx.beginPath(); ctx.arc(0, -13+bob, 7.4, 0, 7); ctx.fill();
  ctx.fillStyle = c;
  ctx.beginPath(); ctx.arc(0, -16+bob, 7.4, Math.PI, 0); ctx.fill();
  // 面朝指示
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(Math.cos(player.face)*10, Math.sin(player.face)*6 - 6);
  ctx.lineTo(Math.cos(player.face)*16, Math.sin(player.face)*10 - 6); ctx.stroke();
  ctx.restore();

  // 玩家血条
  const st = statsOf(activeId());
  const hp = hpOf(activeId());
  if(hp < 1){
    const w = 62;
    ctx.fillStyle = 'rgba(4,10,18,.7)'; ctx.fillRect(x-w/2, y-40, w, 6);
    ctx.fillStyle = hp > .3 ? '#63e08d' : '#ff6b6b'; ctx.fillRect(x-w/2+1, y-39, (w-2)*hp, 4);
  }
}

function drawPrompt(){
  if(!promptPoi) return;
  const x = (promptPoi.tx+0.5)*world.ts - cam.x + W/2;
  const y = (promptPoi.ty+0.5)*world.ts - cam.y + H/2 - 46;
  const label = promptPoi.type==='chest' ? 'F 开启宝箱' : promptPoi.type==='totem' ? 'F 共鸣方碑' : 'F 恢复';
  ctx.font = '600 12px system-ui';
  const w = ctx.measureText(label).width + 22;
  ctx.fillStyle = 'rgba(8,16,28,.9)';
  ctx.beginPath(); ctx.roundRect(x-w/2, y-13, w, 26, 13); ctx.fill();
  ctx.strokeStyle = 'rgba(232,200,135,.6)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#ffe9bd'; ctx.textAlign = 'center'; ctx.fillText(label, x, y+4); ctx.textAlign = 'left';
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
document.getElementById('btnEnter').onclick = ()=>{
  title.classList.add('hidden');
  started = true;
  last = performance.now();
  updateHUD();
};
document.getElementById('btnReset').onclick = ()=>{
  if(confirm('清除全部进度并重新开始？')){
    state.flags.introSeen = false;
    localStorage.removeItem('primal-echo.save.v3');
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
