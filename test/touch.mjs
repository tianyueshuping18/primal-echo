// 真触摸手势验收：用 CDP 派发真实 touch 事件，验证摇杆连续移动与视角拖动
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
let puppeteer = null;
try{ puppeteer = (await import('puppeteer')).default; }catch(e){}
const EXEC = '/root/.cache/puppeteer/chrome/linux_arm-160.0.8195.19/chrome-linux-arm64/chrome';
if(!puppeteer || !existsSync(EXEC)){ console.log('缺少 Chromium/puppeteer，跳过真触摸验收'); process.exit(0); }

const PORT = 8161;
const fails = [];
const ok = (m, x='')=> console.log('✓ ' + m + (x?'  '+x:''));
const bad = (m, x='')=> { fails.push(m); console.log('✗ ' + m + (x?'  '+x:'')); };
const check = (c, m, x='')=> c ? ok(m, x) : bad(m, x);

const server = spawn('python3', ['-m','http.server', String(PORT), '--bind','127.0.0.1'], { cwd:'/root/workspace/games/primal-echo', stdio:'ignore' });
const sleep = ms=> new Promise(r=>setTimeout(r, ms));
await sleep(2200);

const browser = await puppeteer.launch({ executablePath: EXEC, headless: 'new',
  args: ['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--use-gl=swiftshader','--enable-unsafe-swiftshader','--mute-audio'] });
const errors = [];
try{
  const page = await browser.newPage();
  await page.setViewport({ width: 860, height: 420, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  page.on('pageerror', e=> errors.push(e.message));
  await page.goto(`http://127.0.0.1:${PORT}/index.html`, { waitUntil:'domcontentloaded' });
  await sleep(1400);
  const cdp = await page.createCDPSession();

  const touch = (type, points)=> cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: points.map(p=> ({ x: p.x, y: p.y, id: p.id ?? 1 })),
  });

  await page.evaluate(()=>{ document.getElementById('btnEnter')?.click(); });
  await sleep(500);
  await page.evaluate(()=>{
    document.getElementById('nameInput').value = '触屏';
    document.getElementById('btnCreate')?.click();
    document.getElementById('tipsOk')?.click();
  });
  await sleep(900);

  // 摇杆：从底座往右拖 60px，保持 1.5 秒
  const base = await page.evaluate(()=>{
    const st = document.getElementById('stick');
    st.style.display = 'grid'; document.body.classList.add('touch');
    const r = st.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
  });
  const p0 = await page.evaluate(()=> ({ x: Math.round(window.__game.player.x), y: Math.round(window.__game.player.y) }));
  await touch('touchStart', [{ x: base.x, y: base.y }]);
  await sleep(120);
  const samples = [];
  for(let i=0;i<8;i++){
    await touch('touchMove', [{ x: base.x + 70, y: base.y }]);
    await sleep(180);
    samples.push(await page.evaluate(()=> Math.round(window.__game.player.x)));
  }
  await touch('touchEnd', []);
  await sleep(150);
  const p1 = await page.evaluate(()=> ({ x: Math.round(window.__game.player.x), y: Math.round(window.__game.player.y) }));
  const moved = p1.x - p0.x;
  check(moved > 120, '摇杆：1.5 秒内向右移动足够距离', `${p0.x} → ${p1.x}（${moved}px）`);
  const distinct = new Set(samples).size;
  check(distinct >= 5, '摇杆：移动是连续的（不是一格一格跳）', `采样 ${samples.join(',')}`);
  const maxStep = Math.max(...samples.slice(1).map((v,i)=> Math.abs(v - samples[i])));
  check(maxStep < 90, '摇杆：单次采样位移不过大（无跳格）', `最大 ${maxStep}px/180ms`);

  // 松手后应停止
  const stopAt = await page.evaluate(()=> Math.round(window.__game.player.x));
  await sleep(600);
  const afterStop = await page.evaluate(()=> Math.round(window.__game.player.x));
  check(Math.abs(afterStop - stopAt) <= 3, '摇杆：松手立刻停住', `${stopAt} → ${afterStop}`);

  // 拖出半径外 = 疾跑：同样时长应走更远
  const base2 = await page.evaluate(()=>{
    const st = document.getElementById('stick');
    const r = st.getBoundingClientRect();
    return { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) };
  });
  const q0 = await page.evaluate(()=> Math.round(window.__game.player.x));
  await touch('touchStart', [{ x: base2.x, y: base2.y, id: 5 }]);
  await touch('touchMove', [{ x: base2.x + 110, y: base2.y, id: 5 }]);
  await sleep(1000);
  await touch('touchEnd', []);
  await sleep(120);
  const q1 = await page.evaluate(()=> Math.round(window.__game.player.x));
  check(q1 - q0 > 190, '摇杆：拖出半径触发疾跑（1 秒 >190px）', `${q0} → ${q1}（${q1-q0}px）`);

  // 右侧拖动：转视角
  const cam0 = await page.evaluate(()=> window.__game.getCam().yaw);
  await touch('touchStart', [{ x: 620, y: 220, id: 2 }]);
  for(let i=1;i<=6;i++){ await touch('touchMove', [{ x: 620 + i*18, y: 220, id: 2 }]); await sleep(60); }
  await touch('touchEnd', []);
  await sleep(200);
  const cam1 = await page.evaluate(()=> window.__game.getCam().yaw);
  check(Math.abs(cam1 - cam0) > 0.15, '视角：单指拖动改变方位角', `${cam0.toFixed(2)} → ${cam1.toFixed(2)}`);

  // 点按右侧画面 = 攻击
  const atkBefore = await page.evaluate(()=> window.__game.combat.attackAt || 0);
  await touch('touchStart', [{ x: 560, y: 120, id: 3 }]);
  await sleep(60);
  await touch('touchEnd', []);
  await sleep(200);
  const atkAfter = await page.evaluate(()=> window.__game.combat.attackAt || 0);
  check(atkAfter > atkBefore, '攻击：点按画面触发普攻');

  check(errors.length === 0, '全程无脚本报错', errors.slice(0,2).join(' | '));
} finally {
  await browser.close();
  server.kill();
}
console.log(fails.length ? `✗ ${fails.length} 项失败` : '真触摸验收通过 ✅');
if(fails.length) process.exit(1);
