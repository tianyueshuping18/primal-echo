// ── 剧情：第三章《墟海之下》──────────────────────────────────────
// 全部原创文本，人物与世界观为本案自创，与任何商业作品无关。
// 导出结构与 story.js 一致：NPCS / DIALOGUES / STORY_QUESTS / ACT_NAMES。

export const NPCS = {
  zhou: { name:'舟', title:'摆渡人', elem:'hydro', color:'#4dbcff' },
  xin:  { name:'薪', title:'拾荒者', elem:'pyro',  color:'#ff7a4d' },
  qiu:  { name:'秋', title:'末代守碑人', elem:'geo', color:'#ffcf5c' },
};

export const DIALOGUES = {
  intro: [
    { who:'zhou', text:'墟海不渡活人，只渡名字。你要过，就把名字说给我听。' },
    { who:'zhou', text:'……行了，{name}。上船。' },
    { who:'xin',  text:'别信他。他昨天也这么跟三个人说过话，那三个现在都在水底下。' },
    { who:'zhou', text:'他们在水底下，是因为他们不肯付船费。' },
    { who:'qiu',  text:'第三颗钉子就在海眼下面。水位再涨三尺，风起之野和苍岩台地会一起沉。' },
    { who:'qiu',  text:'先把岸上的东西清干净。海眼不喜欢吵。' },
  ],
  midway: [
    { who:'qiu', text:'三座残碑在浅滩上，泡了四十年。碑心还活着。' },
    { who:'xin', text:'活着的东西最容易被人惦记。前两天有人在碑上刻字，刻的不是这里的字。' },
    { who:'zhou', text:'刻字的人没留下脚印。水替他抹了。' },
    { who:'qiu', text:'点亮它们。灯一亮，海眼就会浮上来——它不喜欢亮。' },
  ],
  bossIntro: [
    { who:'mo', text:'第三颗钉子。你来得比我算的快。' },
    { who:'mo', text:'水底下的东西叫「无面」。它没有脸，因为脸都被它借走了。' },
    { who:'qiu', text:'别听他的。它只是饿。饿的东西最好对付——给它一刀。' },
    { who:'mo', text:'你要点亮它，它就会把整片海借走。{name}，这一次，你连尸体都留不下。' },
  ],
  afterBoss: [
    { who:'mo', text:'……三颗钉子。你把它们都钉回去了。' },
    { who:'mo', text:'但海眼底下还有第四颗。那颗不在台地上，也不在水里——在你身上。' },
    { who:'zhou', text:'他说的是回响。你听得见元素，是因为你身上也钉着一颗。' },
    { who:'qiu',  text:'别急着拔。拔了，风就散了。' },
    { who:'mo', text:'慢慢想。我等你。等你想明白，我们再见。' },
    { who:'zhou', text:'船靠岸了。名字我替你留着，别弄丢。' },
  ],
};

// 第三章任务链（id 接续第二章 s7–s12）
export const STORY_QUESTS = [
  { id:'s13', act:'第七幕 · 墟海', title:'摆渡人', text:'在墟海岸边找到舟（靠近按 F）',
    goal:{ type:'talk', n:1 }, npc:'zhou', reward:{ primogems:200, mora:1000, books:4 } },
  { id:'s14', act:'第七幕 · 墟海', title:'清滩', text:'击败 5 名墟海敌人',
    goal:{ type:'kill', n:5 }, reward:{ primogems:220, mora:1200, books:4 } },
  { id:'s15', act:'第七幕 · 墟海', title:'打捞', text:'开启 3 个沉船宝箱',
    goal:{ type:'chest', n:3 }, reward:{ primogems:200, mora:1100, books:4 } },
  { id:'s16', act:'第八幕 · 三碑归位', title:'浅滩残碑', text:'点亮 3 座浅滩残碑',
    goal:{ type:'totem', n:3 }, reward:{ primogems:300, mora:1800, books:6 } },
  { id:'s17', act:'第八幕 · 三碑归位', title:'无面', text:'击败海眼下的「无面」',
    goal:{ type:'boss', n:1 }, reward:{ primogems:520, mora:4000, books:12 } },
  { id:'s18', act:'第九幕 · 第四颗钉子', title:'回响', text:'与墨对话，问清第四颗钉子',
    goal:{ type:'talk', n:1 }, npc:'mo', reward:{ primogems:300, mora:2400, books:8 } },
];

export const ACT_NAMES = ['第七幕 · 墟海', '第八幕 · 三碑归位', '第九幕 · 第四颗钉子'];
