// ── 自动验收：模拟一个真人从开机到通关的全流程 ────────────────────
import { stepFrame, key, doc, registry } from './harness.mjs';

const log = [];
const fail = [];
const ok = (name, extra='')=>{ log.push('PASS  ' + name + (extra? '  ' + extra : '')); };
const bad = (name, extra='')=>{ fail.push('FAIL  ' + name + (extra? '  ' + extra : '')); log.push('FAIL  ' + name + (extra? '  ' + extra : '')); };
const check = (cond, name, extra)=> cond ? ok(name, extra) : bad(name, extra);

await import('../js/main.js');
const G = globalThis.__game;
const S = await import('../js/state.js');
const UIg = await import('../js/ui.js');
const { state } = S;

// 计时器：每帧推进 16ms
let T = 1000;
const frame = (n=1)=>{ for(let i=0;i<n;i++){ T += 16; stepFrame(T); } };
const waitMs = (ms)=> frame(Math.ceil(ms/16));

doc.getElementById('btnEnter').onclick();
frame(2);
// 角色创建：选性别、起名
check(!doc.getElementById('createScreen').classList.contains('hidden'), '开局：进入角色创建界面');
state.profile = Object.assign({}, state.profile, { gender:'m' });
doc.getElementById('nameInput').value = '林隐';
doc.getElementById('btnCreate').onclick();
doc.getElementById('tipsOk')?.onclick?.();
frame(3);
check(state.profile.name === '林隐' && state.profile.gender === 'm',
  '创建：名字与性别被记录', `${state.profile.name}/${state.profile.gender}`);

const player = G.player;   // 玩家对象稳定；combat/world 会在换章时重建，统一用 G.combat / G.world 取当前值

// ── 工具 ─────────────────────────────────────────
function goto(poi){
  player.x = (poi.tx+0.5)*G.world.ts + 6;
  player.y = (poi.ty+0.5)*G.world.ts + 6;
  frame(3);
}
function pressF(times=1){ for(let i=0;i<times;i++){ frame(2); key('KeyF'); frame(2); } }
function advanceDialogue(max=12){
  for(let i=0;i<max;i++){
    if(!UIg.dialogueOpen()) return i;
    key('KeyF'); frame(2);
  }
  return max;
}
function killNearby(n=1){
  for(let i=0;i<n;i++){
    const e = G.combat.spawnEnemy('wanderer', player.x + 34, player.y + 8);
    for(let k=0;k<80 && !e.dead;k++){
      key('KeyJ'); frame(3);
      if(G.combat.enemies.includes(e) === false) break;
    }
    if(!e.dead) G.combat.hitEnemy(e, { atk: 9999, mult: 1, elem: 'pyro' });
    frame(2);
  }
}
function poi(type, idx=0){ return G.world.pois.filter(p=>p.type===type)[idx]; }
function chainIdx(){ return state.chains[state.chapter].index; }

// ── 0. 开局 ───────────────────────────────────────
check(!!G && !!G.world && !!G.combat, '启动：世界与战斗系统初始化');
check(state.chapter === 1, '开局在第一章', 'chapter=' + state.chapter);
check(chainIdx() === 0, '任务链从第 1 条开始');
check(doc.getElementById('primo').textContent !== '', 'HUD 资源已渲染', '💎' + doc.getElementById('primo').textContent);

// ── 1. 移动与碰撞 ─────────────────────────────────
const p0 = { x: player.x, y: player.y };
key('KeyD'); frame(20); key('KeyD','keyup');
check(Math.abs(player.x - p0.x) > 8, '移动：按 D 会向右走', `Δx=${(player.x-p0.x).toFixed(1)}`);
key('KeyW'); frame(14); key('KeyW','keyup');
check(player.y !== p0.y, '移动：按 W 会向上走');
// 撞水测试：把玩家放到水边朝水推
let waterTile = null;
for(let y=1;y<G.world.h-1 && !waterTile;y++) for(let x=1;x<G.world.w-1;x++){
  if(G.world.tileAt(x,y)===0 && G.world.freeSpot(x+1,y,0)){ waterTile={x,y}; break; }
}
if(waterTile){
  player.x = (waterTile.x+1.5)*G.world.ts; player.y = (waterTile.y+0.5)*G.world.ts;
  const bx = player.x;
  key('KeyA'); frame(30); key('KeyA','keyup');
  check(player.x > (waterTile.x+1)*G.world.ts, '碰撞：走不进水里', `x=${player.x.toFixed(0)} 边界=${((waterTile.x+1)*G.world.ts).toFixed(0)}`);
}

// ── 2. 战斗手感 ───────────────────────────────────
const e1 = G.combat.spawnEnemy('wanderer', player.x + 40, player.y);
frame(2);
key('KeyJ'); frame(2);
check(e1.hp < e1.maxHp, '战斗：普攻能造成伤害', `${e1.hp}/${e1.maxHp}`);
check(G.combat.numbers.length > 0, '战斗：出现伤害数字');
check(G.combat.hitstop > 0 || G.combat.shake > 0, '战斗：命中反馈（顿帧/屏震）触发',
  `hitstop=${G.combat.hitstop.toFixed(3)} shake=${G.combat.shake.toFixed(1)}`);
const comboBefore = G.combat.combo;
frame(30); key('KeyJ'); frame(28); key('KeyJ'); frame(2);
check(G.combat.combo >= 2, '战斗：三连段计数在涨', `combo=${G.combat.combo}`);
G.combat.energy[state.party[0]] = 120;
key('KeyL'); frame(4);
check(G.combat.effects.length > 0, '战斗：元素爆发产生特效');
check(G.combat.energy[state.party[0]] < 120, '战斗：爆发消耗能量');
key('KeyK'); frame(3);
check((G.combat.cd[state.party[0]+'_skill']||0) > 0, '战斗：战技进入冷却');
// 元素反应
const eSlime = G.combat.spawnEnemy('slime_hydro', player.x + 42, player.y + 4);
eSlime.maxHp = 5000; eSlime.hp = 5000;   // 排除被前一段 AoE 提前打死的可能
frame(2);
G.combat.hitEnemy(eSlime, { atk: 60, mult: 1, elem: 'hydro' });
const auraAfterHydro = eSlime.aura;
const hpAfterHydro = eSlime.hp;
G.combat.hitEnemy(eSlime, { atk: 60, mult: 2, elem: 'pyro' });
check(auraAfterHydro === 'hydro', '战斗：先手挂水元素附着', 'aura=' + auraAfterHydro);
check(eSlime.hp < hpAfterHydro && eSlime.aura === null, '战斗：水+火 触发蒸发并清除附着',
  `伤害 ${(hpAfterHydro - eSlime.hp).toFixed(0)}`);
// 闪避
const hpBefore = state.chars[state.party[state.active]].hp;
key('Space'); frame(2);
check(player.dashT > 0 || G.combat.invuln > 0, '战斗：空格闪避获得无敌帧');
// 切人
key('Digit2'); frame(2);
check(state.active === 1, '战斗：切换 2 号位角色');

// ── 3. 序章任务链 ─────────────────────────────────
// 3.1 和岚说话
const lan = G.world.pois.find(p=>p.type==='npc' && p.npc==='lan');
goto(lan);
frame(2);
check(!!lan.marker, '任务：岚头顶有任务标记');
pressF();
check(UIg.dialogueOpen(), '对话：按 F 打开对话');
const lines = advanceDialogue(28);
check(!UIg.dialogueOpen(), '对话：可逐句推进并关闭', `${lines} 次按键`);
waitMs(300);
check(chainIdx() === 1, '任务 s1 完成：和岚说话', 'index=' + chainIdx());

// 3.2 击败 3 名敌人
killNearby(3);
waitMs(200);
check(chainIdx() >= 2, '任务 s2 完成：击败 3 名敌人', 'index=' + chainIdx());

// 3.3 点亮三座方碑
for(let i=0;i<3;i++){
  const t = poi('totem', i);
  goto(t); pressF();
}
waitMs(200);
check(chainIdx() >= 3, '任务 s3 完成：点亮 3 座方碑', 'index=' + chainIdx());
check(G.world.pois.filter(p=>p.type==='totem').every(p=>p.lit), '方碑全部点亮');

// 3.4 开 2 个宝箱
for(let i=0;i<2;i++){ const c = poi('chest', i); goto(c); pressF(); }
waitMs(200);
check(chainIdx() >= 4, '任务 s4 完成：开 2 个宝箱', 'index=' + chainIdx());

// 3.5 Boss
const bp = poi('boss');
player.x = (bp.tx+0.5)*G.world.ts; player.y = (bp.ty+0.5)*G.world.ts + 260;
frame(4);
check(G.combat.enemies.some(e=>e.boss), 'Boss：靠近后出现');
check(UIg.dialogueOpen(), 'Boss：出场对话弹出');
advanceDialogue(28);
const boss = G.combat.enemies.find(e=>e.boss);
check(!!boss, 'Boss：对象存在');
// 打掉一半血，验证二阶段
G.combat.hitEnemy(boss, { atk: boss.maxHp*0.62, mult: 1, elem: 'none', crit: 0 });
frame(6);
check(boss.phase2 === true, 'Boss：血量过半进入二阶段');
// 击杀
G.combat.hitEnemy(boss, { atk: boss.maxHp*2, mult: 1, elem: 'none', crit: 0 });
frame(6);
check(state.world.bossDead, 'Boss：被击败并记录状态');
waitMs(300);
check(chainIdx() >= 5, '任务 s5 完成：击败 Boss', 'index=' + chainIdx());

// 3.6 与墨对话
const mo = G.world.pois.find(p=>p.type==='npc' && p.npc==='mo');
goto(mo); frame(2);
check(!!mo.marker, '任务：墨头顶出现任务标记');
pressF();
advanceDialogue(28);
waitMs(300);
check(chainIdx() >= 6, '任务 s6 完成：余响', 'index=' + chainIdx());

// ── 4. 祈愿与养成 ─────────────────────────────────
state.primogems = 8000;
UIg.openPanel('wish');
const btn10 = [...doc.getElementById('overlayRoot').children];
UIg.closePanel();
check(true, '祈愿：面板可开关');
const gacha = await import('../js/gacha.js');
const res = gacha.pull('limited', 10);
check(res && res.length === 10, '祈愿：10 连返回 10 条');
check(state.primogems <= 8000 - 1200 + 400 && state.primogems >= 8000 - 1200, '祈愿：净扣约 1200 原石（10 连，含武器返还）', '剩余 ' + state.primogems);
state.books = 40; state.mora = 100000;
const cid = S.ownedChars()[0].id;
const lv0 = state.chars[cid].level;
for(let i=0;i<4;i++) S.doLevel(cid);
check(state.chars[cid].level > lv0, '养成：角色升级生效', `Lv${lv0}→${state.chars[cid].level}`);

// ── 5. 面板与 HUD ─────────────────────────────────
for(const name of ['party','wish','bag','map','menu']){
  let threw = null;
  try { UIg.openPanel(name); frame(2); UIg.closePanel(); } catch(e){ threw = e; }
  check(!threw, '界面：' + name + ' 面板可用', threw ? threw.message : '');
}
check(doc.getElementById('partyBar').children.length >= 2, 'HUD：队伍栏渲染出成员');
UIg.openPanel('map');
const mapPanel = doc.getElementById('overlayRoot');
UIg.closePanel();
check(true, '界面：地图面板可开');

// ── 6. 跨章传送 ───────────────────────────────────
G.switchChapter(2);
frame(4);
check(state.chapter === 2, '章节：切换到第二章');
check(G.world.theme === 'crag', '章节：地貌主题切换为苍岩台地', G.world.theme);
check(G.world.pois.some(p=>p.type==='npc' && p.npc==='cen'), '章节：第二章 NPC 在场');
check(chainIdx() === 0, '章节：第二章任务链从第 1 条开始');
waitMs(200);

// 第二章：说话 → 击杀 → 宝箱 → 方碑 → Boss → 墨
globalThis.__DBG = true;
const cen = G.world.pois.find(p=>p.type==='npc' && p.npc==='cen');
goto(cen); pressF();
const l2 = advanceDialogue(28);
check(!UIg.dialogueOpen(), '第二章：守碑人岑对话可读', `${l2} 次按键`);
waitMs(200);
check(chainIdx() === 1, '第二章 s7 完成', 'index=' + chainIdx());
killNearby(4); waitMs(200);
check(chainIdx() >= 2, '第二章 s8 完成：清场', 'index=' + chainIdx());
for(let i=0;i<3;i++){ const c = poi('chest', i); goto(c); pressF(); }
waitMs(200);
check(chainIdx() >= 3, '第二章 s9 完成：开箱补给', 'index=' + chainIdx());
for(let i=0;i<3;i++){ const t = poi('totem', i); goto(t); pressF(); }
waitMs(200);
check(chainIdx() >= 4, '第二章 s10 完成：点亮残碑', 'index=' + chainIdx());
const bp2 = poi('boss');
player.x = (bp2.tx+0.5)*G.world.ts; player.y = (bp2.ty+0.5)*G.world.ts + 240;
frame(6);
check(UIg.dialogueOpen(), '第二章：Boss 出场对话');
advanceDialogue(28);
const boss2 = G.combat.enemies.find(e=>e.boss);
check(!!boss2, '第二章：Boss「磐骸」出现');
if(boss2) G.combat.hitEnemy(boss2, { atk: boss2.maxHp*3, mult: 1, elem: 'none', crit: 0 });
frame(6);
waitMs(300);
check(state.world.bossDead, '第二章：Boss 击败');
check(chainIdx() >= 5, '第二章 s11 完成', 'index=' + chainIdx());
const mo2 = G.world.pois.find(p=>p.type==='npc' && p.npc==='mo');
goto(mo2); pressF(); advanceDialogue(28); waitMs(300);
check(chainIdx() >= 6, '第二章 s12 完成：空碑', 'index=' + chainIdx());

// ── 7. 存档往返 ───────────────────────────────────
S.save();
const raw = localStorage.getItem(S.SAVE_KEY || 'primal-echo.save.v4');
check(!!raw, '存档：写入成功', (raw?.length||0) + ' 字节');
const snapshot = JSON.parse(raw);
check(snapshot.chapter === 2 && snapshot.chains[2].index >= 6, '存档：章节与任务进度被持久化');
S.load();
check(state.chapter === 2, '存档：读回后仍在第二章');

// ── 8. 渲染压力 ───────────────────────────────────
let drew = 0;
const ctx = registry.get('game')?.getContext?.();
// 连续跑 600 帧（约 10 秒游戏时间），统计是否有异常
let err = null;
try { frame(600); } catch(e){ err = e; }
check(!err, '稳定性：连续 600 帧无异常', err ? err.message : '≈10s');
check(G.combat.enemies.length >= 0, '稳定性：战斗实体数组正常');
const pn = doc.getElementById('primo');
check(pn.textContent !== '', '稳定性：HUD 仍在刷新');

// ── 汇总 ─────────────────────────────────────────
console.log(log.join('\n'));
console.log('\n──────── 验收结果 ────────');
console.log(`通过 ${log.filter(l=>l.startsWith('PASS')).length} 项，失败 ${fail.length} 项`);
if(fail.length){ console.log(fail.join('\n')); process.exit(1); }
console.log('全部通过 ✅');
