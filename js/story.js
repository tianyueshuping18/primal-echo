// ── 剧情：序章《风起之野》──────────────────────────────────────
// 全部原创文本，人物与世界观为本案自创，与任何商业作品无关。

export const NPCS = {
  lan: { name:'岚', title:'营地斥候', elem:'anemo', color:'#66e0b0' },
  mo:  { name:'墨', title:'深渊使者', elem:'electro', color:'#a98bff' },
  yan: { name:'研', title:'工匠', elem:'geo', color:'#ffcf5c' },
};

export const DIALOGUES = {
  intro: [
    { who:'lan', text:'……听得见吗？{name}。' },
    { who:'lan', text:'风从裂界那边吹过来的时候，整片野地都在抖。你倒好，睡得比石头还沉。' },
    { who:'lan', text:'我叫岚，风起营地的斥候。三天前地脉断了，三座方碑一齐暗下去。' },
    { who:'lan', text:'碑一暗，荒原上的东西就开始乱走——游荡者、弩手，还有从裂缝里爬出来的深渊祭司。' },
    { who:'lan', text:'你是唯一还能听见元素回响的人。{name}，先试试手：砍倒几个游荡者给我看看。' },
  ],
  afterKill: [
    { who:'lan', text:'不错，手感还在。' },
    { who:'lan', text:'接下来是正事——三座方碑，分别在营地东、西、北。走上去，把手按在碑面上。' },
    { who:'lan', text:'元素会认得你。碑亮起来，地脉就会重新接上。' },
  ],
  totemsDone: [
    { who:'lan', text:'三碑都亮了……等等，地面在响。' },
    { who:'lan', text:'北边！裂界开了——那不是游荡者能弄出来的动静。' },
    { who:'lan', text:'深渊之眼醒了。回响者，这一次别留手。' },
  ],
  bossIntro: [
    { who:'mo', text:'……你比上一任回响者，亮得多。{name}。' },
    { who:'mo', text:'这颗眼只是看着你，还没打算眨眼。别急着高兴。' },
  ],
  afterBoss: [
    { who:'mo', text:'有意思。元素居然愿意为一个凡人重新排队。' },
    { who:'mo', text:'我叫墨。裂界那头的门，是我推开的——但推开它的理由，你还没资格听。' },
    { who:'mo', text:'等你把苍岩台地的第二座碑也点亮，我们再见。' },
    { who:'lan', text:'……他就这么走了。' },
    { who:'lan', text:'别追。先把营地修好。你今天的名字，会写进风里。' },
  ],
};

// 序章任务链
export const STORY_QUESTS = [
  { id:'s1', act:'第一幕 · 醒来', title:'和岚说话', text:'营地中央的斥候在等你（靠近按 F）',
    goal:{ type:'talk', n:1 }, npc:'lan', reward:{ primogems:120, mora:600, books:3 } },
  { id:'s2', act:'第一幕 · 醒来', title:'试炼', text:'击败 3 名荒原游荡者',
    goal:{ type:'kill', n:3 }, reward:{ primogems:120, mora:700, books:3 } },
  { id:'s3', act:'第二幕 · 三碑共鸣', title:'点亮方碑', text:'点亮 3 座元素方碑',
    goal:{ type:'totem', n:3 }, reward:{ primogems:160, mora:900, books:4 } },
  { id:'s4', act:'第二幕 · 三碑共鸣', title:'整备', text:'开启 2 个宝箱补给',
    goal:{ type:'chest', n:2 }, reward:{ primogems:120, mora:800, books:3 } },
  { id:'s5', act:'第二幕 · 三碑共鸣', title:'深渊之眼', text:'前往北境，击败深渊之眼',
    goal:{ type:'boss', n:1 }, reward:{ primogems:320, mora:2400, books:8 } },
  { id:'s6', act:'第三幕 · 余响', title:'余响', text:'与墨对话（Boss 战场中央）',
    goal:{ type:'talk', n:1 }, npc:'mo', reward:{ primogems:200, mora:1200, books:5 } },
];

export const ACT_NAMES = ['第一幕 · 醒来', '第二幕 · 三碑共鸣', '第三幕 · 余响'];
