// ── 剧情：第二章《苍岩台地》────────────────────────────────────
// 全部原创文本，人物与世界观为本案自创，与任何商业作品无关。
// 导出结构与 story.js 完全一致：NPCS / DIALOGUES / STORY_QUESTS / ACT_NAMES。
// 说话人 who：本文件 NPCS 的 cen / jin / hui，以及沿用序章的 mo（墨，见 story.js）。
// 集成时请把两章的 NPCS 合并后再交给 showDialogue 解析。

export const NPCS = {
  cen: { name:'岑', title:'守碑人', elem:'geo',   color:'#ffcf5c' },
  jin: { name:'烬', title:'烧窑人', elem:'pyro',  color:'#ff7a4d' },
  hui: { name:'洄', title:'寻水人', elem:'hydro', color:'#4dbcff' },
};

export const DIALOGUES = {
  // 开场：进台地，三人交底
  intro: [
    { who:'cen', text:'台地不欢迎人。这里欢迎石头——石头不会走。' },
    { who:'cen', text:'我叫岑，守碑人。上一座碑亮的时候，{name}，你还没出生。' },
    { who:'jin', text:'他记性差，吹牛很准。我叫烬，烧窑的。' },
    { who:'hui', text:'水在倒流。我打了十年井，头回听见水往上走。' },
    { who:'hui', text:'倒流的方向对着裂界。有人在那头，抽走了台地的水。' },
    { who:'cen', text:'先清掉台地上乱走的东西。我要腾出眼睛看碑。' },
  ],
  // 中段：清场之后、点碑之前
  midway: [
    { who:'cen', text:'碑不是灯，是钉子。三颗钉子钉住地脉，少一颗就漏水。' },
    { who:'jin', text:'所以水才往裂界跑。风起之野那块，只是漏得最晚。' },
    { who:'hui', text:'台地有三座残碑。被砸过，手法很懂行——只砸碑心。' },
    { who:'cen', text:'碑心不在碑上，在石头里。得有人走进去听。' },
    { who:'jin', text:'他说的「走进去」是字面意思。窑里的东西也这么出来的。' },
    { who:'cen', text:'点亮三座。剩下的别问，问了我也答不上。' },
  ],
  // Boss 前：墨拦在碑下
  bossIntro: [
    { who:'mo', text:'又是你。上一任回响者也站在这，说这次会不一样。' },
    { who:'mo', text:'台地这颗碑，我劝你别点。点了，石头会醒。' },
    { who:'cen', text:'石头早就醒了。它夜里替我守碑，只是不认得人。' },
    { who:'mo', text:'守夜的东西饿了很久。它不吃人，吃回响。' },
    { who:'mo', text:'你点亮它，它就来吃你。这买卖挺公道。' },
    { who:'cen', text:'……别听他的。它以前叫「守碑的东西」，名字太长，我叫它石头。' },
  ],
  // Boss 后：碑心是空的
  afterBoss: [
    { who:'mo', text:'它倒了。台地的水，今晚会往回走一点。' },
    { who:'mo', text:'但碑心是空的。有人比我先取走它，而那个人不是我。' },
    { who:'cen', text:'空的。我盯着它看了四十年，没看出它是空的。' },
    { who:'hui', text:'水还在倒流，只是慢了一点。也就是说，有人还在抽。' },
    { who:'mo', text:'苍岩是第二颗钉子。第三颗在墟海底下，正泡着。' },
    { who:'cen', text:'别追他。先把碑立回去——石头倒了自己站不起来。' },
  ],
};

// 第二章任务链（id 接续序章 s1–s6）
export const STORY_QUESTS = [
  { id:'s7', act:'第四幕 · 无水台地', title:'守碑人', text:'在苍岩台地找到岑（靠近按 F）',
    goal:{ type:'talk', n:1 }, npc:'cen', reward:{ primogems:180, mora:900, books:4 } },
  { id:'s8', act:'第四幕 · 无水台地', title:'清场', text:'击败 4 名台地上的游荡者',
    goal:{ type:'kill', n:4 }, reward:{ primogems:200, mora:1100, books:4 } },
  { id:'s9', act:'第五幕 · 第二座碑', title:'凿井补给', text:'开启 3 个宝箱，补上台地的水与粮',
    goal:{ type:'chest', n:3 }, reward:{ primogems:180, mora:1000, books:4 } },
  { id:'s10', act:'第五幕 · 第二座碑', title:'三座残碑', text:'点亮台地上的 3 座残碑',
    goal:{ type:'totem', n:3 }, reward:{ primogems:260, mora:1500, books:6 } },
  { id:'s11', act:'第六幕 · 石心之下', title:'无碑者', text:'击败碑心前的「磐骸」',
    goal:{ type:'boss', n:1 }, reward:{ primogems:420, mora:3200, books:10 } },
  { id:'s12', act:'第六幕 · 石心之下', title:'空碑', text:'与墨对话，问清碑心的去向',
    goal:{ type:'talk', n:1 }, npc:'mo', reward:{ primogems:240, mora:1600, books:6 } },
];

export const ACT_NAMES = ['第四幕 · 无水台地', '第五幕 · 第二座碑', '第六幕 · 石心之下'];
