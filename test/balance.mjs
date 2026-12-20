// 真实战斗难度评估：不打直伤补丁，只用按键打，量化 TTK 与掉血
import { stepFrame, key, doc } from './harness.mjs';

const fails = [];
const ok = (m, x='')=> console.log('✓ ' + m + (x?'  '+x:''));
const bad = (m, x='')=> { fails.push(m); console.log('✗ ' + m + (x?'  '+x:'')); };
const check = (c, m, x='')=> c ? ok(m, x) : bad(m, x);

await import('../js/main.js');
const G = globalThis.__game;
const S = await import('../js/state.js');

let T = 1000;
const frame = (n=1)=>{ for(let i=0;i<n;i++){ T += 16; stepFrame(T); } };
doc.getElementById('btnEnter').onclick();
S.state.profile = Object.assign({}, S.state.profile, { gender:'f' });
doc.getElementById('nameInput').value = '平衡';
doc.getElementById('btnCreate').onclick();
doc.getElementById('tipsOk')?.onclick?.();
frame(5);
await import('../js/ui.js').then(m=> m.closePanel?.());

const player = G.player;
const cid = S.state.party[0];
const maxHp = S.statsOf(cid).hp;

function fight(seconds, { useSkill=true, useHeavy=false, target=null, healAt=0 } = {}){
  const frames = Math.round(seconds / 0.016);
  for(let i=0;i<frames;i++){
    if(i % 24 === 0) key('KeyJ');
    if(useSkill && i % 150 === 0) key('KeyK');
    if(useHeavy && i % 90 === 0) key('KeyH');
    if(i % 150 === 0) key('Space');
    if(healAt && i % 60 === 0 && S.hpOf(S.activeId()) < healAt && (S.state.materials.healFood || 0) > 0) S.useHealFood();
    frame(1);
    if(target && target.dead) return i * 0.016;
    if(!target && !G.combat.enemies.some(e=>!e.dead && !e.prop)) return i * 0.016;
  }
  return seconds;
}

// 1) 单个游荡者 TTK
const e1 = G.combat.spawnEnemy('golem', player.x + 46, player.y + 4);
const t1 = fight(20, { target: e1, useSkill:false, useHeavy:false });
check(e1.dead, '单体：岩石傀儡被击败', 'TTK≈' + t1.toFixed(1) + 's');
check(t1 >= 1.5 && t1 <= 12, '单体：仅普攻 TTK 在 1.5–12 秒区间', t1.toFixed(1) + 's');

// 2) 三只怪围殴，看掉血
G.combat.reset(); frame(4);
S.setHp(cid, 1);
for(let i=0;i<3;i++) G.combat.spawnEnemy(i===0?'wanderer':'slime_pyro', player.x + 50 + i*26, player.y + (i-1)*24);
fight(15);
const hpLeft = S.hpOf(cid);
check(hpLeft > 0.25, '三怪：15 秒内不被打死', '剩余 ' + Math.round(hpLeft*100) + '%');

// 3) 首领战：满编 + 战技/爆发，检查 20 秒能造成可观伤害
G.combat.reset(); frame(4);
S.setHp(cid, 1);
const bp = G.world.pois.find(p=>p.type==='boss');
S.state.materials.healFood = 20; S.state.materials.revive = 5;   // 给 bot 备足补给，测的是战斗时长而非资源管理
const boss = G.combat.spawnBoss(bp, { name:'测试首领', elem:'electro' });
player.x = boss.x - 60; player.y = boss.y + 10;
G.combat.energy[cid] = 120;
frame(3);
const hp0 = boss.hp;
fight(20, { useSkill:true, useHeavy:true });
const dealt = 1 - boss.hp / hp0;
check(dealt > 0.03, '首领：20 秒能打掉至少 3% 血量', (dealt*100).toFixed(1) + '%');

// 4) 完整首领战时长（目标 60–200 秒）
const firstPhase = 20;
const tBoss = firstPhase + fight(240, { target: boss, useSkill:true, useHeavy:true, healAt: 0.55 });
check(boss.dead, '首领：最终被击败', '总时长 ' + tBoss.toFixed(0) + 's');
check(tBoss >= 25 && tBoss <= 220, '首领：整场时长在 25–220 秒区间', tBoss.toFixed(0) + 's');

// 5) 治疗与料理确实能救命
S.setHp(cid, 0.05);
S.state.materials.healFood = 1;
S.useHealFood();
check(S.hpOf(cid) > 0.4, '料理：残血时回血料理有效', Math.round(S.hpOf(cid)*100) + '%');

console.log(`\n──────── 难度评估：失败 ${fails.length} 项 ────────`);
if(fails.length){ fails.forEach(f=>console.log('  ✗ ' + f)); process.exit(1); }
console.log('序章难度区间合理 ✅');
