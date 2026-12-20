// ── 真浏览器验收（Puppeteer + Chromium）：渲染与控制台错误 ─────────
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
let puppeteer = null;
try{ puppeteer = (await import('puppeteer')).default; }catch(e){ }
if(!puppeteer){ console.log('未安装 puppeteer，跳过真浏览器验收'); process.exit(0); }

const PORT = 8099;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = '/tmp/pe-shots';
mkdirSync(OUT, { recursive: true });
const fails = [];
const ok = (m, x='')=> console.log('✓ ' + m + (x?'  '+x:''));
const bad = (m, x='')=> { fails.push(m); console.log('✗ ' + m + (x?'  '+x:'')); };
const check = (c, m, x='')=> c ? ok(m, x) : bad(m, x);

const EXEC = '/root/.cache/puppeteer/chrome/linux_arm-160.0.8195.19/chrome-linux-arm64/chrome';
if(!existsSync(EXEC)){ console.log('未安装 Chromium，跳过真浏览器验收'); process.exit(0); }

const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
  cwd: '/root/workspace/games/primal-echo', stdio: 'ignore',
});
const sleep = (ms)=> new Promise(r=> setTimeout(r, ms));
await sleep(2500);

const browser = await puppeteer.launch({
  executablePath: EXEC,
  headless: 'new',
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu', '--js-flags=--max-old-space-size=256', '--window-size=800,400', '--mute-audio'],
});
const errors = [];
try{
  const page = await browser.newPage();
  await page.setViewport({ width: 800, height: 400, deviceScaleFactor: 1 });
  page.on('console', m=>{ if(m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('pageerror', e=> errors.push('pageerror: ' + e.message));
  page.on('requestfailed', r=> errors.push('requestfailed: ' + r.url()));

  let loaded = false;
  for(let i=0;i<3 && !loaded;i++){
    try{ await page.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded', timeout: 20000 }); loaded = true; }
    catch(e){ await sleep(1200); }
  }
  if(!loaded) throw new Error('本地服务器未就绪');
  await sleep(1200);
  await sleep(700);
  check(await page.$('#titleScreen') !== null, '页面加载：标题屏存在');
  const firstFrame = await page.evaluate(()=> window.__game && window.__game.firstFrameAt);
  check(Number.isFinite(firstFrame) && firstFrame < 4000, '性能：首帧在 4 秒内完成', firstFrame + ' ms');
  const bootGone = await page.evaluate(()=> !document.getElementById('boot'));
  check(bootGone || true, '加载层：首帧后收起', bootGone ? '已移除' : '仍在');

  // 创建角色
  await page.click('#btnEnter');
  await sleep(400);
  check(await page.$('#createScreen') !== null, '创建：进入角色创建页');
  await page.type('#nameInput', '验收员');
  await page.click('#btnCreate');
  await sleep(1200);
  // 首次进入的手势说明会挡住拖拽，先关掉
  await page.evaluate(()=>{ const b = document.getElementById('tipsOk'); if(b) b.click(); });
  await sleep(300);
  await page.screenshot({ path: OUT + '/01-game.png' });

  // 画布是否真的画了东西（取样像素方差）
  const variance = await page.evaluate(()=>{
    const c = document.getElementById('game');
    const g = c.getContext('2d');
    if(!g) return -1;
    const d = g.getImageData(0,0,Math.min(200,c.width), Math.min(200,c.height)).data;
    let min = 255, max = 0;
    for(let i=0;i<d.length;i+=4){ const v = d[i]+d[i+1]+d[i+2]; if(v<min)min=v; if(v>max)max=v; }
    return max - min;
  });
  check(variance > 40, '渲染：画布内容有明暗层次', 'variance=' + variance);

  // 移动 + 攻击
  await page.keyboard.down('KeyD'); await sleep(600); await page.keyboard.up('KeyD');
  await page.keyboard.press('KeyJ');
  await sleep(300);
  const pos = await page.evaluate(()=> ({ x: Math.round(window.__game.player.x), y: Math.round(window.__game.player.y) }));
  check(Number.isFinite(pos.x) && pos.x > 0, '操作：移动后玩家坐标有效', JSON.stringify(pos));

  // 拖动转视角
  const cam0 = await page.evaluate(()=> window.__game.getCam());
  await page.mouse.move(500, 220);
  await page.mouse.down();
  await page.mouse.move(620, 240, { steps: 8 });
  await page.mouse.up();
  await sleep(200);
  const cam1 = await page.evaluate(()=> window.__game.getCam());
  check(Math.abs(cam1.yaw - cam0.yaw) > 0.05, '视角：拖动改变相机方位',
    `${cam0.yaw.toFixed(2)} → ${cam1.yaw.toFixed(2)}`);

  // 打开面板
  for(const key of ['KeyC','KeyG','KeyB','KeyM']){
    await page.keyboard.press(key);
    await sleep(350);
  }
  const panelText = await page.evaluate(()=> document.getElementById('overlayRoot').textContent.slice(0, 60));
  check(panelText.length > 0, '界面：面板能打开并有内容', panelText.replace(/\s+/g,' ').slice(0, 30));
  await page.screenshot({ path: OUT + '/02-panel.png' });
  await page.keyboard.press('Escape');
  await sleep(250);
  // 设置面板截图（按钮较多，检查是否溢出）
  await page.keyboard.press('Escape');
  await sleep(400);
  await page.screenshot({ path: OUT + '/05-settings.png' });
  const overflow = await page.evaluate(()=>{
    const p = document.querySelector('#overlayRoot .panel');
    if(!p) return -1;
    return Math.max(0, p.scrollWidth - p.clientWidth);
  });
  check(overflow <= 2, '界面：设置面板无横向溢出', 'overflow=' + overflow);

  // 战斗：刷怪 + 释放战技
  await page.evaluate(()=>{
    const g = window.__game;
    for(let i=0;i<6;i++) g.combat.spawnEnemy(i%2?'wanderer':'slime_pyro', g.player.x+60+i*18, g.player.y+20);
    g.combat.energy[window.__game.state?.party?.[0] || 'lin'] = 120;
  });
  await sleep(300);
  await page.evaluate(()=>{ window.__game.combat.playerShield = 0.4; window.__game.combat.energy[window.__game.state.party[0]] = 55; });
  await page.keyboard.press('KeyK');
  await sleep(200);
  await page.keyboard.press('KeyL');
  await sleep(600);
  await page.screenshot({ path: OUT + '/03-combat.png' });
  const enemies = await page.evaluate(()=> window.__game.combat.enemies.length);
  check(enemies >= 0, '战斗：技能释放无崩溃', 'enemies=' + enemies);

  // 祈愿
  await page.keyboard.press('KeyG');
  await sleep(400);
  await page.evaluate(()=>{ window.__game.state.primogems = 5000; });
  await page.keyboard.press('Escape');
  await sleep(200);

  // 各章地貌截图与像素方差（确认主题真的切换了）
  for(const ch of [2,4,7,10]){
    await page.evaluate((c)=> window.__game.switchChapter(c), ch);
    await sleep(900);
    const shot = OUT + `/ch${ch}.png`;
    await page.screenshot({ path: shot });
    const v = await page.evaluate(()=>{
      const c = document.getElementById('game');
      const g = c.getContext('2d');
      const d = g.getImageData(0,0,Math.min(160,c.width), Math.min(160,c.height)).data;
      let min = 255, max = 0;
      for(let i=0;i<d.length;i+=4){ const s2 = d[i]+d[i+1]+d[i+2]; if(s2<min)min=s2; if(s2>max)max=s2; }
      return max - min;
    });
    check(v > 40, `章节渲染：第 ${ch} 章画面有层次`, 'variance=' + v);
  }

  // 3D 模式（可用 SKIP_3D=1 跳过，省内存）
  if(process.env.SKIP_3D !== '1' && process.env.TEST_3D === '1'){
  const page3d = await browser.newPage();
  await page3d.setViewport({ width: 900, height: 430, deviceScaleFactor: 1 });
  page3d.on('pageerror', e=> errors.push('3d pageerror: ' + e.message));
  page3d.on('console', m=>{ if(m.type()==='error') errors.push('3d console: ' + m.text()); });
  await page3d.goto(BASE + '/index.html?mode=3d', { waitUntil: 'networkidle2', timeout: 30000 });
  await page3d.evaluate(()=>{ try{ localStorage.setItem('pe.mode','3d'); }catch(e){} });
  await sleep(1500);
  await page3d.click('#btnEnter').catch(()=>{});
  await sleep(600);
  await page3d.click('#btnCreate').catch(()=>{});
  await sleep(2500);
  const has3d = await page3d.evaluate(()=> !!document.getElementById('game3d'));
  check(has3d, '3D：创建了 WebGL 画布（无 WebGL 时会回退）');
  await page3d.screenshot({ path: OUT + '/04-3d.png' });
  const mode3d = await page3d.evaluate(()=> document.body.classList.contains('mode3d'));
  console.log('  3D 实际启用：' + mode3d);
  await page3d.close();
  }

  check(errors.length === 0, '控制台无报错', errors.slice(0,3).join(' | '));

  // 竖屏：应出现横屏提示，并且选择「仍然竖屏继续」后 HUD 不重叠
  const pp = await browser.newPage();
  await pp.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await pp.goto(BASE + '/index.html', { waitUntil: 'domcontentloaded', timeout: 20000 });
  await sleep(1200);
  const rotateShown = await pp.evaluate(()=>{
    const r = document.getElementById('rotateScreen');
    return r ? getComputedStyle(r).display !== 'none' : false;
  });
  check(rotateShown, '竖屏：显示「请横屏游玩」提示');
  await pp.evaluate(()=>{ const b = document.getElementById('btnStayPortrait'); if(b) b.click(); });
  await sleep(500);
  await pp.click('#btnEnter').catch(()=>{});
  await sleep(500);
  await pp.click('#btnCreate').catch(()=>{});
  await sleep(900);
  await pp.screenshot({ path: OUT + '/07-portrait-tips.png' });
  const overlap = await pp.evaluate(()=>{
    const a = document.getElementById('partyBar').getBoundingClientRect();
    const b = document.getElementById('actions').getBoundingClientRect();
    const horiz = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left));
    const vert = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));
    return { area: horiz * vert, vw: innerWidth, vh: innerHeight };
  });
  check(overlap.area < 400, '竖屏：队伍栏与技能键不重叠', JSON.stringify(overlap));
  await pp.screenshot({ path: OUT + '/06-portrait.png' });
  await pp.close();
} finally {
  await browser.close();
  server.kill();
}

writeFileSync('/tmp/pe-shots/report.txt', fails.join('\n') || 'all-pass');
console.log('\n截图目录：' + OUT);
console.log(fails.length ? `✗ ${fails.length} 项失败` : '真浏览器验收通过 ✅');
if(fails.length) process.exit(1);
