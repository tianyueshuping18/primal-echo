// ── 章节总表：把 1–10 章统一成数据 ────────────────────────────────
// 1–3 章沿用 story.js / story2.js / story3.js 的原文；4–10 章在本文件内。
// 每章结构：{ id, name, theme, seed, boss:{name,elem}, npcs, dialogues:{intro,midway,bossIntro,afterBoss}, quests, acts }
import { NPCS as N1, DIALOGUES as D1, STORY_QUESTS as Q1, ACT_NAMES as A1 } from './story.js';
import { NPCS as N2, DIALOGUES as D2, STORY_QUESTS as Q2, ACT_NAMES as A2 } from './story2.js';
import { NPCS as N3, DIALOGUES as D3, STORY_QUESTS as Q3, ACT_NAMES as A3 } from './story3.js';

// 通用任务模板：说话 → 清场 → 打捞 → 点碑 → 首领 → 与墨对话
function quests(prefix, guide, act1, act2, act3, words, rewards){
  const [r1, r2, r3, r4, r5, r6] = rewards || [
    { primogems:200, mora:1000, books:4 },
    { primogems:220, mora:1200, books:4 },
    { primogems:200, mora:1100, books:4 },
    { primogems:300, mora:1800, books:6 },
    { primogems:520, mora:4000, books:12 },
    { primogems:300, mora:2400, books:8 },
  ];
  return [
    { id: prefix+'1', act: act1, title: words.t1, text: words.d1, goal:{ type:'talk', n:1 }, npc: guide, reward: r1 },
    { id: prefix+'2', act: act1, title: words.t2, text: words.d2, goal:{ type:'kill', n: words.kill || 5 }, reward: r2 },
    { id: prefix+'3', act: act2, title: words.t3, text: words.d3, goal:{ type:'chest', n: 3 }, reward: r3 },
    { id: prefix+'4', act: act2, title: words.t4, text: words.d4, goal:{ type:'totem', n: 3 }, reward: r4 },
    { id: prefix+'5', act: act3, title: words.t5, text: words.d5, goal:{ type:'boss', n: 1 }, reward: r5 },
    { id: prefix+'6', act: act3, title: words.t6, text: words.d6, goal:{ type:'talk', n:1 }, npc:'mo', reward: r6 },
  ];
}

const C4 = {
  id: 4, name:'熔风谷', theme:'ember', seed: 112233,
  boss:{ name:'熔心 · 赤王', elem:'pyro' },
  npcs:[
    { id:'tan', name:'炭', title:'窑工头', elem:'pyro', color:'#ff7a4d' },
    { id:'lian', name:'莲', title:'炼金学徒', elem:'hydro', color:'#4dbcff' },
    { id:'ge',  name:'戈', title:'旧军械师', elem:'geo', color:'#ffcf5c' },
  ],
  dialogues:{
    intro:[
      { who:'tan', text:'熔风谷的规矩：别吸气，别回头，别碰红色的石头。' },
      { who:'tan', text:'我叫炭。这里的风一年刮三百天，剩下的六十天在烧东西。' },
      { who:'lian', text:'第四颗钉子在地火里。我们挖了半年，只挖出一堆会咬人的渣。' },
      { who:'ge',  text:'渣是活的。它们记得自己曾经是山。' },
      { who:'tan', text:'{name}，先把渣清掉，工人才敢下坑。' },
    ],
    midway:[
      { who:'tan', text:'三座火碑在坑壁上，被烟熏了四十年，摸上去还是烫的。' },
      { who:'lian', text:'碑心是空的——又一个。有人比我们快。' },
      { who:'ge',  text:'快的人留了脚印，脚印在熔岩上没化。那不是人。' },
      { who:'tan', text:'点亮它们。地火要认新主人，才肯让路。' },
    ],
    bossIntro:[
      { who:'mo', text:'第四颗钉子，压在地火的心脏上。你听见它跳了吗？' },
      { who:'mo', text:'赤王是它烧出来的影子。影子不会死，只会换一张脸。' },
      { who:'tan', text:'那就连脸一起烧掉。' },
      { who:'mo', text:'{name}，火里没有退路。你也一样。' },
    ],
    afterBoss:[
      { who:'mo', text:'地火息了。熔风谷会下十年的雪——你们该谢谢我。' },
      { who:'mo', text:'第四颗钉子松了。第三颗、第二颗、第一颗，你钉得越紧，它越松。' },
      { who:'tan', text:'他在说什么？' },
      { who:'ge',  text:'他在说：钉子不在外面。' },
      { who:'mo', text:'聪明。可惜聪明的人在谷里活不长。' },
      { who:'lian', text:'……别追了，坑要塌了。' },
    ],
  },
  quests: quests('s19', 'tan', '第十幕 · 熔风谷', '第十一幕 · 火碑', '第十二幕 · 地火之心', {
    t1:'窑工头', d1:'在熔风谷找到炭（靠近按 F）',
    t2:'清渣',   d2:'击败 5 名熔渣造物',
    t3:'下坑',   d3:'开启 3 个矿坑宝箱',
    t4:'火碑',   d4:'点亮 3 座火碑',
    t5:'赤王',   d5:'击败地火中的「熔心 · 赤王」',
    t6:'地火之后', d6:'与墨对话，问清钉子的真相',
  }),
  acts:['第十幕 · 熔风谷','第十一幕 · 火碑','第十二幕 · 地火之心'],
};

const C5 = {
  id: 5, name:'霜鸣高原', theme:'frost', seed: 556677,
  boss:{ name:'霜冠 · 白王', elem:'cryo' },
  npcs:[
    { id:'xue', name:'雪', title:'巡山女', elem:'cryo', color:'#9fe8ff' },
    { id:'lu',  name:'庐', title:'钟楼守', elem:'anemo', color:'#66e0b0' },
    { id:'shi', name:'石', title:'沉默的石匠', elem:'geo', color:'#ffcf5c' },
  ],
  dialogues:{
    intro:[
      { who:'xue', text:'别出声。霜鸣高原的雪会记事，你喊一声，它记十年。' },
      { who:'xue', text:'我叫雪。山下的钟是我敲的，一天一次，敲了十二年。' },
      { who:'lu',  text:'钟不响了。三天前它自己停了，钟舌还在，声音没了。' },
      { who:'shi', text:'……声音被人借走了。' },
      { who:'xue', text:'{name}，先清山道。雪底下的东西，最近学会站起来了。' },
    ],
    midway:[
      { who:'lu',  text:'三座冰碑在山脊上。碑一响，钟就会响。' },
      { who:'xue', text:'冰碑不吃火，只认回响。你身上的东西，它们认得。' },
      { who:'shi', text:'……碑心，也是空的。' },
      { who:'lu',  text:'那第五颗钉子，被人提前拔了。' },
    ],
    bossIntro:[
      { who:'mo', text:'霜冠不是王，是守墓人。它守的那口钟，埋着第一颗钉子。' },
      { who:'mo', text:'你敲响它，雪就化了。雪化了，山就醒了。' },
      { who:'xue', text:'山早该醒。它睡了太久，梦见自己死了。' },
      { who:'mo', text:'{name}，你要叫醒一座山，还是叫醒你自己？' },
    ],
    afterBoss:[
      { who:'mo', text:'钟响了。你听见了吗？第一声，是你自己的。' },
      { who:'lu',  text:'……钟楼塌了半边，声音倒是回来了。' },
      { who:'shi', text:'碑心空着，但碑还站着。空的东西，才立得久。' },
      { who:'mo', text:'第五颗钉子，从来不在山上。它一直在你喉咙里。' },
      { who:'xue', text:'他在说你的声音。' },
      { who:'mo', text:'说对了。可惜，说对了也没用。' },
    ],
  },
  quests: quests('s25', 'xue', '第十三幕 · 霜鸣', '第十四幕 · 冰碑', '第十五幕 · 钟与墓', {
    t1:'巡山女', d1:'在霜鸣高原找到雪（靠近按 F）',
    t2:'清山道', d2:'击败 5 名雪底造物',
    t3:'拾遗',   d3:'开启 3 个雪原宝箱',
    t4:'冰碑',   d4:'点亮 3 座冰碑',
    t5:'白王',   d5:'击败钟楼下的「霜冠 · 白王」',
    t6:'钟声',   d6:'与墨对话，听懂第一声钟',
  }),
  acts:['第十三幕 · 霜鸣','第十四幕 · 冰碑','第十五幕 · 钟与墓'],
};

const C6 = {
  id: 6, name:'雷泽', theme:'storm', seed: 667788,
  boss:{ name:'霆兽 · 无角', elem:'electro' },
  npcs:[
    { id:'ting', name:'霆', title:'引雷人', elem:'electro', color:'#c08bff' },
    { id:'yu',   name:'渔', title:'泽上渔女', elem:'hydro', color:'#4dbcff' },
    { id:'gu',   name:'鼓', title:'哑鼓手', elem:'anemo', color:'#66e0b0' },
  ],
  dialogues:{
    intro:[
      { who:'ting', text:'雷泽的天，一年有八个月在响。剩下四个月在等响。' },
      { who:'ting', text:'我是引雷人。雷落下来之前，我先站在那儿。' },
      { who:'yu',   text:'他站了六年，一次没被劈到。我们怀疑雷怕他。' },
      { who:'gu',   text:'……（敲了两下鼓，鼓没声）' },
      { who:'ting', text:'{name}，把泽里的东西清了。雷要下来了，别让它们抢在前面。' },
    ],
    midway:[
      { who:'yu',   text:'三座雷碑泡在泽水里，只有落雷能点亮。' },
      { who:'ting', text:'碑心在响。它们在数拍子，数到三就开始。' },
      { who:'gu',   text:'……（敲鼓，这次响了一声）' },
      { who:'ting', text:'鼓响了。那就是第三拍。' },
    ],
    bossIntro:[
      { who:'mo', text:'霆兽没有角，因为它把角留在了第六颗钉子上。' },
      { who:'mo', text:'它不吃人，它收集雷声。你的每一次挥砍，都是在喂它。' },
      { who:'ting', text:'那就喂饱它，再把它劈开。' },
      { who:'mo', text:'{name}，你越来越像上一任回响者了。这不是夸奖。' },
    ],
    afterBoss:[
      { who:'mo', text:'泽水退了。雷还会响，但不再为它响。' },
      { who:'ting', text:'六颗钉子了。第七颗在哪儿？' },
      { who:'mo', text:'在你自己数拍子的时候。' },
      { who:'yu',   text:'他每次都这样说话，说一半，留一半。' },
      { who:'gu',   text:'……（鼓声连响三下）' },
      { who:'mo', text:'听见了？三拍之后，我们再见。' },
    ],
  },
  quests: quests('s31', 'ting', '第十六幕 · 雷泽', '第十七幕 · 雷碑', '第十八幕 · 霆兽', {
    t1:'引雷人', d1:'在雷泽找到霆（靠近按 F）',
    t2:'清泽',   d2:'击败 5 名泽中造物',
    t3:'打捞',   d3:'开启 3 个泽上宝箱',
    t4:'雷碑',   d4:'点亮 3 座雷碑',
    t5:'无角',   d5:'击败泽心的「霆兽 · 无角」',
    t6:'三拍',   d6:'与墨对话，问清第七颗钉子',
  }),
  acts:['第十六幕 · 雷泽','第十七幕 · 雷碑','第十八幕 · 霆兽'],
};

const C7 = {
  id: 7, name:'藤海', theme:'verdant', seed: 778899,
  boss:{ name:'母树 · 千手', elem:'dendro' },
  npcs:[
    { id:'teng', name:'藤', title:'爬树人', elem:'dendro', color:'#9be05a' },
    { id:'niao', name:'鸟', title:'语者', elem:'anemo', color:'#66e0b0' },
    { id:'fu',   name:'腐', title:'菌农', elem:'hydro', color:'#4dbcff' },
  ],
  dialogues:{
    intro:[
      { who:'teng', text:'抬头。藤海没有天，只有上面那层叶子，它替天看着我们。' },
      { who:'teng', text:'我爬了二十年，还没爬到顶。有人说顶是假的。' },
      { who:'niao', text:'顶是真的。鸟从那儿下来过，它说上面很亮，亮得没影子。' },
      { who:'fu',   text:'影子都在下面。所以我种菌——菌只长在影子多的地方。' },
      { who:'teng', text:'{name}，先清林。藤最近开始吃活的东西了。' },
    ],
    midway:[
      { who:'niao', text:'三座藤碑长在树根里，被根裹住了。' },
      { who:'fu',   text:'碑心是空的。空得能听见风。' },
      { who:'teng', text:'风是从上面下来的。上面有人在等我们点亮。' },
      { who:'niao', text:'那就点亮。让上面知道，下面还有人。' },
    ],
    bossIntro:[
      { who:'mo', text:'母树有千只手，每只手里攥着一个名字。' },
      { who:'mo', text:'第七颗钉子就在它最里面那只手里。你要拿，就得掰开它。' },
      { who:'teng', text:'它是我们的树。' },
      { who:'mo', text:'它曾经是。现在它是第八颗钉子的养料。' },
    ],
    afterBoss:[
      { who:'mo', text:'树倒了，藤海会塌一半。你们有三个月的时间搬家。' },
      { who:'teng', text:'三个月够爬一次顶了。' },
      { who:'niao', text:'顶上是回响。我早知道，只是没人信我。' },
      { who:'fu',   text:'……影子散了，菌也活不成了。' },
      { who:'mo', text:'{name}，你已经钉回七颗。还剩三颗，和一个人。' },
      { who:'teng', text:'那个人是谁？' },
    ],
  },
  quests: quests('s37', 'teng', '第十九幕 · 藤海', '第二十幕 · 藤碑', '第二十一幕 · 母树', {
    t1:'爬树人', d1:'在藤海找到藤（靠近按 F）',
    t2:'清林',   d2:'击败 5 名林中造物',
    t3:'拾菌',   d3:'开启 3 个林下宝箱',
    t4:'藤碑',   d4:'点亮 3 座藤碑',
    t5:'千手',   d5:'击败树心的「母树 · 千手」',
    t6:'顶',     d6:'与墨对话，问清顶上的回响',
  }),
  acts:['第十九幕 · 藤海','第二十幕 · 藤碑','第二十一幕 · 母树'],
};

const C8 = {
  id: 8, name:'浮岩群岛', theme:'sky', seed: 889900,
  boss:{ name:'岩王 · 负山', elem:'geo' },
  npcs:[
    { id:'yan2', name:'岩', title:'索桥匠', elem:'geo', color:'#ffcf5c' },
    { id:'feng', name:'风', title:'放鸢人', elem:'anemo', color:'#66e0b0' },
    { id:'wu',   name:'雾', title:'看雾的', elem:'cryo', color:'#9fe8ff' },
  ],
  dialogues:{
    intro:[
      { who:'yan2', text:'脚下是空的。别往下看，看了就想跳。' },
      { who:'yan2', text:'我造索桥。造了三十年，桥总是比岛先坏。' },
      { who:'feng', text:'我放鸢。鸢飞到雾里就不回来，所以我一直在放。' },
      { who:'wu',   text:'雾里没有东西。你们只是不肯信。' },
      { who:'yan2', text:'{name}，先把浮岩上的东西清掉，我好把最后一段桥接上。' },
    ],
    midway:[
      { who:'wu',   text:'三座岩碑在最高的三块浮岩上，风大，站不稳。' },
      { who:'feng', text:'我给你放鸢。鸢会替你挡风。' },
      { who:'yan2', text:'碑心是空的。第八颗钉子被人拿走时，连石头都没惊动。' },
      { who:'wu',   text:'能拿走石头的人，只能是石头自己。' },
    ],
    bossIntro:[
      { who:'mo', text:'岩王负山，山就是它自己。它背着的，是整座浮岩群岛。' },
      { who:'mo', text:'你打赢它，岛就落下去。你打不赢，岛还是落下去。' },
      { who:'yan2', text:'那就打完再修。我桥还没接完呢。' },
      { who:'mo', text:'{name}，第八颗钉子，是它主动交出来的。你猜为什么？' },
    ],
    afterBoss:[
      { who:'mo', text:'岛没落。它把山卸下来了，就在你脚下。' },
      { who:'feng', text:'（鸢回来了）……它嘴里叼着东西。' },
      { who:'wu',   text:'一片雾。雾里有字。' },
      { who:'yan2', text:'字是：第九颗。' },
      { who:'mo', text:'第九颗在雾里。你们总算看懂了。' },
      { who:'wu',   text:'雾里没有东西——这句话，我以后不说了。' },
    ],
  },
  quests: quests('s43', 'yan2', '第二十二幕 · 浮岩', '第二十三幕 · 岩碑', '第二十四幕 · 负山', {
    t1:'索桥匠', d1:'在浮岩群岛找到岩（靠近按 F）',
    t2:'清岩',   d2:'击败 5 名浮岩造物',
    t3:'收鸢',   d3:'开启 3 个浮岩宝箱',
    t4:'岩碑',   d4:'点亮 3 座岩碑',
    t5:'负山',   d5:'击败岛心的「岩王 · 负山」',
    t6:'雾里',   d6:'与墨对话，读懂雾里的字',
  }),
  acts:['第二十二幕 · 浮岩','第二十三幕 · 岩碑','第二十四幕 · 负山'],
};

const C9 = {
  id: 9, name:'无光回廊', theme:'void', seed: 990011,
  boss:{ name:'无光 · 回声', elem:'electro' },
  npcs:[
    { id:'ying2', name:'影', title:'提灯人', elem:'pyro', color:'#ff7a4d' },
    { id:'mo2',  name:'默', title:'不说话的', elem:'cryo', color:'#9fe8ff' },
    { id:'huan', name:'环', title:'绕圈的人', elem:'hydro', color:'#4dbcff' },
  ],
  dialogues:{
    intro:[
      { who:'ying2', text:'灯只能照三步。三步之外的东西，会自己走进来。' },
      { who:'ying2', text:'这里没有光，也没有暗。只有回廊，一直转。' },
      { who:'huan', text:'我走了七年，回到过同一个地方四次。第四次我坐下来，不走了。' },
      { who:'mo2',  text:'……（在她手心写了一个字：等）' },
      { who:'ying2', text:'{name}，先清回廊。它们会学你的动作，别用杀招。' },
    ],
    midway:[
      { who:'ying2', text:'三座无字碑。没有字，所以没人知道该写什么。' },
      { who:'huan', text:'碑心是空的。所有的碑心都是空的。' },
      { who:'mo2',  text:'（写下：钉子在你身上）' },
      { who:'ying2', text:'……她说得对。我们一直在钉别人的钉子。' },
    ],
    bossIntro:[
      { who:'mo', text:'回声没有脸，也没有声音。它只重复你。' },
      { who:'mo', text:'你砍它，它砍你。你停，它停。' },
      { who:'ying2', text:'那就站着不动。' },
      { who:'mo', text:'{name}，这一关不考手，考的是你敢不敢不还手。' },
    ],
    afterBoss:[
      { who:'mo', text:'你赢了。因为你终于停下来一次。' },
      { who:'ying2', text:'灯亮了。三步之外，是一条直路。' },
      { who:'huan', text:'……直路？七年了，我第一次看见直路。' },
      { who:'mo', text:'第九颗钉子在回廊尽头。最后一颗，在你身上。' },
      { who:'mo2',  text:'（写下：别拔）' },
      { who:'mo', text:'她说得对。别拔。' },
    ],
  },
  quests: quests('s49', 'ying2', '第二十五幕 · 无光', '第二十六幕 · 无字碑', '第二十七幕 · 回声', {
    t1:'提灯人', d1:'在无光回廊找到影（靠近按 F）',
    t2:'清回廊', d2:'击败 5 名回廊回声',
    t3:'拾灯',   d3:'开启 3 个回廊宝箱',
    t4:'无字碑', d4:'点亮 3 座无字碑',
    t5:'回声',   d5:'击败回廊尽头的「无光 · 回声」',
    t6:'直路',   d6:'与墨对话，走向第十颗钉子',
  }),
  acts:['第二十五幕 · 无光','第二十六幕 · 无字碑','第二十七幕 · 回声'],
};

const C10 = {
  id: 10, name:'回响之环', theme:'aether', seed: 123123,
  boss:{ name:'回响 · 你自己', elem:'anemo' },
  npcs:[
    { id:'lan2', name:'岚', title:'营地斥候', elem:'anemo', color:'#66e0b0' },
    { id:'cen2', name:'岑', title:'守碑人', elem:'geo', color:'#ffcf5c' },
    { id:'mo3',  name:'墨', title:'深渊使者', elem:'electro', color:'#a98bff' },
  ],
  dialogues:{
    intro:[
      { who:'lan2', text:'……你回来了。风起之野等了很久。' },
      { who:'cen2', text:'十座碑都亮了。十颗钉子，九颗在外面。' },
      { who:'mo3',  text:'最后一颗在你身上。我早就说过。' },
      { who:'lan2', text:'环在这里。走进去，你会看见自己。' },
      { who:'cen2', text:'{name}，这一次，别听任何人的。包括我们。' },
    ],
    midway:[
      { who:'mo3', text:'三座回响碑。点亮的不是石头，是你做过的事。' },
      { who:'lan2', text:'你砍过的、救过的、放过的，都会回来站在碑前。' },
      { who:'cen2', text:'打不败的那些，才叫过去。' },
      { who:'mo3', text:'去吧。我在环外面等你。' },
    ],
    bossIntro:[
      { who:'mo3', text:'它长得和你一样。说话也和你一样。' },
      { who:'mo3', text:'它说，拔掉钉子，风就自由了。' },
      { who:'lan2', text:'别信它。它只想让你松手。' },
      { who:'mo3', text:'{name}，最后一战，你打的是自己。' },
    ],
    epilogue:[
      { who:'lan2', text:'风里现在有名字了。你的。' },
      { who:'cen2', text:'十座碑都还亮着。我这辈子没见过这种光景。' },
      { who:'lan2', text:'……以后还会有回响者吗？' },
      { who:'cen2', text:'会。但不会是同一个。' },
      { who:'lan2', text:'那就好。{name}，路上小心。' },
    ],
    afterBoss:[
      { who:'mo3', text:'……你赢了。或者说，你没有松开手。' },
      { who:'lan2', text:'风还在。碑还亮着。' },
      { who:'cen2', text:'十颗钉子。一颗不少。' },
      { who:'mo3', text:'现在我可以告诉你我是谁了——我是第一任回响者。' },
      { who:'mo3', text:'我拔了钉子，所以成了现在这样。你留下了，所以你还能站在这里。' },
      { who:'lan2', text:'……那我们以后，还能见到你吗？' },
    ],
  },
  quests: quests('s55', 'lan2', '第二十八幕 · 回响之环', '第二十九幕 · 回响碑', '第三十幕 · 你自己', {
    t1:'回到起点', d1:'在回响之环找到岚（靠近按 F）',
    t2:'旧影',     d2:'击败 5 名你的旧影',
    t3:'遗物',     d3:'开启 3 个营地宝箱',
    t4:'回响碑',   d4:'点亮 3 座回响碑',
    t5:'你自己',   d5:'击败环心的「回响 · 你自己」',
    t6:'风还在',   d6:'与墨对话，听第一任回响者的结局',
  }),
  acts:['第二十八幕 · 回响之环','第二十九幕 · 回响碑','第三十幕 · 你自己'],
};

export const CHAPTERS = {
  1:{ id:1, name:'风起之野', theme:'meadow', seed:20261220, boss:{ name:'深渊之眼', elem:'electro' }, npcs:N1, dialogues:D1, quests:Q1, acts:A1 },
  2:{ id:2, name:'苍岩台地', theme:'crag',   seed:778899,   boss:{ name:'磐骸', elem:'geo' },       npcs:N2, dialogues:D2, quests:Q2, acts:A2 },
  3:{ id:3, name:'墟海',     theme:'tide',   seed:445566,   boss:{ name:'无面', elem:'hydro' },     npcs:N3, dialogues:D3, quests:Q3, acts:A3 },
  4:C4, 5:C5, 6:C6, 7:C7, 8:C8, 9:C9, 10:C10,
};
// 4–10 章的 npcs 写成数组，这里统一成 {id: {...}}，与 1–3 章一致
for(const c of Object.values(CHAPTERS)){
  if(Array.isArray(c.npcs)) c.npcs = Object.fromEntries(c.npcs.map(n => [n.id || n.name, n]));
}

export const CHAPTER_COUNT = 10;
