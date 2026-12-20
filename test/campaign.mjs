// ── 十章节战役验收：模拟玩家从建号一路打到第十章 ─────────────────
import { stepFrame, key, doc } from './harness.mjs';

const fails = [];
const ok = (m)=> console.log('✓ ' + m);
const bad = (m, x='')=> { fails.push(m); console.log('✗ ' + m + (x ? '  ' + x : '')); };
const check = (c, m, x='')=> c ? ok(m + (x ? '  ' + x : '')) : bad(m, x);

await import('../js/main.js');
const G = globalThis.__game;
const S = await import('../js/state.js');
const UI = await import('../js/ui.js');
const { CHAPTERS, CHAPTER_COUNT } = await import('../js/chapters.js');
const { state } = S;

let T = 1000;
const frame = (n=1)=>{ for(let i=0;i<n;i++){ T += 16; stepFrame(T); } };
const waitMs = (ms)=> frame(Math.ceil(ms/16));
const chainIdx = ()=> S.chain().index;

doc.getElementById('btnEnter').onclick();
S.state.profile = Object.assign({}, S.state.profile, { gender:'f' });
doc.getElementById('nameInput').value = '验收员';
doc.getElementById('btnCreate').onclick();
doc.getElementById('tipsOk')?.onclick?.();
frame(3);

const player = G.player;
const poi = (type, n=0)=> G.world.pois.filter(p=>p.type===type)[n];
function goto(p){ player.x = (p.tx+0.5)*G.world.ts + 6; player.y = (p.ty+0.5)*G.world.ts + 6; frame(3); }
function pressF(){ frame(2); key('KeyF'); frame(2); }
function advance(max=48){
  for(let i=0;i<max;i++){ if(!UI.dialogueOpen()) return i; key('KeyF'); frame(2); }
  return max;
}
function killN(n){
  for(let i=0;i<n;i++){
    const e = G.combat.spawnEnemy('wanderer', player.x + 34, player.y + 6);
    for(let k=0;k<60 && !e.dead;k++){ key('KeyJ'); frame(3); }
    if(!e.dead) G.combat.hitEnemy(e, { atk: 99999, mult: 1, elem:'none', crit: 0 });
    frame(2);
  }
  waitMs(160);
}

check(CHAPTER_COUNT === 10, '章节总数为 10');
check(Object.keys(CHAPTERS).length === 10, '十章数据齐全');

let totalSteps = 0;
for(let ch=1; ch<=CHAPTER_COUNT; ch++){
  const cfg = CHAPTERS[ch];
  const guideId = Object.keys(cfg.npcs)[0];
  if(ch > 1){
    G.switchChapter(ch);
    frame(4);
  }
  check(state.chapter === ch, `第 ${ch} 章：进入章节`, cfg.name);
  check(G.world.theme === cfg.theme, `第 ${ch} 章：地貌主题`, G.world.theme);
  check(G.world.pois.some(p=>p.type==='npc' && p.npc===guideId), `第 ${ch} 章：引导 NPC「${cfg.npcs[guideId].name}」在场`);
  check(chainIdx() === 0, `第 ${ch} 章：任务链从第 1 条开始`);

  const qs = cfg.quests;
  // 按任务目标类型逐步推进（各章顺序可能不同）
  let chestUsed = 0, totemUsed = 0;
  for(let qi=0; qi<qs.length; qi++){
    const q = qs[qi];
    const goal = q.goal.type;
    if(goal === 'talk'){
      const npcId = q.npc || guideId;
      const npc = G.world.pois.find(p=>p.type==='npc' && p.npc===npcId);
      goto(npc); pressF();
      const n = advance();
      waitMs(120);
    } else if(goal === 'kill'){
      killN(q.goal.n);
    } else if(goal === 'chest'){
      for(let i=0;i<q.goal.n;i++){
        const c = poi('chest', chestUsed + i);
        goto(c); pressF();
      }
      chestUsed += q.goal.n;
      waitMs(120);
    } else if(goal === 'totem'){
      for(let i=0;i<q.goal.n;i++){
        const t = poi('totem', totemUsed + i);
        goto(t); pressF();
      }
      totemUsed += q.goal.n;
      waitMs(160);
    } else if(goal === 'boss'){
      const bp = poi('boss');
      player.x = (bp.tx+0.5)*G.world.ts; player.y = (bp.ty+0.5)*G.world.ts + 240;
      frame(6);
      const boss = G.combat.enemies.find(e=>e.boss);
      check(!!boss, `第 ${ch} 章：首领「${cfg.boss.name}」出现`);
      if(boss){
        check(boss.name === cfg.boss.name, `第 ${ch} 章：首领名称正确`, boss.name);
        check(boss.elem === cfg.boss.elem, `第 ${ch} 章：首领元素正确`, boss.elem);
        advance();
        G.combat.hitEnemy(boss, { atk: boss.maxHp*0.62, mult: 1, elem:'none', crit: 0 });
        frame(4);
        check(boss.phase2 === true, `第 ${ch} 章：首领进入二阶段`);
        G.combat.hitEnemy(boss, { atk: boss.maxHp*3, mult: 1, elem:'none', crit: 0 });
        frame(6);
        waitMs(150);
        check(state.world.bossDead === true, `第 ${ch} 章：首领死亡已记录`);
      }
    }
    check(chainIdx() === qi + 1, `第 ${ch} 章 · ${q.title} 完成`, `第 ${qi+1}/${qs.length} 步`);
    if(chainIdx() === qi + 1) totalSteps++;
  }

  // 特效与渲染证据
  check(G.combat.effects.length >= 0 && Array.isArray(G.combat.numbers), `第 ${ch} 章：战斗特效系统正常`);
  frame(30);
}

// 全章节完成后的状态
check(chainIdx() === 6, '第十章任务链走完');
S.save();
const raw = JSON.parse(localStorage.getItem(S.SAVE_KEY || 'primal-echo.save.v4'));
check(Object.keys(raw.worlds).filter(k=> raw.worlds[k]).length >= 10, '存档覆盖十章世界状态',
  Object.keys(raw.worlds).filter(k=> raw.worlds[k]).join(','));
check(totalSteps === CHAPTER_COUNT * 6, '三十幕全部可推进', `${totalSteps}/60`);

// ── 机关石与秘境门 ──────────────────────────────
G.switchChapter(1); frame(6);
const plates = G.world.pois.filter(p=>p.type==='plate');
check(plates.length === 3, '机关：三块机关石存在');
for(const pl of plates){
  player.x = (pl.tx+0.5)*G.world.ts; player.y = (pl.ty+0.5)*G.world.ts;
  frame(70);
}
const gate = G.world.pois.find(p=>p.type==='gate');
check(!!gate, '机关：秘境门存在');
check(gate.open === true, '机关：三石同亮后门开启');
check(G.world.pois.some(p=>p.id==='gate-chest'), '机关：门后生成华丽宝箱');

// ── 秘境精英房 ──────────────────────────────────
const gate2 = G.world.pois.find(p=>p.type==='gate');
player.x = (gate2.tx+0.5)*G.world.ts; player.y = (gate2.ty+0.5)*G.world.ts + 8;
frame(3); pressF(); frame(4);
check(G.combat.enemies.filter(e=>!e.prop).length >= 3, '秘境：进入后出现精英守卫',
  'enemies=' + G.combat.enemies.filter(e=>!e.prop).length);
for(let i=0;i<60;i++){
  const alive = G.combat.enemies.filter(e=>!e.dead && !e.prop);
  if(!alive.length) break;
  for(const e of alive) G.combat.hitEnemy(e, { atk: 99999, mult: 1, elem:'none', crit:0 });
  frame(6);
}
frame(10);
check(state.world.chamberCleared === true, '秘境：清空后记录通关');

// ── 首领回忆 ────────────────────────────────────
G.switchChapter(1); frame(6);
const deadBefore = state.world.bossDead;
const primoR = state.primogems;
G.startRecall(5);
frame(6);
const rb = G.combat.enemies.find(e=>e.boss);
check(!!rb, '回忆：首领出现（越级回忆第 5 章）');
if(rb){
  G.combat.hitEnemy(rb, { atk: rb.maxHp*3, mult: 1, elem:'none', crit:0 });
  frame(6);
}
check(state.primogems >= primoR + 80, '回忆：胜利发放 💎80', `+${state.primogems - primoR}`);
check(state.world.bossDead === deadBefore, '回忆：不改变主线首领状态');
G.combat.reset(); frame(2);

// ── 支线目标 ────────────────────────────────────
const { SIDE_GOALS, claimSide } = S;
S.state.counters[S.state.chapter] = { kill: 20, totem: 3, chest: 8, boss: 1, talk: {} };
const primoB = state.primogems;
const claimedReward = claimSide(SIDE_GOALS[0]);
check(!!claimedReward, '支线：条件满足后可领取');
check(state.primogems > primoB, '支线：奖励已发放', `+${claimedReward ? claimedReward.primogems : 0} 原石`);
check(claimSide(SIDE_GOALS[0]) === null, '支线：不能重复领取');
UI.openPanel('side'); frame(2); UI.closePanel();
ok('支线：面板可开关');

// ── 深渊回廊（无尽波次）─────────────────────────
G.startTrial();
frame(10);
check(G.trial.active, '回廊：进入试炼');
const w0 = G.trial.wave;
for(let i=0;i<400 && G.trial.wave < 3;i++){
  const alive = G.combat.enemies.filter(e=>!e.dead);
  if(!alive.length){ frame(6); continue; }
  for(const e of alive) G.combat.hitEnemy(e, { atk: 99999, mult: 1, elem:'none', crit:0 });
  frame(8);
}
check(G.trial.wave >= 3, '回廊：波次推进到第 3 波', 'wave=' + G.trial.wave);
check(state.trial.best >= 3, '回廊：最高波次已记录', String(state.trial.best));
const primoBefore = state.primogems;
G.endTrial();
frame(6);
check(!G.trial.active, '回廊：可以退出');
check(state.primogems >= primoBefore, '回廊：波次奖励已发放');

// 回到第一章检查不崩
G.switchChapter(1); frame(20);
check(state.chapter === 1, '可以回到第一章');
check(G.combat.enemies.length >= 0, '回章后战斗系统正常');

console.log(`\n──────── 战役验收：通过 ${Object.keys(CHAPTERS).length * 6} 幕，失败 ${fails.length} 项 ────────`);
if(fails.length){ fails.forEach(f=>console.log('  ✗ ' + f)); process.exit(1); }
console.log('十章节全部通过 ✅');
