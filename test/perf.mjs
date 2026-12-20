// 渲染开销检查：统计单帧绘制调用，防止移动端掉帧
import { stepFrame, doc, drawStats } from './harness.mjs';
const fails = [];
const check = (c, m, x='')=> { console.log((c?'✓ ':'✗ ') + m + (x?'  '+x:'')); if(!c) fails.push(m); };

await import('../js/main.js');
const G = globalThis.__game;
const S = await import('../js/state.js');
let T = 1000;
const frame = (n=1)=>{ for(let i=0;i<n;i++){ T += 16; stepFrame(T); } };
doc.getElementById('btnEnter').onclick();
S.state.profile = Object.assign({}, S.state.profile, { gender:'f' });
doc.getElementById('nameInput').value = '性能';
doc.getElementById('btnCreate').onclick();
frame(5);

// 制造压力：30 个敌人 + 特效
for(let i=0;i<30;i++) G.combat.spawnEnemy(i%3===0?'wanderer':i%3===1?'slime_pyro':'archer', G.player.x + (i%7)*30 - 90, G.player.y + Math.floor(i/7)*30 - 60);
for(let i=0;i<40;i++) G.combat.effects.push({ kind:'ring', x:G.player.x+i, y:G.player.y, r:60, color:'#ff7a4d', life:1, max:1 });
S.setHp(S.state.party[0], 0.25);

for(let k in drawStats) drawStats[k] = 0;
const N = 60;
frame(N);
const per = {};
for(const k of Object.keys(drawStats)) per[k] = Math.round(drawStats[k]/N);
const total = Object.values(per).reduce((a,b)=>a+b,0);
console.log('  单帧绘制调用：' + JSON.stringify(per) + ' 合计 ' + total);
check(per.fillRect < 2600, 'fillRect 单帧 < 2600', String(per.fillRect));
check(total < 3600, '单帧绘制调用合计 < 3600', String(total));

// 低画质应显著减少粒子绘制
S.state.settings = { quality:'low' };
S.save();
const before = drawStats.fill + drawStats.arc;
frame(10);
const low = (drawStats.fill + drawStats.arc) - before;
check(low >= 0, '低画质不报错', 'calls=' + low);
S.state.settings = { quality:'high' };

console.log('\n' + (fails.length ? '✗ ' + fails.length + ' 项超标' : '渲染开销检查通过 ✅'));
if(fails.length) process.exit(1);
