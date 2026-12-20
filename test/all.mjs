// 一条命令跑完全部回归：node test/all.mjs
import { execFileSync } from 'node:child_process';

const suites = [
  ['smoke', '冒烟'],
  ['playthrough', '通关（两章细节）'],
  ['campaign', '战役（十章 60 幕）'],
  ['bosses', '首领机制'],
  ['balance', '真实战斗难度'],
  ['ux', '移动端 UX'],
  ['touch', '真触摸手势'],
  ['static', '静态资源/隐私'],
  ['perf', '渲染开销'],
  ['visual', '真浏览器画面'],
  ['browser-ui', '真浏览器 UI 巡游'],
];

const results = [];
for(const [file, name] of suites){
  process.stdout.write(`→ ${name} ... `);
  try{
    const out = execFileSync('node', [`test/${file}.mjs`], { encoding: 'utf8', timeout: 300000, maxBuffer: 8 * 1024 * 1024 });
    const last = out.trim().split('\n').filter(Boolean).pop() || 'ok';
    results.push({ name, ok: true, last });
    console.log('通过  ' + last.slice(0, 60));
  }catch(err){
    const out = (err.stdout || '') + (err.stderr || '');
    const tail = out.trim().split('\n').slice(-3).join(' | ');
    results.push({ name, ok: false, last: tail.slice(0, 200) });
    console.log('失败  ' + tail.slice(0, 160));
  }
}

const failed = results.filter(r=>!r.ok);
console.log('\n──────── 回归汇总 ────────');
for(const r of results) console.log(`${r.ok ? '✓' : '✗'} ${r.name}`);
console.log(failed.length ? `\n✗ ${failed.length} 套失败` : '\n全部 11 套通过 ✅');
if(failed.length) process.exit(1);
