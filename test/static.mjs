// 静态完整性检查：模块结构、导出、资源、外链
import { readFileSync, existsSync, statSync } from 'node:fs';
import { execSync } from 'node:child_process';

const fails = [];
const ok = (m)=> console.log('✓ ' + m);
const bad = (m)=>{ fails.push(m); console.log('✗ ' + m); };

const files = ['index.html','js/main.js','js/world.js','js/combat.js','js/ui.js','js/state.js','js/gacha.js','js/data.js','js/story.js','js/story2.js','js/audio.js','js/util.js','js/three-view.js'];
for(const f of files){
  if(!existsSync(f)) { bad('缺失文件 ' + f); continue; }
  if(f.endsWith('.js')){
    try{ execSync('node --check ' + f, { stdio: 'pipe' }); ok('语法 ' + f); }
    catch(e){ bad('语法错误 ' + f); }
  }
}
// 立绘齐全
for(const id of ['lin','lan','sun','yan','ji','you','zhi','ying','chi','mu','jing','tai']){
  const p = `assets/portraits/${id}.svg`;
  if(!existsSync(p)) bad('缺立绘 ' + p);
}
ok('12 张立绘检查完成');
// 外链与隐私
const hosts = ['github.com/tianyue','tianyueshuping'];
for(const f of files){
  const s = readFileSync(f, 'utf8');
  for(const h of hosts) if(s.includes(h)) bad(`${f} 含个人信息 ${h}`);
  if(/<script[^>]+src="https?:\/\//.test(s)) bad(`${f} 含外部脚本`);
}
ok('隐私与外链扫描完成');
// 离线缓存与 PWA
for(const f of ['sw.js','manifest.webmanifest']){
  if(!existsSync(f)) bad('缺少 ' + f); else ok('存在 ' + f);
}
const swSrc = readFileSync('sw.js','utf8');
if(!/CACHE|VERSION/.test(swSrc)) bad('sw.js 缺少版本号'); else ok('sw.js 带缓存版本');
const man = JSON.parse(readFileSync('manifest.webmanifest','utf8'));
if(man.orientation !== 'landscape') bad('manifest 未锁定横屏'); else ok('manifest 横屏');

// 移动端适配静态检查
const html = readFileSync('index.html','utf8');
for(const [needle, label] of [
  ['viewport-fit=cover','视口安全区'],
  ['@media (max-height:460px)','横屏矮屏断点'],
  ['@media (max-height:390px)','极矮屏断点'],
  ['.stick','虚拟摇杆'],
  ['rotateScreen','竖屏提示'],
  ['touch-action:none','触摸手势控制'],
]){
  if(!html.includes(needle)) bad('移动端缺少 ' + label); else ok('移动端 ' + label);
}
if(!existsSync('docs/mobile-checklist.md')) bad('缺少真机清单'); else ok('真机验收清单存在');

// 3D 模块必需方法
const tv = readFileSync('js/three-view.js','utf8');
for(const m of ['buildWorld','buildPlayer','syncEnemies','spawnEffects','updateCamera','render','resize','refreshPois','animateEnvironment']){
  if(!new RegExp(`\\b${m}\\s*\\(`).test(tv)) bad('three-view 缺方法 ' + m);
}
ok('3D 模块方法齐全');
// 资源体积
let total = 0;
for(const f of ['vendor/three.module.min.js']){ if(existsSync(f)) total += statSync(f).size; }
console.log(`vendor 体积 ${(total/1024).toFixed(0)} KB`);
if(total > 1200*1024) bad('vendor 过大');
ok('体积检查完成');

console.log('\n' + (fails.length ? `✗ ${fails.length} 个问题` : '静态检查全绿 ✅'));
if(fails.length) process.exit(1);
