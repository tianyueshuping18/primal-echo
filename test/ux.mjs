// ── 手机端体验审查（只读）：触摸尺寸 / 摇杆冲突 / HUD 重叠 / 对比度 / 面板 / 新手 60 秒 ──
// 只读：不改 js/ 与 index.html，全部数值通过真实 Chromium 测量。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

let puppeteer = null;
try{ puppeteer = (await import('puppeteer')).default; }catch(e){}
if(!puppeteer){ console.log('未安装 puppeteer，跳过 UX 审查'); process.exit(0); }
const EXEC = '/root/.cache/puppeteer/chrome/linux_arm-160.0.8195.19/chrome-linux-arm64/chrome';
if(!existsSync(EXEC)){ console.log('未安装 Chromium，跳过 UX 审查'); process.exit(0); }

const PORT = 8138;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = '/tmp/pe-ux';
mkdirSync(OUT, { recursive: true });

const sleep = (ms)=> new Promise(r=> setTimeout(r, ms));
const fails = [];
const summary = { P0: 0, P1: 0, P2: 0, pass: 0 };
const numbers = {};

function rec(sev, okFlag, msg, detail=''){
  if(okFlag){ summary.pass++; console.log(`✓ [${sev}] ${msg}${detail ? '  ' + detail : ''}`); }
  else{
    summary[sev]++; fails.push({ sev, msg, detail });
    console.log(`✗ [${sev}] ${msg}${detail ? '  → ' + detail : ''}`);
  }
  return okFlag;
}
const n1 = (v)=> Number.isFinite(v) ? +v.toFixed(1) : null;
const inter = (a, b)=>{
  if(!a || !b) return 0;
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return (w > 0 && h > 0) ? +(w * h).toFixed(1) : 0;
};

// ── 页面内测量工具（相对亮度 / rgba 混合 / 画布取样 / 摇杆驱动）──────
const INJECT = function(){
  if(window.__ux) return;
  const parse = (str)=>{
    if(!str || str === 'none') return null;
    const m = String(str).match(/rgba?\(([^)]+)\)/);
    if(!m) return null;
    const p = m[1].split(/[,/\s]+/).filter(Boolean).map(Number);
    if(p.length < 3 || p.slice(0, 3).some(n=> Number.isNaN(n))) return null;
    return { r:p[0], g:p[1], b:p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (fg, bg)=>({
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a), a:1,
  });
  const avg = (list)=> list.reduce((s, x)=> ({ r:s.r + x.r, g:s.g + x.g, b:s.b + x.b, a:1 }), { r:0, g:0, b:0, a:1 });
  const div = (c, n)=> ({ r:c.r / n, g:c.g / n, b:c.b / n, a:1 });
  // 一层背景：纯色 → 直接合成；渐变 → 各色标分别合成到下层后取平均（近似色）
  const layerColor = (cs, base)=>{
    const c = parse(cs.backgroundColor);
    const grad = (cs.backgroundImage && cs.backgroundImage !== 'none')
      ? [...cs.backgroundImage.matchAll(/rgba?\([^)]+\)/g)].map(x=> parse(x[0])).filter(Boolean) : [];
    if(grad.length){
      const mixed = div(avg(grad.map(s=> over(s, base))), grad.length);
      return (c && c.a > 0) ? over(c, mixed) : mixed;
    }
    return (c && c.a > 0) ? over(c, base) : base;
  };
  const lin = (v)=>{ v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const lum = (c)=> 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
  const ratio = (a, b)=>{ const la = lum(a), lb = lum(b); const hi = Math.max(la, lb), lo = Math.min(la, lb); return (hi + 0.05) / (lo + 0.05); };
  const rgb = (c)=> `rgb(${Math.round(c.r)},${Math.round(c.g)},${Math.round(c.b)})`;

  const canvasAt = (x, y)=>{
    const cv = document.getElementById('game');
    const fallback = { r:10, g:18, b:32, a:1 };
    if(!cv) return fallback;
    try{
      const ctx = cv.getContext('2d');
      if(!ctx) return fallback;
      const sx = Math.max(0, Math.min(cv.width - 1, Math.round(x * cv.width / (cv.clientWidth || 1))));
      const sy = Math.max(0, Math.min(cv.height - 1, Math.round(y * cv.height / (cv.clientHeight || 1))));
      const d = ctx.getImageData(sx, sy, 1, 1).data;
      return { r:d[0], g:d[1], b:d[2], a:1 };
    }catch(e){ return fallback; }
  };

  const rectOf = (sel)=>{
    const e = document.querySelector(sel);
    if(!e) return null;
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return { sel, x:+r.x.toFixed(2), y:+r.y.toFixed(2), w:+r.width.toFixed(2), h:+r.height.toFixed(2),
      cx:+(r.x + r.width / 2).toFixed(2), cy:+(r.y + r.height / 2).toFixed(2),
      display: cs.display, visibility: cs.visibility, font: cs.fontSize, opacity: cs.opacity,
      scrollW: e.scrollWidth, clientW: e.clientWidth };
  };

  // 对比度：底 = 画布真实像素 → 由外到内叠祖先背景 → 叠自身背景
  const contrast = (sel, label)=>{
    const e = document.querySelector(sel);
    if(!e) return { label, missing: true };
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    const fg = parse(cs.color) || { r:238, g:244, b:255, a:1 };
    const base = canvasAt(r.x + r.width / 2, r.y + r.height / 2);
    const chain = [];
    // 只叠到 #app 为止：body / html 的背景被全屏画布盖住，不能算进可见底
    for(let node = e; node && node !== document.body && node !== document.documentElement; node = node.parentElement) chain.push(node);
    let bg = base;
    for(let i = chain.length - 1; i >= 0; i--) bg = layerColor(getComputedStyle(chain[i]), bg);
    return { label, sel, ratio: Math.round(ratio(fg, bg) * 100) / 100,
      fg: rgb(fg), bg: rgb(bg), canvas: rgb(base), font: cs.fontSize, weight: cs.fontWeight };
  };

  window.__ux = {
    rectOf, contrast, canvasAt, rgb,
    stickDown(x, y){
      const cv = document.getElementById('game');
      cv.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, pointerType:'touch', clientX:x, clientY:y, bubbles:true, cancelable:true, isPrimary:true }));
    },
    stickMove(x, y){
      const cv = document.getElementById('game');
      cv.dispatchEvent(new PointerEvent('pointermove', { pointerId: 9, pointerType:'touch', clientX:x, clientY:y, bubbles:true, cancelable:true, isPrimary:true }));
    },
    stickUp(x, y){
      const cv = document.getElementById('game');
      cv.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, pointerType:'touch', clientX:x, clientY:y, bubbles:true }));
    },
    // 朝目标点推进一步：屏幕输入 = 世界方向按 -camYaw 逆变换（对应 main.js 的旋转公式）
    drive(ox, oy, tx, ty, mag){
      const g = window.__game, p = g.player;
      const dx = tx - p.x, dy = ty - p.y;
      const m = Math.hypot(dx, dy) || 1;
      const nx = dx / m, ny = dy / m;
      const a = -g.getCam().yaw, ca = Math.cos(a), sa = Math.sin(a);
      const mx = nx * ca + ny * sa;
      const my = -nx * sa + ny * ca;
      window.__ux.stickMove(ox + mx * mag, oy + my * mag);
      return { nx, ny };
    },
    player(){ const p = window.__game.player; return { x: Math.round(p.x), y: Math.round(p.y) }; },
    npc(id){
      const g = window.__game;
      const p = g.world.pois.find(q=> q.type === 'npc' && q.npc === id);
      if(!p) return null;
      const px = (p.tx + 0.5) * g.world.ts, py = (p.ty + 0.5) * g.world.ts;
      return { px, py, dist: Math.round(Math.hypot(px - g.player.x, py - g.player.y)), name: p.name };
    },
    poiSummary(){
      const g = window.__game;
      return g.world.pois.filter(p=> p.type === 'npc').map(p=>({ id: p.npc, name: p.name,
        dist: Math.round(Math.hypot((p.tx + 0.5) * g.world.ts - g.player.x, (p.ty + 0.5) * g.world.ts - g.player.y)) }));
    },
    tut(){
      const b = document.getElementById('tutBar'), s = document.getElementById('tutStep'), t = document.getElementById('tutText');
      return { visible: b ? !b.classList.contains('hidden') && getComputedStyle(b).display !== 'none' : false,
        step: s ? s.textContent : '', text: t ? t.textContent : '' };
    },
    dlg(){
      const d = document.querySelector('.dlgwrap'), n = document.querySelector('.dlgname'), x = document.querySelector('.dlgtext');
      return { open: !!d, name: n ? n.textContent.replace(/\s+/g, ' ').trim() : '', text: x ? x.textContent.trim() : '' };
    },
    // 测试内可见性覆盖：updateHUD 每 0.12s 会把空 Boss 血条 / 教程条重新藏起来
    forceBars(){
      if(document.getElementById('uxForce')) return;
      const st = document.createElement('style');
      st.id = 'uxForce';
      st.textContent = '#bossBar.hidden{display:block!important}#tutBar.hidden{display:flex!important}';
      document.head.appendChild(st);
    },
  };
};

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'],
  { cwd: '/root/workspace/games/primal-echo', stdio: 'ignore' });
await sleep(1800);

const browser = await puppeteer.launch({
  executablePath: EXEC, headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage',
    '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu',
    '--js-flags=--max-old-space-size=320', '--mute-audio', '--force-device-scale-factor=1'],
});

const KEY_ACTS = [
  ['attack',  '攻击「攻」'],
  ['skill',   '战技「E」'],
  ['burst',   '爆发「Q」'],
  ['dodge',   '闪避「闪」'],
  ['interact','互动「F」'],
  ['heavy',   '重击「重」'],
  ['more',    '更多「⋯」'],
];

async function newPage(vp, errTag){
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on('pageerror', e=> errors.push(errTag + ' pageerror: ' + e.message));
  await page.evaluateOnNewDocument(INJECT);
  await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await sleep(1300);
  return page;
}

async function enterGame(page, name){
  await page.evaluate(()=>{ try{ localStorage.clear(); }catch(e){} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(1600);
  await page.evaluate(()=>{
    const r = document.getElementById('rotateScreen');
    if(r && getComputedStyle(r).display !== 'none') document.getElementById('btnStayPortrait')?.click();
  });
  await sleep(350);
  await page.evaluate(()=>{ document.getElementById('btnEnter')?.click(); });
  await sleep(550);
  await page.type('#nameInput', name).catch(()=>{});
  await page.evaluate(()=>{ document.getElementById('btnCreate')?.click(); });
  await sleep(1500);
  await page.evaluate(()=>{ document.getElementById('tipsOk')?.click(); });
  await sleep(450);
}

// ── 单视口审查 ────────────────────────────────────────
async function auditViewport(page, vp, tag){
  console.log(`\n── ${tag} ${vp.width}×${vp.height} ──`);
  await page.evaluate(()=> window.__ux.forceBars());
  await sleep(300);

  const m = await page.evaluate(()=>{
    const U = window.__ux;
    const btn = {};
    for(const k of ['attack','skill','burst','dodge','interact','heavy','more']) btn[k] = U.rectOf(`[data-act="${k}"]`);
    document.getElementById('moreMenu')?.classList.remove('hidden');   // 展开 ⋯ 菜单才能量到真实尺寸
    const moreMenuItems = [...document.querySelectorAll('#moreMenu .act')].map(e=>{
      const r = e.getBoundingClientRect();
      return { t: e.textContent.trim(), w:+r.width.toFixed(1), h:+r.height.toFixed(1),
        x:+r.x.toFixed(1), y:+r.y.toFixed(1), inView: r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight };
    });
    document.getElementById('moreMenu')?.classList.add('hidden');
    return {
      vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
      touch: document.body.classList.contains('touch'),
      portraitCls: document.body.classList.contains('portrait'),
      btn,
      stick: U.rectOf('#stick'),
      actions: U.rectOf('#actions'),
      minimap: U.rectOf('.minimap-wrap'),
      bars: { tutBar: U.rectOf('#tutBar'), questBar: U.rectOf('#questBar'), partyBar: U.rectOf('#partyBar'), bossBar: U.rectOf('#bossBar') },
      moreMenuItems,
      hudOverflow: (()=>{
        let worst = 0, who = '';
        for(const sel of ['.hud-left', '#partyBar', '#questBar', '#tutBar', '#actions']){
          const e = document.querySelector(sel); if(!e) continue;
          const over = e.getBoundingClientRect().right - innerWidth;
          if(over > worst){ worst = over; who = sel; }
        }
        return { worst:+worst.toFixed(1), who };
      })(),
      tut: window.__ux.tut(),
    };
  });

  const N = numbers[tag] = { vw: m.vw, vh: m.vh, touch: m.touch, buttons: {}, contrast: {}, barPairs: {}, stick: m.stick };
  N.barRects = {};
  for(const [k, r] of Object.entries(m.bars)){
    if(r) N.barRects[k] = { x: n1(r.x), y: n1(r.y), w: n1(r.w), h: n1(r.h) };
  }
  N.btnRects = {};
  for(const [k, r] of Object.entries(m.btn)){
    if(r) N.btnRects[k] = { x: n1(r.x), y: n1(r.y), w: n1(r.w), h: n1(r.h) };
  }

  // 1) 触摸尺寸
  for(const [key, label] of KEY_ACTS){
    const r = m.btn[key];
    if(!r){ rec('P0', false, `${tag} 主要键存在：${label}`, 'DOM 里找不到'); continue; }
    const ok = r.w >= 44 && r.h >= 44;
    N.buttons[key] = `${n1(r.w)}×${n1(r.h)}`;
    rec('P0', ok, `${tag} 触摸尺寸 ≥44×44：${label}`,
      `${n1(r.w)}×${n1(r.h)} CSS px${ok ? '' : `（矮/窄了 ${n1(44 - Math.min(r.w, r.h))} px）`}`);
  }

  // 拇指落点：主攻键应当是离右下角最近的大键
  const gapRight = m.btn.attack ? m.vw - (m.btn.attack.x + m.btn.attack.w) : null;
  N.attackGapRight = n1(gapRight);
  rec('P1', gapRight !== null && gapRight <= 96, `${tag} 攻击键靠近右下拇指落点（距右边缘 ≤96px）`,
    `实测 ${n1(gapRight)} px｜爆发键距右 ${n1(m.btn.burst ? m.vw - (m.btn.burst.x + m.btn.burst.w) : NaN)} px`);

  // 2) 攻击键 vs 摇杆区（左下 50%×50%）
  const zone = { x: 0, y: m.vh / 2, w: m.vw / 2, h: m.vh / 2 };
  const inZone = inter(m.btn.attack, zone);
  const vsStick = inter(m.btn.attack, m.stick);
  N.attackInZone = inZone;
  N.attackVsStick = vsStick;
  rec('P0', inZone === 0, `${tag} 攻击键不压摇杆区（左下 50%×50%）`,
    inZone === 0 ? '相交 0 px²'
      : `相交 ${inZone} px²｜攻击键 x=${n1(m.btn.attack.x)}–${n1(m.btn.attack.x + m.btn.attack.w)}，`
        + `区右边界 x=${n1(m.vw / 2)}；攻击键 y=${n1(m.btn.attack.y)}–${n1(m.btn.attack.y + m.btn.attack.h)}`
        + `｜与摇杆本体相交 ${vsStick} px²`);

  // 3) 四条 HUD 互不重叠
  const pairs = [['tutBar','questBar'], ['tutBar','partyBar'], ['tutBar','bossBar'],
                 ['questBar','partyBar'], ['questBar','bossBar'], ['partyBar','bossBar']];
  const nm = { tutBar:'教程条', questBar:'任务条', partyBar:'队伍栏', bossBar:'Boss 血条' };
  for(const [a, b] of pairs){
    const area = inter(m.bars[a], m.bars[b]);
    N.barPairs[`${a}×${b}`] = area;
    rec('P0', area < 200, `${tag} ${nm[a]} × ${nm[b]} 相交 <200px²`, `${area} px²`);
  }
  // 教程条压小地图（不在四条里，但同属 HUD 顶部）
  const mapHit = inter(m.bars.tutBar, m.minimap);
  N.tutVsMinimap = mapHit;
  rec('P1', mapHit < 200, `${tag} 教程条不压小地图`, `${mapHit} px²`);
  // 教程条与 Boss 血条间距（视觉拥挤度）
  const gapTB = (m.bars.tutBar && m.bars.bossBar) ? (()=>{
    const t = m.bars.tutBar, b = m.bars.bossBar;
    const below = b.y - (t.y + t.h);      // Boss 条在教程条下方
    const above = t.y - (b.y + b.h);      // Boss 条在教程条上方
    return Math.max(below, above);
  })() : null;
  N.tutBossGap = gapTB;
  rec('P2', gapTB === null || gapTB >= 8, `${tag} 教程条与 Boss 血条垂直间距 ≥8px`, `实测 ${n1(gapTB)} px`);
  const gapTQ = (m.bars.tutBar && m.bars.questBar)
    ? Math.max(m.bars.questBar.y - (m.bars.tutBar.y + m.bars.tutBar.h),
               m.bars.tutBar.y - (m.bars.questBar.y + m.bars.questBar.h)) : null;
  N.tutQuestGap = gapTQ;
  rec('P2', gapTQ !== null && gapTQ >= 8, `${tag} 教程条与任务条垂直间距 ≥8px`,
    `实测 ${n1(gapTQ)} px（负数=重叠）`);
  // 教程条文字是否被裁
  const tutFit = m.bars.tutBar ? m.bars.tutBar.scrollW - m.bars.tutBar.clientW : 0;
  rec('P2', tutFit <= 1, `${tag} 教程条文字未被横向裁切`, `scrollWidth−clientWidth=${tutFit} px`);

  // 4) 对比度
  const targets = [
    ['#questBar', '任务条正文'], ['#questBar .qt', '任务条标题'],
    ['#partyBar .pc .nm', '队伍栏名字'], ['#partyBar .pc .nm i', '队伍栏等级'],
    ['#tutBar', '教程条文字'], ['#tutBar b', '教程条步数'],
    ['#bossBar .bn', 'Boss 名称'], ['#locName', '地名标签'],
    ['.res .pill', '资源胶囊'], ['[data-act="attack"]', '攻击键字'],
    ['[data-act="interact"]', 'F 键字'], ['[data-act="skill"]', '战技键字'],
  ];
  for(const [sel, label] of targets){
    const c = await page.evaluate((s, l)=> window.__ux.contrast(s, l), sel, label);
    if(c.missing){ rec('P1', false, `${tag} 对比度取样：${label}`, sel + ' 不存在'); continue; }
    N.contrast[label] = { ratio: c.ratio, fg: c.fg, bg: c.bg, canvas: c.canvas, font: c.font };
    rec('P0', c.ratio >= 4.5, `${tag} 对比度 ≥4.5:1：${label}`,
      `${c.ratio}:1（${c.font}｜前景 ${c.fg}｜背景≈${c.bg}｜画布 ${c.canvas}）`);
  }

  // 5) 次级键与 HUD 边界
  const smallMore = m.moreMenuItems.filter(x=> x.w < 44 || x.h < 44);
  N.moreMenu = m.moreMenuItems;
  rec('P1', smallMore.length === 0, `${tag} ⋯ 菜单内次级键 ≥44×44`,
    smallMore.length ? smallMore.map(x=> `${x.t} ${x.w}×${x.h}${x.inView ? '' : '(出屏)'}`).join(' / ')
      : `全部达标（${m.moreMenuItems.map(x=> x.w + '×' + x.h).join(' ')}）`);
  const outView = m.moreMenuItems.filter(x=> !x.inView);
  rec('P1', outView.length === 0, `${tag} ⋯ 菜单展开后不超出视口`,
    outView.length ? outView.map(x=> `${x.t}@${x.x},${x.y}`).join(' / ') : '全部在屏内');
  rec('P1', m.hudOverflow.worst <= 0.5, `${tag} HUD 不超出视口右边`,
    `最大溢出 ${m.hudOverflow.worst} px${m.hudOverflow.who ? '（' + m.hudOverflow.who + '）' : ''}`);
  const smallFont = parseFloat(m.btn.interact?.font || '0');
  N.smallFont = smallFont;
  rec('P2', smallFont >= 11, `${tag} 次级键字号 ≥11px`, `实测 ${m.btn.interact?.font}`);

  // 6) 面板：无横向溢出 + 可垂直滚动
  for(const [act, label] of [['menu','设置'], ['wish','祈愿']]){
    await page.evaluate((a)=> document.querySelector(`[data-act="${a}"]`)?.click(), act);
    await sleep(500);
    const pm = await page.evaluate(()=>{
      const p = document.querySelector('#overlayRoot .panel');
      if(!p) return null;
      const r = p.getBoundingClientRect();
      let inner = 0, who = '';
      for(const e of p.querySelectorAll('*')){
        const rr = e.getBoundingClientRect();
        if(rr.width === 0 || rr.height === 0) continue;
        const over = rr.right - r.right;
        if(over > inner){ inner = over; who = (e.className && String(e.className).slice(0, 22)) || e.tagName; }
      }
      const before = p.scrollTop;
      p.scrollTop = 1e6;
      const after = p.scrollTop;
      p.scrollTop = before;
      return { title: (p.querySelector('h2')?.textContent || '').slice(0, 20),
        w:+r.width.toFixed(1), h:+r.height.toFixed(1), sw: p.scrollWidth, cw: p.clientWidth,
        sh: p.scrollHeight, ch: p.clientHeight, scrolled:+after.toFixed(1),
        overflowY: getComputedStyle(p).overflowY, inner:+inner.toFixed(1), who };
    });
    if(!pm){ rec('P0', false, `${tag} 面板可打开：${label}`, '没有 #overlayRoot .panel'); continue; }
    const ox = Math.max(0, pm.sw - pm.cw);
    (N.panels = N.panels || {})[label] = { w: pm.w, h: pm.h, ox, inner: pm.inner, sh: pm.sh, ch: pm.ch, scrolled: pm.scrolled };
    rec('P0', ox <= 2, `${tag} ${label}面板无横向溢出`, `scrollWidth−clientWidth=${ox} px（面板 ${pm.w}×${pm.h}）`);
    rec('P0', pm.inner <= 2, `${tag} ${label}面板内元素不越出右边`, `最大越界 ${pm.inner} px${pm.who ? '（.' + pm.who + '）' : ''}`);
    const scrollOk = pm.sh <= pm.ch + 2 ? true : pm.scrolled > 0;
    rec('P0', scrollOk, `${tag} ${label}面板内容可垂直滚动`,
      `内容高 ${pm.sh} / 可见 ${pm.ch}｜scrollTop 实测 ${pm.scrolled}｜overflow-y=${pm.overflowY}`);
    await page.screenshot({ path: `${OUT}/${tag}-panel-${act}.png` });
    await page.keyboard.press('Escape');
    await sleep(280);
  }

  await page.screenshot({ path: `${OUT}/${tag}-hud.png` });
  console.log(`  教程条：${m.tut.visible ? m.tut.step + ' ' + m.tut.text : '（隐藏）'}`);
  const rr = (r)=> r ? `x${n1(r.x)} y${n1(r.y)} ${n1(r.w)}×${n1(r.h)}` : '—';
  console.log(`  矩形｜教程条 ${rr(m.bars.tutBar)}｜任务条 ${rr(m.bars.questBar)}｜队伍栏 ${rr(m.bars.partyBar)}｜Boss ${rr(m.bars.bossBar)}｜摇杆 ${rr(m.stick)}`);
}

// ── 新手前 60 秒 ─────────────────────────────────────
async function onboardingFlow(page){
  console.log('\n── 新手前 60 秒真实流程（860×420）──');
  const t0 = Date.now();
  const marks = [];
  const mark = (name, ms)=>{ const t = ms ?? (Date.now() - t0); marks.push({ name, ms: t }); console.log(`   ${String(t).padStart(5)} ms  ${name}`); return t; };

  await page.evaluateOnNewDocument(()=>{ try{ localStorage.clear(); }catch(e){} });
  await page.goto(`${BASE}/index.html`, { waitUntil: 'domcontentloaded', timeout: 25000 });
  const firstFrame = await page.evaluate(()=> new Promise(res=>{
    const iv = setInterval(()=>{ if(window.__game && window.__game.firstFrameAt){ clearInterval(iv); res(window.__game.firstFrameAt); } }, 50);
    setTimeout(()=>{ clearInterval(iv); res(-1); }, 9000);
  }));
  mark('首帧完成（firstFrameAt=' + firstFrame + 'ms）');

  let t = Date.now();
  await page.evaluate(()=>{ document.getElementById('btnEnter')?.click(); });
  await page.waitForFunction(()=>{ const s = document.getElementById('createScreen'); return s && !s.classList.contains('hidden'); }, { timeout: 6000 }).catch(()=>{});
  mark('标题→建号页（点击响应 ' + (Date.now() - t) + 'ms）');

  await page.type('#nameInput', '体验员');
  t = Date.now();
  await page.evaluate(()=>{ document.getElementById('btnCreate')?.click(); });
  await page.waitForFunction(()=>{
    const h = document.getElementById('tutBar');
    return h && !h.classList.contains('hidden') && window.__game && window.__game.player;
  }, { timeout: 9000 }).catch(()=>{});
  mark('建号→进入世界（' + (Date.now() - t) + 'ms，教程条出现）');
  const tut0 = await page.evaluate(()=> window.__ux.tut());
  console.log(`   教程条初始：${tut0.step} ${tut0.text}`);
  // 出生点的 F 会先指向谁（新手第 4 步要求「走近岚按 F」）
  const spawnPoi = await page.evaluate(()=>{
    const g = window.__game;
    const list = g.world.pois
      .filter(p=> !['boss','plate','prop','camp'].includes(p.type))
      .filter(p=> !(p.type === 'chest' && p.opened) && !(p.type === 'totem' && p.lit))
      .map(p=> ({ type: p.type, npc: p.npc || '', name: p.name || '',
        d: Math.round(Math.hypot((p.tx + 0.5) * g.world.ts - g.player.x, (p.ty + 0.5) * g.world.ts - g.player.y)) }))
      .sort((a, b)=> a.d - b.d);
    return list[0] || null;
  });
  if(spawnPoi) console.log(`   出生点 78px 内最近的 F 目标：${spawnPoi.type}${spawnPoi.npc ? '/' + spawnPoi.npc : ''} ${spawnPoi.d}px`);
  // 交互优先级：范围内有 NPC 时必须优先 NPC；只有 NPC 不在范围内才轮到锚点
  const priorityOk = await page.evaluate(()=>{
    const g = window.__game;
    const pr = g.getPrompt ? g.getPrompt() : null;
    const near = (p)=> Math.round(Math.hypot((p.tx+0.5)*g.world.ts - g.player.x, (p.ty+0.5)*g.world.ts - g.player.y));
    const npcMin = Math.min(...g.world.pois.filter(p=> p.type==='npc').map(near));
    const otherMin = Math.min(...g.world.pois.filter(p=> !['boss','plate','prop','camp','npc'].includes(p.type)).map(near));
    return { prompt: pr, npcMin, otherMin,
             ok: !pr || pr.type === 'npc' || npcMin > 220 };
  });
  rec('P2', priorityOk.ok, '出生点按 F 的优先级（任务 NPC 在 220px 内时优先对话）',
    `F 目标=${priorityOk.prompt ? priorityOk.prompt.type + (priorityOk.prompt.npc ? '/' + priorityOk.prompt.npc : '') : '无'} · NPC ${priorityOk.npcMin}px · 其它 ${priorityOk.otherMin}px`);

  t = Date.now();
  const tipsOpen = await page.evaluate(()=>{ const x = document.getElementById('tips'); return x && !x.classList.contains('hidden'); });
  await page.evaluate(()=>{ document.getElementById('tipsOk')?.click(); });
  await page.waitForFunction(()=> document.getElementById('tips')?.classList.contains('hidden'), { timeout: 4000 }).catch(()=>{});
  mark('关闭手势说明卡（' + (Date.now() - t) + 'ms）' + (tipsOpen ? '' : '｜未弹出'));

  // 移动
  const box = await page.evaluate(()=> ({ vw: innerWidth, vh: innerHeight }));
  const ox = Math.round(box.vw * 0.20), oy = Math.round(box.vh * 0.72);
  const p0 = await page.evaluate(()=> window.__ux.player());
  t = Date.now();
  await page.evaluate((x, y)=> window.__ux.stickDown(x, y), ox, oy);
  await page.evaluate((x, y)=> window.__ux.stickMove(x + 62, y), ox, oy);
  await sleep(700);
  const p1 = await page.evaluate(()=> window.__ux.player());
  const moveMs = Date.now() - t;
  const dist1 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
  rec('P0', dist1 > 30, '摇杆：左下 20%/72% 处按下拖动，角色按方向移动',
    `${Math.round(dist1)} 世界 px / ${moveMs}ms｜(${p0.x},${p0.y}) → (${p1.x},${p1.y})`);
  mark('首次移动生效（' + moveMs + 'ms）');
  const tut1 = await page.evaluate(()=> window.__ux.tut());
  rec('P1', tut1.step === '2/4', '教程条随移动推进到 2/4', `当前 ${tut1.step} ${tut1.text}`);

  // 攻击
  t = Date.now();
  await page.evaluate(()=> document.querySelector('[data-act="attack"]').click());
  await sleep(220);
  const atk = await page.evaluate(()=> ({ cd: window.__game.player.atkCd, tut: window.__ux.tut() }));
  const atkMs = Date.now() - t;
  mark('首次攻击（' + atkMs + 'ms）');
  rec('P0', atk.tut.step === '3/4', '点「攻」推进教程到 3/4', `当前 ${atk.tut.step} ${atk.tut.text}｜atkCd=${n1(atk.cd)}`);

  // 元素战技 E（教程第 3 步明确要求的键）
  t = Date.now();
  await page.evaluate(()=> document.querySelector('[data-act="skill"]').click());
  await sleep(240);
  const sk = await page.evaluate(()=> ({ tut: window.__ux.tut(),
    cd: window.__game.combat.cd[window.__game.state.party[0] + '_skill'] || 0 }));
  const skMs = Date.now() - t;
  mark('按 E 释放战技（' + skMs + 'ms）');
  rec('P0', sk.cd > 0 && sk.tut.step === '4/4', '点 E 释放元素战技并推进教程到 4/4',
    `技能 CD=${n1(sk.cd, 2)}s｜教程 ${sk.tut.step} ${sk.tut.text}`);

  // 走向岚
  const npcs0 = await page.evaluate(()=> window.__ux.poiSummary());
  console.log('   场上 NPC：' + npcs0.map(n=> `${n.name}(${n.id}) ${n.dist}px`).join(' / '));
  await page.evaluate((x, y)=> window.__ux.stickDown(x, y), ox, oy);
  t = Date.now();
  let last = await page.evaluate(()=> window.__ux.player());
  let best = null, stall = 0, reached = false;
  for(let i = 0; i < 85; i++){
    const npc = await page.evaluate(()=> window.__ux.npc('lan'));
    if(!npc) break;
    best = npc;
    if(npc.dist <= 70){ reached = true; break; }
    await page.evaluate((x, y, tx, ty)=> window.__ux.drive(x, y, tx, ty, 70), ox, oy, npc.px, npc.py);
    await sleep(200);
    const cur = await page.evaluate(()=> window.__ux.player());
    if(Math.hypot(cur.x - last.x, cur.y - last.y) < 2) stall++; else stall = 0;
    last = cur;
    if(stall > 12) break;
  }
  await page.evaluate((x, y)=> window.__ux.stickUp(x, y), ox, oy);
  const walkMs = Date.now() - t;
  mark('摇杆走到岚（' + walkMs + 'ms）');
  rec('P0', reached, '摇杆能走到 NPC「岚」的 78px 互动半径内',
    best ? `终点距离 ${best.dist} 世界 px｜耗时 ${walkMs} ms${stall > 12 ? '｜中途被地形卡住' : ''}` : '场上没有 lan');

  // F 对话
  t = Date.now();
  await page.evaluate(()=> document.querySelector('[data-act="interact"]').click());
  const dlgOk = await page.waitForFunction(()=> !!document.querySelector('.dlgwrap'), { timeout: 3000 }).then(()=> true).catch(()=> false);
  await sleep(200);
  const dlg = await page.evaluate(()=> window.__ux.dlg());
  const fMs = Date.now() - t;
  mark('按 F 触发对话（' + fMs + 'ms）');
  rec('P0', dlgOk && dlg.text.length > 0, '按 F 弹出对话框',
    dlgOk ? `${dlg.name}｜${dlg.text.slice(0, 28)}…｜${fMs} ms` : '3s 内没有 .dlgwrap');

  let turns = 0;
  for(; turns < 14; turns++){
    await page.evaluate(()=>{ document.querySelector('.dlgwrap')?.click(); });
    await sleep(180);
    if(!(await page.evaluate(()=> !!document.querySelector('.dlgwrap')))) break;
  }
  mark('对话读完退出（共 ' + (turns + 1) + ' 段）');
  await sleep(400);
  const tutF = await page.evaluate(()=> window.__ux.tut());
  rec('P1', tutF.step === '4/4' || !tutF.visible, '读完对话后教程条到 4/4 或收起',
    tutF.visible ? `当前 ${tutF.step} ${tutF.text}` : '已收起');
  await page.screenshot({ path: `${OUT}/flow-dialog.png` });

  const total = Date.now() - t0;
  rec('P0', total <= 60000, '新手前 60 秒流程走完（进入→建号→关卡→移动→攻击→F 对话）',
    `实测 ${(total / 1000).toFixed(1)} s（脚本自动操作，真人约 1.5–2×）`);
  numbers.flow = { totalMs: total, firstFrame, marks, npcDist: npcs0, dlgName: dlg.name, dlgTurns: turns + 1 };
}

let errors = [];
try{
  // 视口 A：竖屏继续玩 390×844
  {
    const page = await newPage({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, 'portrait');
    await enterGame(page, '竖屏员');
    const rot = await page.evaluate(()=> ({ touch: document.body.classList.contains('touch'), portrait: document.body.classList.contains('portrait') }));
    rec('P1', rot.touch, '竖屏：识别为触摸设备（body.touch，摇杆可见）', JSON.stringify(rot));
    await auditViewport(page, { width: 390, height: 844 }, 'portrait');
    await page.close();
  }

  // 视口 B：横屏主目标 860×420
  {
    const page = await newPage({ width: 860, height: 420, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, 'landscape');
    await enterGame(page, '横屏员');
    await auditViewport(page, { width: 860, height: 420 }, 'landscape');
    await page.close();
  }

  // 新手 60 秒（干净存档）
  {
    const page = await newPage({ width: 860, height: 420, deviceScaleFactor: 1, isMobile: true, hasTouch: true }, 'flow');
    page.on('console', msg=>{ if(msg.type() === 'error') errors.push('flow console: ' + msg.text()); });
    await onboardingFlow(page);
    await page.close();
  }

  rec('P1', errors.length === 0, '全程零 JS 报错', errors.slice(0, 3).join(' | '));
} finally {
  await browser.close();
  server.kill();
}

// ── 汇总 ────────────────────────────────────────────
const severe = fails.filter(f=> f.sev === 'P0');
const mid = fails.filter(f=> f.sev === 'P1');
const soft = fails.filter(f=> f.sev === 'P2');
console.log('\n──────── UX 审查汇总 ────────');
console.log(`通过 ${summary.pass} 项｜P0 失败 ${summary.P0}｜P1 失败 ${summary.P1}｜P2 失败 ${summary.P2}`);
for(const [name, list] of [['P0', severe], ['P1', mid], ['P2', soft]]){
  if(!list.length) continue;
  console.log(`\n${name} 明细：`);
  for(const f of list) console.log(`  ✗ ${f.msg}\n      ${f.detail}`);
}

const key = {
  landscape: numbers.landscape && {
    buttons: numbers.landscape.buttons,
    btnRects: numbers.landscape.btnRects,
    barRects: numbers.landscape.barRects,
    stick: numbers.landscape.stick,
    contrast: Object.fromEntries(Object.entries(numbers.landscape.contrast).map(([k, v])=> [k, v.ratio])),
    barPairs: numbers.landscape.barPairs,
    panels: numbers.landscape.panels,
    tutVsMinimap: numbers.landscape.tutVsMinimap,
    tutBossGap: numbers.landscape.tutBossGap,
    moreMenu: numbers.landscape.moreMenu,
  },
  portrait: numbers.portrait && {
    buttons: numbers.portrait.buttons,
    btnRects: numbers.portrait.btnRects,
    barRects: numbers.portrait.barRects,
    stick: numbers.portrait.stick,
    contrast: Object.fromEntries(Object.entries(numbers.portrait.contrast).map(([k, v])=> [k, v.ratio])),
    barPairs: numbers.portrait.barPairs,
    attackInZone: numbers.portrait.attackInZone,
    attackVsStick: numbers.portrait.attackVsStick,
    panels: numbers.portrait.panels,
    tutVsMinimap: numbers.portrait.tutVsMinimap,
  },
  flow: numbers.flow || null,
};
writeFileSync(`${OUT}/ux-numbers.json`, JSON.stringify(key, null, 2));
console.log(`\n实测数字：${OUT}/ux-numbers.json｜截图：${OUT}/`);
console.log(fails.length ? `✗ ${fails.length} 项失败（P0 ${summary.P0}／P1 ${summary.P1}／P2 ${summary.P2}）` : 'UX 审查通过 ✅');
process.exit(fails.some(f=> f.sev !== 'P2') ? 1 : 0);
