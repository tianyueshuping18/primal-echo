// 真浏览器 UI 巡游：把每个面板都用真实点击走一遍，抓 DOM 层错误
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
let puppeteer = null;
try{ puppeteer = (await import('puppeteer')).default; }catch(e){}
if(!puppeteer){ console.log('未安装 puppeteer，跳过 UI 巡游'); process.exit(0); }

const EXEC = '/root/.cache/puppeteer/chrome/linux_arm-160.0.8195.19/chrome-linux-arm64/chrome';
if(!existsSync(EXEC)){ console.log('未安装 Chromium，跳过 UI 巡游'); process.exit(0); }

const PORT = 8151;
const OUT = '/tmp/pe-shots';
mkdirSync(OUT, { recursive: true });
const fails = [];
const ok = (m, x='')=> console.log('✓ ' + m + (x?'  '+x:''));
const bad = (m, x='')=> { fails.push(m); console.log('✗ ' + m + (x?'  '+x:'')); };
const check = (c, m, x='')=> c ? ok(m, x) : bad(m, x);

const server = spawn('python3', ['-m','http.server', String(PORT), '--bind','127.0.0.1'], { cwd:'/root/workspace/games/primal-echo', stdio:'ignore' });
const sleep = ms=> new Promise(r=>setTimeout(r, ms));
await sleep(2000);

const browser = await puppeteer.launch({ executablePath: EXEC, headless: 'new',
  args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const errors = [];
try{
  const page = await browser.newPage();
  await page.setViewport({ width: 820, height: 420, deviceScaleFactor: 1 });
  page.on('pageerror', e=> errors.push('pageerror: ' + e.message));
  page.on('console', m=>{ if(m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil: 'domcontentloaded' });
  await sleep(1200);
  await page.click('#btnEnter'); await sleep(400);
  await page.type('#nameInput', '巡游员');
  await page.click('#btnCreate'); await sleep(900);
  // 首次进入的手势说明
  const tipsShown = await page.evaluate(()=>{
    const t = document.getElementById('tips');
    return t ? !t.classList.contains('hidden') : false;
  });
  check(tipsShown, '新手：首次进入弹出手势说明');
  await page.click('#tipsOk').catch(()=>{});
  await sleep(300);
  const tipsGone = await page.evaluate(()=> document.getElementById('tips').classList.contains('hidden'));
  check(tipsGone, '新手：点「知道了」后说明收起');

  // 通过菜单按钮逐个打开面板
  const panels = [
    ['#btnDaily','每日委托'], ['#btnAch','成就'], ['#btnTrial','深渊回廊'],
    ['#btnGuide','新手引导'], ['#btnSide','支线目标'], ['#btnRecall','首领回忆'],
    ['#btnCodex','资料馆'],
  ];
  for(const [sel, name] of panels){
    await page.keyboard.press('Escape'); await sleep(250);
    await page.evaluate(()=> { const x = document.querySelector('.x[data-close]'); if(x) x.click(); });
    await sleep(150);
    // 从 HUD 的菜单键进入设置
    await page.evaluate(()=> { document.querySelector('[data-act="menu"]').click(); });
    await sleep(350);
    const clicked = await page.evaluate((s)=>{ const b = document.querySelector(s); if(!b) return false; b.click(); return true; }, sel);
    await sleep(350);
    const title = await page.evaluate(()=> {
      const h = document.querySelector('#overlayRoot .panel h2');
      return h ? h.textContent : '';
    });
    check(clicked && title.length > 0, '面板可用：' + name, title);
    if(name === '资料馆'){
      // 切换五个 tab
      const tabs = await page.evaluate(()=>{
        const ts = [...document.querySelectorAll('#overlayRoot .tab')];
        return ts.map(t=> t.textContent);
      });
      check(tabs.length >= 5, '资料馆：分页齐全', tabs.join('/'));
      for(let i=0;i<tabs.length;i++){
        await page.evaluate((idx)=>{ document.querySelectorAll('#overlayRoot .tab')[idx].click(); }, i);
        await sleep(120);
      }
    }
    if(name === '深渊回廊'){
      await page.evaluate(()=>{ const b = [...document.querySelectorAll('#overlayRoot button')].find(x=> x.textContent.includes('进入回廊')); if(b) b.click(); });
      await sleep(700);
      const waveOrActive = await page.evaluate(()=> !!window.__game.trial.active);
      check(waveOrActive, '深渊回廊：可进入');
      await page.evaluate(()=> window.__game.endTrial());
      await sleep(300);
    }
  }

  // 2D/3D 切换按钮：应当写入偏好并重载页面
  await page.evaluate(()=>{ document.querySelector('[data-act="menu"]').click(); });
  await sleep(300);
  await Promise.all([
    page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(()=>{}),
    page.evaluate(()=>{ const b = document.querySelector('#btnMode'); if(b) b.click(); }),
  ]);
  await sleep(1200);
  const mode = await page.evaluate(()=>{ try{ return localStorage.getItem('pe.mode'); }catch(e){ return null; } });
  check(mode === '3d' || mode === '2d', '2D/3D 切换：写入偏好并重载', 'pe.mode=' + mode);
  await page.evaluate(()=>{ try{ localStorage.setItem('pe.mode','2d'); }catch(e){} });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await sleep(1000);
  await page.evaluate(()=>{ document.getElementById('btnEnter')?.click(); });
  await sleep(500);

  // 浮动摇杆：左下角按下并拖动，角色应移动
  // 触摸必须能穿透到画布（摇杆只是视觉层）
  const hitsCanvas = await page.evaluate(()=>{
    document.body.classList.add('touch');
    const st = document.getElementById('stick');
    st.style.display = 'grid';
    const r = st.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width/2, r.top + r.height/2);
    return el && el.id;
  });
  check(hitsCanvas === 'game', '摇杆区域触摸落在画布上（不被视觉层拦截）', '命中 ' + hitsCanvas);

  const before = await page.evaluate(()=> Math.round(window.__game.player.x));
  const base = await page.evaluate(()=>{
    document.body.classList.add('touch');   // 桌面浏览器里模拟触屏设备
    const st = document.getElementById('stick');
    st.style.display = 'grid';
    const r = st.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
  });
  await page.evaluate((b)=>{
    const cv = document.getElementById('game');
    const mk = (type, x, y)=> new PointerEvent(type, { pointerId: 7, pointerType:'touch', clientX:x, clientY:y, bubbles:true, cancelable:true, isPrimary:true });
    cv.dispatchEvent(mk('pointerdown', b.x, b.y));
    cv.dispatchEvent(mk('pointermove', b.x + 60, b.y));
  }, base);
  await sleep(900);
  const after = await page.evaluate(()=> Math.round(window.__game.player.x));
  await page.evaluate((b)=>{
    const cv = document.getElementById('game');
    cv.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, pointerType:'touch', clientX:b.x + 60, clientY:b.y, bubbles:true }));
  }, base);
  check(after > before + 10, '摇杆：底座拖动向右可移动角色', `${before} → ${after}（底座 ${base.x},${base.y}）`);

  // 长按「攻」= 重击（350ms 阈值）
  await page.evaluate(()=>{ window.__game.player.stamina = 100; window.__game.combat.heavyCd = 0; });
  await page.evaluate(()=>{
    const b = document.querySelector('[data-act="attack"]');
    const r = b.getBoundingClientRect();
    const mk = (t)=> new PointerEvent(t, { pointerId: 11, pointerType:'touch', clientX:r.x+r.width/2, clientY:r.y+r.height/2, bubbles:true, cancelable:true });
    b.dispatchEvent(mk('pointerdown'));
  });
  await sleep(600);
  await page.evaluate(()=>{
    const b = document.querySelector('[data-act="attack"]');
    const r = b.getBoundingClientRect();
    b.dispatchEvent(new PointerEvent('pointerup', { pointerId: 11, pointerType:'touch', clientX:r.x+r.width/2, clientY:r.y+r.height/2, bubbles:true }));
  });
  await sleep(200);
  const heavyUsed = await page.evaluate(()=> (window.__game.combat.heavyCd || 0) > 0);
  check(heavyUsed, '长按「攻」触发重击');

  // 章节切换按钮（先假装第一章已完成）
  await page.evaluate(()=>{
    const g = window.__game;
    g.state.chains[1] = { index: g.state.chains[1] ? 6 : 6, progress: {} };
    g.state.counters[1] = { kill: 12, totem: 3, chest: 6, boss: 1, talk: { lan: 1 } };
  });
  await page.keyboard.press('KeyM'); await sleep(400);
  await page.evaluate(()=>{ const b = [...document.querySelectorAll('#overlayRoot button')].find(x=> x.textContent.includes('前往')); if(b) b.click(); });
  await sleep(800);
  const ch = await page.evaluate(()=> window.__game.state.chapter);
  check(ch === 2, '章节：从地图面板可前往第二章', 'chapter=' + ch);
  await page.screenshot({ path: OUT + '/08-chapter2.png' });

  // 祈愿流程（真实点击）
  await page.evaluate(()=>{ window.__game.state.primogems = 6000; });
  await page.keyboard.press('KeyG'); await sleep(400);
  await page.evaluate(()=>{ const b = [...document.querySelectorAll('#overlayRoot .wishbtn')][1]; if(b) b.click(); });
  await sleep(1300);
  const resultCards = await page.evaluate(()=> document.querySelectorAll('.rcard').length);
  check(resultCards >= 10, '祈愿：十连结果卡渲染', 'cards=' + resultCards);
  await page.screenshot({ path: OUT + '/09-wish.png' });

  // 离线首屏：等 Service Worker 接管后断网重载
  await page.evaluate(async ()=>{
    if('serviceWorker' in navigator){
      await navigator.serviceWorker.ready.catch(()=>{});
      await new Promise(r=> setTimeout(r, 800));
    }
  });
  await page.setOfflineMode(true);
  let offlineOk = false;
  try{
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 15000 });
    await sleep(1500);
    offlineOk = await page.evaluate(()=> !!document.getElementById('titleScreen') && !!window.__game);
  }catch(e){ offlineOk = false; }
  check(offlineOk, '离线：断网仍能进入标题屏并启动游戏');
  await page.setOfflineMode(false);

  check(errors.length === 0, '全程控制台零报错', errors.slice(0,3).join(' | '));
} finally {
  await browser.close();
  server.kill();
}
console.log(fails.length ? `✗ ${fails.length} 项失败` : 'UI 巡游通过 ✅');
if(fails.length) process.exit(1);
