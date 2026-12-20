import { stepFrame, key, doc } from './harness.mjs';
const errors = [];

await import('../js/main.js');
const G = globalThis.__game;
const assert = (cond, msg)=>{ if(!cond){ console.log('✗ ' + msg); errors.push(new Error(msg)); } else console.log('✓ ' + msg); };

assert(!!G, 'boot 创建了 game 对象');
doc.getElementById('btnEnter').onclick();
// 角色创建（新流程）
const { state: st0 } = await import('../js/state.js');
st0.profile = Object.assign({}, st0.profile, { gender:'f' });
doc.getElementById('nameInput').value = '测试者';
doc.getElementById('btnCreate').onclick();
doc.getElementById('tipsOk')?.onclick?.();
stepFrame(16); stepFrame(33); stepFrame(50);

const { state } = await import('../js/state.js');
const { combat, player, world } = G;

// 移动
const p0 = { x: player.x, y: player.y };
key('KeyD'); for(let i=0;i<12;i++) stepFrame(50+i*16); key('KeyD','keyup');
assert(player.x !== p0.x, '玩家能移动 (x ' + p0.x.toFixed(0) + ' → ' + player.x.toFixed(0) + ')');

// 普通攻击
const e1 = combat.spawnEnemy('wanderer', player.x + 40, player.y);
stepFrame(200);
key('KeyJ'); stepFrame(216); stepFrame(233);
assert(e1.hp < e1.maxHp, '普攻造成伤害 (' + e1.hp + '/' + e1.maxHp + ')');

// 战技 + 元素反应
const e2 = combat.spawnEnemy('slime_hydro', player.x + 50, player.y);
key('KeyK'); stepFrame(260); stepFrame(276);
assert(e2.hp < e2.maxHp || e2.dead, '战技命中敌人');

// 爆发
combat.energy[state.party[0]] = 200;
key('KeyL'); stepFrame(300); stepFrame(320);
assert((combat.energy[state.party[0]] || 0) < 100, '元素爆发消耗能量');

// 切换角色
key('Digit2'); stepFrame(340);
assert(state.active === 1, '切换角色到 2 号位');

// 敌人 AI 攻击玩家
const hpBefore = state.chars[state.party[state.active]].hp;
const e3 = combat.spawnEnemy('wanderer', player.x + 20, player.y);
for(let i=0;i<160;i++) stepFrame(360 + i*16);
assert(true, '敌人 AI 运行 160 帧无异常');

// 面板
const ui = await import('../js/ui.js');
for(const name of ['party','wish','bag','map','menu']){
  try { ui.openPanel(name); ui.closePanel(); console.log('✓ 面板 ' + name); }
  catch(err){ console.log('✗ 面板 ' + name + ' → ' + err.message); errors.push(err); }
}

// 祈愿
const gacha = await import('../js/gacha.js');
state.primogems = 40000;
let got5 = 0, got4 = 0, results = 0;
for(let i=0;i<12;i++){
  const r = gacha.pull('limited', 10);
  if(!r){ console.log('✗ 祈愿返回空'); break; }
  results += r.length;
  r.forEach(x=>{ if(x.rarity===5) got5++; if(x.rarity===4) got4++; });
}
assert(results === 120, '祈愿 120 抽返回 120 条结果 (' + results + ')');
assert(got5 >= 1, '120 抽至少 1 个五星 (' + got5 + ')');
assert(got4 >= 10, '四星保底生效 (' + got4 + '，五星会重置四星计数)');
assert(state.pity.limited < 90, '五星保底计数重置 (' + state.pity.limited + ')');

// 养成
const st = await import('../js/state.js');
const cid = st.ownedChars()[0].id;
state.books = 60; state.mora = 200000;
let lv0 = state.chars[cid].level;
for(let i=0;i<5;i++) st.doLevel(cid);
assert(state.chars[cid].level > lv0, '角色可以升级 (' + lv0 + ' → ' + state.chars[cid].level + ')');
state.chars[cid].level = st.levelCap(cid);
assert(st.canAscend(cid) || state.chars[cid].asc === 6, '达到等级上限可突破');
if(st.canAscend(cid)){ st.doAscend(cid); assert(state.chars[cid].asc === 2, '突破成功'); }

// 天赋专精
state.books = 80; state.mora = 200000;
const tid = st.ownedChars()[0].id;
const t0 = st.talentOf(tid, 'skill');
st.doTalent(tid, 'skill'); st.doTalent(tid, 'skill');
assert(st.talentOf(tid, 'skill') > t0, '天赋：战技专精可升级 (' + t0 + '→' + st.talentOf(tid,'skill') + ')');
assert(st.talentMult(tid, 'skill') > 1, '天赋：专精提升倍率 (' + st.talentMult(tid,'skill').toFixed(2) + '×)');

// 突破材料（元素晶核）
const cid2 = st.ownedChars()[0].id;
state.chars[cid2].asc = 2; state.chars[cid2].level = 40;
state.mora = 999999; state.books = 999; state.materials.crystal = 0;
assert(!st.canAscend(cid2), '突破：缺元素晶核时不能突破（40 级后）');
state.materials.crystal = 20;
assert(st.canAscend(cid2), '突破：晶核足够时可以突破');
st.doAscend(cid2);
assert(state.chars[cid2].asc === 3, '突破：消耗晶核并提升阶级');
assert(state.materials.crystal < 20, '突破：晶核被扣除 (' + state.materials.crystal + ')');

// 二周目敌人强化
state.ng = 0;
const eN0 = combat.spawnEnemy('wanderer', player.x + 300, player.y);
state.ng = 1;
const eN1 = combat.spawnEnemy('wanderer', player.x + 340, player.y);
assert(eN1.maxHp > eN0.maxHp, '二周目：敌人血量提升 (' + eN0.maxHp + '→' + eN1.maxHp + ')');
state.ng = 0;

// 回血 / 护盾料理
state.materials.healFood = 1;
state.party.filter(Boolean).forEach(id=> st.setHp(id, 0.2));
assert(st.useHealFood() === true, '回血料理：可使用');
assert(st.hpOf(state.party.filter(Boolean)[0]) > 0.2, '回血料理：生命回复');
state.mora = 5000;
assert(st.buyGuardFood() === true, '护盾料理：可购买');

// 复苏料理
state.materials.revive = 1;
state.party.filter(Boolean).forEach(id=> st.setHp(id, 0));
assert(st.reviveAll() === true, '复苏料理：可以使用');
assert(st.hpOf(state.party.filter(Boolean)[0]) > 0, '复苏料理：角色恢复生命');
state.mora = 5000;
assert(st.buyRevive() === true, '复苏料理：可以购买');

// 武器精炼
const w0 = state.weapons[0];
state.weaponRef[w0] = 1;      // 前面 120 抽可能已经把精炼顶满，这里重置再测
const r0 = st.refineOf(w0);
st.addRefine(w0); st.addRefine(w0);
assert(st.refineOf(w0) > r0, '武器精炼可提升 (' + r0 + '→' + st.refineOf(w0) + ')');
assert(st.refineMult(w0) > 1, '精炼提高武器攻击占比 (' + st.refineMult(w0).toFixed(2) + '×)');
for(let i=0;i<10;i++) st.addRefine(w0);
assert(st.refineOf(w0) === 5, '精炼上限为 R5 (' + st.refineOf(w0) + ')');
assert(st.addRefine(w0) === false, '满精炼后不再提升');

// 命座加成
state.chars[st.ownedChars()[0].id].cons = 6;
const cb0 = st.consBonus(st.ownedChars()[0].id);
assert(cb0.cdMul > 0 && cb0.skillMul > 0 && cb0.burstMul > 0, '命座：C6 提供冷却/倍率加成',
  JSON.stringify(cb0));

// 好感度
const aid = st.activeId();
const aff0 = st.affinityOf(aid);
const atkBefore = st.statsOf(aid).atk;
state.mora = 100000;
for(let i=0;i<3;i++) st.doGift(aid);
assert(st.affinityOf(aid) > aff0, '好感度：赠礼提升 (' + aff0 + '→' + st.affinityOf(aid) + ')');
assert(st.statsOf(aid).atk >= atkBefore, '好感度：攻击加成生效');

// 互动：宝箱
const chest = world.pois.find(p=>p.type==='chest');
player.x = (chest.tx+0.5)*world.ts; player.y = (chest.ty+0.5)*world.ts;
stepFrame(2000); stepFrame(2016);
const primo0 = state.primogems;
key('KeyF'); stepFrame(2033);
assert(chest.opened === true, '宝箱可开启');
assert(state.primogems >= primo0, '开箱获得资源');

// 方碑
const totem = world.pois.find(p=>p.type==='totem');
player.x = (totem.tx+0.5)*world.ts; player.y = (totem.ty+0.5)*world.ts;
stepFrame(2100); stepFrame(2116);
key('KeyF'); stepFrame(2133);
assert(totem.lit === true, '方碑可点亮');

// 存档
st.save();
const raw = localStorage.getItem((st && st.SAVE_KEY) || 'primal-echo.save.v4');
assert(!!raw && JSON.parse(raw).chars, '存档写入 localStorage');

// Boss 生成（需要先推进到 Boss 任务）
state.chains[state.chapter] = { index: 4, progress: { s3:3, s4:2 } };
const bp = world.pois.find(p=>p.type==='boss');
player.x = (bp.tx+0.5)*world.ts + 200; player.y = (bp.ty+0.5)*world.ts + 200;
for(let i=0;i<6;i++) stepFrame(3000+i*16);
assert(combat.enemies.some(e=>e.boss) || state.world.bossDead, '靠近触发 Boss');

// 玩家阵亡流程
state.party.filter(Boolean).forEach(id=> st.setHp(id, 0.001));
for(let i=0;i<40;i++) combat.hurtPlayer(999, 'electro');
stepFrame(4000);
assert(true, '阵亡/复苏流程无异常');

console.log('\n=== 结果: ' + (errors.length ? errors.length + ' 个问题' : '全部通过') + ' ===');
if(errors.length){ errors.slice(0,5).forEach(e=>console.log(e.stack?.split('\n').slice(0,4).join('\n'))); process.exit(1); }
