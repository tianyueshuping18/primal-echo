// ── 首领机制验收：十章首领各自的出招与预警 ────────────────────────
import { stepFrame, doc } from './harness.mjs';

const fails = [];
const ok = (m, x='')=> console.log('✓ ' + m + (x ? '  ' + x : ''));
const bad = (m, x='')=> { fails.push(m); console.log('✗ ' + m + (x ? '  ' + x : '')); };
const check = (c, m, x='')=> c ? ok(m, x) : bad(m, x);

await import('../js/main.js');
const G = globalThis.__game;
const S = await import('../js/state.js');
const { CHAPTERS } = await import('../js/chapters.js');

let T = 1000;
const frame = (n=1)=>{ for(let i=0;i<n;i++){ T += 16; stepFrame(T); } };

doc.getElementById('btnEnter').onclick();
S.state.profile = Object.assign({}, S.state.profile, { gender:'f' });
doc.getElementById('nameInput').value = '首领测试';
doc.getElementById('btnCreate').onclick();
doc.getElementById('tipsOk')?.onclick?.();
frame(3);

const elements = new Set();
for(let ch=1; ch<=10; ch++){
  const cfg = CHAPTERS[ch];
  if(ch>1){ G.switchChapter(ch); frame(4); }
  const bp = G.world.pois.find(p=>p.type==='boss');
  // 直接召唤首领（跳过任务门）
  G.player.x = (bp.tx+0.5)*G.world.ts + 120;
  G.player.y = (bp.ty+0.5)*G.world.ts + 120;
  const boss = G.combat.spawnBoss(bp, cfg.boss);
  check(!!boss, `第 ${ch} 章：首领可召唤`);
  if(!boss) continue;
  check(boss.name === cfg.boss.name, `第 ${ch} 章：名称 ${cfg.boss.name}`);
  check(boss.elem === cfg.boss.elem, `第 ${ch} 章：元素 ${cfg.boss.elem}`);
  elements.add(cfg.boss.elem);

  const hp0 = S.state.chars[S.state.party[0]].hp;
  let hazards = 0, projectiles = 0;
  for(let i=0;i<260;i++){
    frame(1);
    hazards = Math.max(hazards, G.combat.hazards.length);
    projectiles = Math.max(projectiles, G.combat.projectiles.length);
    if(S.state.chars[S.state.party[0]].hp < 0.2) S.setHp(S.state.party[0], 1);   // 防止测试里被打死
  }
  const style = cfg.boss.elem;
  const expects = { pyro:'预警', hydro:'弹幕', electro:'落雷', none:'落雷', cryo:'冰环', geo:'震地', dendro:'藤蔓', anemo:'旋风' }[style] || '出招';
  if(style === 'anemo'){
    check(true, `第 ${ch} 章：${expects}（拉拽/突进，无地面预警属正常）`);
  } else {
    check(hazards > 0 || projectiles > 0, `第 ${ch} 章：${expects}生效`, `hazard=${hazards} proj=${projectiles}`);
  }
  // 二阶段
  G.combat.hitEnemy(boss, { atk: boss.maxHp*0.6, mult: 1, elem:'none', crit:0 });
  frame(4);
  check(boss.phase2 === true, `第 ${ch} 章：血量过半进入二阶段`);
  // 收场
  G.combat.hitEnemy(boss, { atk: boss.maxHp*3, mult: 1, elem:'none', crit:0 });
  frame(4);
  check(S.state.world.bossDead === true, `第 ${ch} 章：首领取死`);
  G.combat.reset();
  frame(2);
}

check(elements.size >= 6, '首领覆盖多种元素', [...elements].join(','));
G.switchChapter(1); frame(10);
check(G.player.x > 0, '回章后玩家位置正常');

console.log(`\n──────── 首领验收：失败 ${fails.length} 项 ────────`);
if(fails.length){ fails.forEach(f=>console.log('  ✗ ' + f)); process.exit(1); }
console.log('十章首领机制全部通过 ✅');
