// ── 原初回响 · 静态数据 ─────────────────────────────────────────────
export const APP_VERSION = 'v9.4';
export const ELEMENTS = {
  pyro:   { name:'火', color:'#ff7a4d', glow:'rgba(255,122,77,.5)' },
  hydro:  { name:'水', color:'#4dbcff', glow:'rgba(77,188,255,.5)' },
  electro:{ name:'雷', color:'#c08bff', glow:'rgba(192,139,255,.5)' },
  cryo:   { name:'冰', color:'#9fe8ff', glow:'rgba(159,232,255,.5)' },
  anemo:  { name:'风', color:'#66e0b0', glow:'rgba(102,224,176,.5)' },
  geo:    { name:'岩', color:'#ffcf5c', glow:'rgba(255,207,92,.5)' },
  dendro: { name:'草', color:'#9be05a', glow:'rgba(155,224,90,.5)' },
  none:   { name:'物', color:'#d8e6f8', glow:'rgba(216,230,248,.35)' },
};

// 角色：基础数值为 1 级，成长见 state.js
export const CHARS = [
  { id:'lin',  name:'凛', title:'熔星', rarity:5, elem:'pyro',   weapon:'双手剑', baseHP:1180, baseATK:88, baseDEF:56,
    bio:'熔星的女儿，把火当作家书。', quote:'火不会记仇，它只记得谁先松手。',
    lines:["火要是灭了，我就再点一次。", "你站我后面，别站太远。", "下次出征，还带我吗？"],
    skill:{ name:'烈焰斩', cd:6.5, mult:2.35, radius:92, type:'aoe', gain:16, desc:'横扫周身，附加火元素并击退。' },
    burst:{ name:'炽炎领域', cost:60, mult:3.4, radius:128, type:'field', dur:6, tick:1.0, desc:'展开燃烧领域，持续造成火元素伤害。' } },
  { id:'lan',  name:'澜', title:'潮语', rarity:5, elem:'hydro',  weapon:'法器', baseHP:1060, baseATK:82, baseDEF:52,
    bio:'潮语的听者，能从水声里听出别人的心事。', quote:'海从不回答，但它从不忘记。',
    lines:["水声今天很轻，说明你心情不错。", "我把你的名字记在水纹里了。", "要是累了，就靠着我听一会儿。"],
    skill:{ name:'潮汐环', cd:7, mult:1.9, radius:110, type:'aoe', gain:18, desc:'水环扩散，潮湿所有触及的敌人。' },
    burst:{ name:'深海咏叹', cost:64, mult:2.6, radius:120, type:'heal', heal:0.42, desc:'潮声治愈全队，并造成水元素伤害。' } },
  { id:'sun',  name:'隼', title:'雷羽', rarity:5, elem:'electro',weapon:'长柄', baseHP:1120, baseATK:92, baseDEF:54,
    bio:'雷羽的猎手，追过的雷比追过的人多。', quote:'快不是本事，快到最后还站着才是。',
    lines:["你的反应比上次快了半拍。", "雷落下来之前，我替你数三下。", "跟上，别掉队——我说真的。"],
    skill:{ name:'雷矢突进', cd:5.5, mult:2.1, radius:86, type:'dash', gain:15, desc:'向前突刺，命中处爆开雷光。' },
    burst:{ name:'万雷奔袭', cost:58, mult:3.8, radius:118, type:'multi', hits:4, desc:'连续四段雷击，追击范围内目标。' } },
  { id:'yan',  name:'砚', title:'磐岩', rarity:4, elem:'geo',    weapon:'双手剑', baseHP:1020, baseATK:74, baseDEF:74,
    bio:'磐岩的匠人，造过的桥比走过的路长。', quote:'石头不会塌，塌的是人心。',
    lines:["桥我修好了，你随时可以走。", "石头记得每一道裂缝，我记得你。", "下次别一个人冲那么前面。"],
    skill:{ name:'岩壁', cd:8, mult:1.4, radius:96, type:'shield', shield:0.5, gain:16, desc:'升起岩壁，获得护盾并造成岩元素伤害。' },
    burst:{ name:'磐岩坠击', cost:56, mult:3.1, radius:132, type:'aoe', desc:'巨岩砸落，造成大范围岩元素伤害。' } },
  { id:'ji',   name:'霁', title:'霜华', rarity:4, elem:'cryo',   weapon:'单手剑', baseHP:980, baseATK:80, baseDEF:50,
    bio:'霜华的守望者，替高原记着每一场雪。', quote:'冷一点好，冷一点看得清。',
    lines:["雪停了。你要不要看看山？", "我把最暖的那件披风留给你了。", "冷的话，说一声。"],
    skill:{ name:'霜刃', cd:6, mult:2.0, radius:84, type:'cone', gain:15, desc:'挥出霜刃，冻结触及的水元素敌人。' },
    burst:{ name:'极寒领域', cost:60, mult:2.2, radius:124, type:'field', dur:5, tick:0.8, desc:'寒气领域，持续造成冰元素伤害。' } },
  { id:'you',  name:'游', title:'疾风', rarity:4, elem:'anemo',  weapon:'弓', baseHP:940, baseATK:78, baseDEF:46,
    bio:'疾风的信使，把话带到风到不了的地方。', quote:'别站在原地等风，风也会累。',
    lines:["风把你的话带回来了，我听见了。", "下次带你去个风大的地方。", "别担心，我认得回来的路。"],
    skill:{ name:'疾风步', cd:5, mult:1.3, radius:100, type:'dash', gain:14, desc:'疾风冲刺，牵引附近敌人。' },
    burst:{ name:'风卷残云', cost:58, mult:2.9, radius:130, type:'field', dur:5, tick:0.9, desc:'旋风盘旋，持续扩散元素。' } },
  { id:'zhi',  name:'芷', title:'青茵', rarity:4, elem:'dendro', weapon:'法器', baseHP:1000, baseATK:76, baseDEF:48,
    bio:'青茵的育苗人，相信所有荒地都能长出东西。', quote:'活得慢一点，根才扎得深。',
    lines:["这棵苗是你上次踩过的那棵，活了。", "慢慢来，根扎稳了才长得高。", "你要是累了，就坐草地上歇会儿。"],
    skill:{ name:'藤蔓', cd:6.5, mult:1.7, radius:104, type:'aoe', gain:16, desc:'藤蔓破土，缠绕敌人并附加草元素。' },
    burst:{ name:'绽放之森', cost:60, mult:1.8, radius:126, type:'heal', heal:0.34, desc:'森罗生长，治疗队友并催发草元素。' } },
  { id:'ying', name:'萤', title:'流萤', rarity:4, elem:'pyro',   weapon:'弓', baseHP:920, baseATK:82, baseDEF:44,
    bio:'流萤的追光者，专挑夜里最黑的地方走。', quote:'一点火也是火。',
    lines:["夜里我一直在，只是你没看见。", "一点火也是火，一个人也是人。", "下次别把灯吹灭了。"],
    skill:{ name:'流火箭', cd:5, mult:2.2, radius:250, type:'shot', gain:14, desc:'射出流火之箭，远距离命中。' },
    burst:{ name:'萤火燎原', cost:56, mult:3.0, radius:116, type:'aoe', desc:'萤火成焰，灼烧大片区域。' } },
  { id:'chi',  name:'赤羽', title:'灼羽', rarity:5, elem:'pyro',   weapon:'长柄', baseHP:1140, baseATK:95, baseDEF:50,
    bio:'灼羽的遗孤，从灰里把自己捡回来。', quote:'烧干净了，才好重新长。',
    lines:["灰里能长出东西，我试过。", "你身上有烧过的味道，跟我一样。", "别回头，后面我挡着。"],
    skill:{ name:'焚羽突', cd:6, mult:2.2, radius:88, type:'dash', gain:16, desc:'化羽突进，路径点燃。' },
    burst:{ name:'涅槃之翼', cost:62, mult:3.4, radius:126, type:'multi', hits:5, desc:'五段火羽坠击，末段爆炸。' } },
  { id:'mu',   name:'沐雨', title:'听雨', rarity:4, elem:'hydro',  weapon:'单手剑', baseHP:1080, baseATK:70, baseDEF:58,
    bio:'听雨的医者，雨停之前不会离开病人。', quote:'疼就喊出来，雨声会盖住。',
    lines:["雨停之前，我不会走。", "伤口我看了，不深，别怕。", "下次疼就说，别忍着。"],
    skill:{ name:'润物', cd:7.5, mult:1.2, radius:100, type:'heal', heal:0.28, gain:17, desc:'细雨润物，治疗全队。' },
    burst:{ name:'听雨落', cost:60, mult:2.0, radius:122, type:'heal', heal:0.46, desc:'雨幕落下，持续治疗并附加潮湿。' } },
  { id:'jing', name:'惊雷', title:'霆鸣', rarity:4, elem:'electro',weapon:'弓', baseHP:900, baseATK:86, baseDEF:42,
    bio:'霆鸣的哨兵，听得见云里没落下的雷。', quote:'先响的雷不可怕，可怕的是不响的。',
    lines:["云里有雷，还没落。", "我听得见你心跳，比雷快。", "站我旁边，别乱跑。"],
    skill:{ name:'霆矢', cd:5, mult:2.3, radius:300, type:'shot', gain:15, desc:'雷矢贯穿，命中后连锁跳跃。' },
    burst:{ name:'惊蛰', cost:56, mult:3.2, radius:120, type:'aoe', desc:'雷云压境，范围落雷。' } },
  { id:'tai',  name:'苔生', title:'萌生', rarity:4, elem:'dendro', weapon:'长柄', baseHP:1040, baseATK:72, baseDEF:55,
    bio:'萌生的记录者，替每棵树写年表。', quote:'树不说话，但它记得每一年。',
    lines:["这棵树三百岁了，它记得你。", "年表上我写了你的名字。", "树不说话，但它会等你。"],
    skill:{ name:'苔缠', cd:6, mult:1.6, radius:108, type:'aoe', gain:16, desc:'苔蔓缠足，减速敌人。' },
    burst:{ name:'生生不息', cost:58, mult:1.6, radius:128, type:'field', dur:6, tick:1.0, desc:'草木疯长，持续伤害并治疗。' } },
];
export const CHAR_BY_ID = Object.fromEntries(CHARS.map(c=>[c.id,c]));

// 武器（祈愿副产物），atk 为附加攻击力比例基数
export const WEAPONS = [
  { id:'w1', name:'黎明神剑', rarity:3, atk:0.16 },
  { id:'w2', name:'鸦羽弓',   rarity:3, atk:0.16 },
  { id:'w3', name:'沉玉法书', rarity:4, atk:0.28 },
  { id:'w4', name:'断浪长枪', rarity:4, atk:0.28 },
  { id:'w5', name:'霜葬大剑', rarity:4, atk:0.30 },
  { id:'w6', name:'雾切之息', rarity:5, atk:0.46 },
  { id:'w7', name:'终末嗟叹', rarity:5, atk:0.48 },
];

export const ENEMIES = {
  slime_pyro:  { name:'熔岩史莱姆', elem:'pyro',   hp:105, atk:15, r:15, speed:56, melee:true,  exp:15, mora:14, color:'#ff7a4d' },
  slime_hydro: { name:'水泡史莱姆', elem:'hydro',  hp:120, atk:14, r:15, speed:52, melee:true,  exp:15, mora:14, color:'#4dbcff' },
  slime_dendro:{ name:'草绒史莱姆', elem:'dendro', hp:110, atk:14, r:15, speed:50, melee:true,  exp:15, mora:14, color:'#9be05a' },
  wanderer:    { name:'荒原游荡者', elem:'none',   hp:240, atk:24, r:18, speed:74, melee:true,  exp:32, mora:34, color:'#c8a37a' },
  archer:      { name:'逆风弩手',   elem:'none',   hp:170, atk:19, r:16, speed:46, ranged:true,  exp:28, mora:30, color:'#b48ce0' },
  shaman:      { name:'深渊祭司',   elem:'electro',hp:300, atk:22, r:19, speed:44, ranged:true,  exp:46, mora:52, color:'#8a6ad8' },
  hound:       { name:'深渊猎犬', elem:'none', hp:200, atk:22, r:16, speed:118, melee:true,  exp:30, mora:28, color:'#7a5cff' },
  golem:       { name:'岩盔傀儡', elem:'geo',  hp:520, atk:30, r:24, speed:38, melee:true,  exp:64, mora:80, color:'#c8a56a' },
  boss:        { name:'深渊之眼 · 阿比斯', elem:'electro', hp:26000, atk:350, r:44, speed:44, melee:true, boss:true, exp:520, mora:800, color:'#7b5cff' },
};

// 元素反应：aura=身上已有元素，trigger=本次元素
export const REACTIONS = [
  { a:'pyro',  b:'hydro',   name:'蒸发', mult:1.7, color:'#9ad8ff' },
  { a:'hydro', b:'pyro',    name:'蒸发', mult:1.5, color:'#9ad8ff' },
  { a:'pyro',  b:'cryo',    name:'融化', mult:1.9, color:'#ffd0a0' },
  { a:'cryo',  b:'pyro',    name:'融化', mult:1.6, color:'#ffd0a0' },
  { a:'cryo',  b:'electro', name:'超导', mult:1.15, color:'#b9c8ff', resDown:.4 },
  { a:'electro',b:'cryo',   name:'超导', mult:1.15, color:'#b9c8ff', resDown:.4 },
  { a:'hydro', b:'electro', name:'感电', mult:1.25, color:'#c79bff', dot:12 },
  { a:'electro',b:'hydro',  name:'感电', mult:1.25, color:'#c79bff', dot:12 },
  { a:'pyro',  b:'electro', name:'超载', mult:1.5,  color:'#ff9a6a', aoe:70 },
  { a:'electro',b:'pyro',   name:'超载', mult:1.5,  color:'#ff9a6a', aoe:70 },
  { a:'dendro',b:'hydro',   name:'绽放', mult:1.3,  color:'#b6f07a', bloom:true },
  { a:'hydro', b:'dendro',  name:'绽放', mult:1.3,  color:'#b6f07a', bloom:true },
  { a:'dendro',b:'electro', name:'激化', mult:1.45, color:'#7ef0c0' },
  { a:'electro',b:'dendro', name:'激化', mult:1.45, color:'#7ef0c0' },
  { a:'pyro',  b:'dendro',  name:'燃烧', mult:1.2,  color:'#ffb45a', dot:9 },
  { a:'dendro',b:'pyro',    name:'燃烧', mult:1.2,  color:'#ffb45a', dot:9 },
];
// 风/岩：扩散与结晶（触发式）
export const SWIRL_COLOR = '#a5f5d8';
export const GEO_COLOR   = '#ffcf5c';

export const WEAPON_NAMES = ['单手剑','双手剑','长柄','弓','法器'];

export const BANNERS = {
  limited: {
    id:'limited', name:'限定祈愿 · 熔星降世', end:'永久开放',
    five:['lin','chi'], four:['yan','ji','you','zhi','ying','mu','jing','tai'],
    desc:'本期限定五星「凛」概率 UP。90 抽必得五星，最多 2 连不出五星即进入软保底。',
  },
  standard: {
    id:'standard', name:'常驻祈愿 · 万有一握', end:'永久开放',
    five:['lan','sun','chi'], four:['yan','ji','you','zhi','ying','mu','jing','tai'],
    desc:'常驻池：五星角色「澜」「隼」。每 10 抽必得四星或以上。',
  },
};

export const QUESTS = [
  { id:'q1', title:'初至风起之野', text:'与营地旁的元素方碑共鸣（按 F 互动）', goal:{ type:'totem', n:1 }, reward:{ primogems:80, mora:400, books:2 } },
  { id:'q2', title:'清除荒原游荡', text:'击败 4 名敌人', goal:{ type:'kill', n:4 }, reward:{ primogems:80, mora:600, books:2 } },
  { id:'q3', title:'点亮三碑', text:'点亮全部 3 座元素方碑', goal:{ type:'totem', n:3 }, reward:{ primogems:120, mora:800, books:3 } },
  { id:'q4', title:'开启宝箱', text:'开启 4 个宝箱', goal:{ type:'chest', n:4 }, reward:{ primogems:100, mora:700, books:3 } },
  { id:'q5', title:'深渊之眼', text:'击败北境的深渊之眼', goal:{ type:'boss', n:1 }, reward:{ primogems:300, mora:2000, books:6 } },
];

export const MAP = { w:76, h:76, tile:40, seedDefault:20261220 };

export const CHEST_TABLE = {
  common:  { primogems:20, mora:220, books:1, name:'普通宝箱' },
  precious:{ primogems:45, mora:520, books:2, name:'珍贵宝箱' },
  luxurious:{ primogems:80, mora:1000, books:3, name:'华丽宝箱' },
};

export const EXP_TABLE = n => Math.floor(340 * Math.pow(1.16, n - 1));       // 升到 n+1 级所需
export const ASCEND_CAP = { 1:20, 2:40, 3:50, 4:70, 5:80, 6:90 };
