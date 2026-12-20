# 原初回响 · QA 审查报告

- 审查人：qa（**只读审查**，除本文件外未改动任何文件，未执行 git 命令）
- 审查对象：`games/primal-echo`（含第二章 `story2.js`、章节系统、角色创建流程）
- **快照**：审查期间代码持续热更新（12:54→13:09 共 5 轮落盘）。下面所有行号以 **13:09 快照** 为准：

| 文件 | md5（13:09） |
|---|---|
| `js/main.js` | `931b3d721241128c683314d424b0a31c` |
| `js/state.js` | `4da98885b1ce3886448a8bcc6352f3c4` |
| `js/ui.js` | `b7f0aab22e9ccfc2a87f9a2f25c651e7` |
| `js/combat.js` | `283571f55d4cb0e447a83d21384395ca` |
| `js/world.js` | `fac515d291525473c455a4db156465a2` |
| `js/gacha.js` | `e9ae867bd710bb869ef8acdd8a627ab9` |
| `js/data.js` | `cb54fbe27e76f18794b368b200fd466f` |
| `index.html` | `07a580d8773ab59565b371555c0e9806` |
| `test/harness.mjs` | `25a50706d0f60e4660b8056b6fcd281e` |

> 复核记录：13:08 那一轮已修掉「两个祈愿池共用五星保底」（`gacha.js:45-54` 改为按 `bannerId` 计数），并新增角色创建页、把 `WISH_COST` 调到 120。下表的 P0/P1 **全部在新快照上重新复现过**，不是旧结论搬运。

## 0. 结论摘要

| 级别 | 数量 | 一句话 |
|---|---|---|
| **P0** | **3** | 第二段对话起剧情被吞、任务链会永久卡死、旧存档进度被清零 |
| **P1** | **6** | 面板重复累加、祈愿连点叠加扣费、iOS 竖屏死按钮、HUD/小地图高频重建、章节文案错位、对话期间仍在结算 |
| **P2** | **13** | 布局重叠、相机露底、触屏死区、保底文案、死代码、输入框选择等 |

冒烟测试：`node test/smoke.mjs` → **25 项 ✓ 全部通过**（退出码 0）。覆盖移动/攻击/战技/爆发/切人/5 个面板/祈愿/养成/宝箱/方碑/存档/Boss/阵亡，并已适配新的角色创建流程。**不覆盖「第二次对话」和「任务顺序错位」**，所以 P0-1、P0-2 一直是绿的。

---

## P0（卡死 / 白屏 / 存档损坏）

### P0-1　上一段对话遗留的 `keydown` 监听器会秒关新对话：剧情不可读，任务被旧回调推进

**【文件:行号】** `js/ui.js:480-485`（`finish`）、`js/ui.js:487-491`（`keyHandler` + `addEventListener`）、`js/main.js:171`（`if(dialogueOpen()) return;`）

**【现象】** `showDialogue()` 每次往 `window` 挂一个 `keydown` 监听器，但只有「该监听器再次被触发且此刻 `dlgState` 已为 null」时才解绑。于是第一段对话结束后旧监听器仍挂着；玩家按 F 开第二段对话时，事件按注册顺序派发：

1. `main.js` 的处理器先把新对话打开（`dlgState` 变成新的）；
2. **旧监听器在同一事件里紧接着执行**，它看到 `dlgState` 非空，就调「上一段对话的」`next()` → `i++` 越界 → `finish()` → `root.innerHTML=''`、`dlgState=null`，并**再跑一次上一段对话的 `onDone`**（`noteProgress('talk')` 被二次调用）。

结果：第二段对话一个字都看不到，任务却往前走了。桌面键盘路径（F/J/Space/Enter）**必现**；纯触屏（点"F"按钮开对话）不触发。

**13:09 快照实测：**

```
起始 keydown 监听器数 = 1   链 = {"index":0,"progress":{}}
第一次对话打开 = true        监听器数 = 2
点完全程 clicks = 10  关闭 = true  链 = {"index":1,"progress":{"s1":1}}  监听器数 = 2  ← 结束时没解绑
第二次：打开 = true   按 F 后仍打开 = false                                    ← 秒关
Boss 对话（主循环触发）：打开 = true   按空格后仍打开 = false                   ← 同样被吞
链 index=5 → 按 F → dialogueOpen=false，链 index=6：任务在“没看到剧情”的情况下完成
```

**【复现步骤】**
1. 新建角色进入游戏，走到营地岚旁边按 F，点完 5 行；
2. 再按一次 F；
3. 对话框闪一下消失，什么也读不到，控制台无报错。

**【建议修法】**（`js/ui.js` `showDialogue` 内，三处一起改）

```js
const token = { wrap };              // 本次对话的身份
dlgState = token;
let finished = false;
function keyHandler(e){                              // 函数声明，finish 里可直接引用
  if(dlgState !== token) return;                     // ← 只处理属于自己的对话
  if(e.code==='KeyF'||e.code==='Space'||e.code==='Enter'||e.code==='KeyJ'){
    e.preventDefault(); next();
  }
}
const finish = ()=>{
  if(finished) return;                               // ← onDone 只跑一次
  finished = true;
  clearInterval(timer);
  window.removeEventListener('keydown', keyHandler); // ← 结束时立刻解绑
  if(dlgState === token){ dlgState = null; currentPanel = null; }
  root.innerHTML = '';
  onDone?.();
};
```
删除原 `keyHandler` 里 `if(!dlgState){ removeEventListener…; return; }` 的自愈式解绑——解绑必须发生在 `finish()`。

---

### P0-2　先点碑/先开箱再接到任务，任务链永久卡死（只能清档）

**【文件:行号】** `js/main.js:311-323`（方碑互动）、`js/main.js:251`（`if(p.type==='totem' && p.lit) continue;`）、`js/state.js:151-164`（`noteProgress` 只认当前任务）、`js/world.js:136`（全图**只有 3 座**方碑）、`js/story.js`（s3 `goal:{type:'totem',n:3}`）、`js/story2.js`（第二章 s10 同样 3 座）

**【现象】** 方碑/宝箱是一次性消耗：点亮后 `nearestPoi()` 直接跳过，再也按不了 F。而进度只统计"当前任务"期间发生的事件。全图恰好 3 座碑、s3 恰好要 3 座 → **一座都不能提前点**。宝箱同理（s4 要 2 个、共 6 个；把 6 个开完就锁死）。这是存档进入**不可恢复状态**，只能"清除存档并重开"。

**13:09 快照实测：**

```
初始链 = {"index":0,"progress":{}}
三碑点亮 = 3   链 = {"index":0,"progress":{}}      ← 不在当前任务，不记进度
与岚对话后 链 = {"index":1,"progress":{"s1":1}}
杀 3 只后  链 = {"index":2,"progress":{"s1":1,"s2":3}}
反复对已亮的方碑按 F 后 链 = {"index":2,…}  当前任务 = s3 / goal=totem   → 卡死
```

**【复现步骤】**
1. 新档进入，先走到营地外任意方碑按 F 点亮；
2. 按正常流程：与岚对话（s1）→ 杀 3 只（s2）；
3. s3 要求点亮 3 座，此时只剩 2 座可点，任务栏永远停在 2/3。

**【建议修法】** 把"事件计数"改成"世界状态对齐"，让进度不依赖"事件是否发生在任务激活期间"（`js/state.js` 新增，并在 `questProgress()` / `noteProgress()` 里调用）：

```js
function worldCount(type){
  if(type === 'totem') return (state.world.totems || []).length;
  if(type === 'chest') return (state.world.opened || []).length;
  if(type === 'boss')  return state.world.bossDead ? 1 : 0;
  return 0;
}
export function syncQuestProgress(){
  for(let guard = 0; guard < 12; guard++){
    const q = curQuest(); if(!q) break;
    const ch = chain();
    const base = Math.min(worldCount(q.goal.type), q.goal.n);
    if(base > (ch.progress[q.id] || 0)) ch.progress[q.id] = base;   // 只会往前补，不会倒退
    if((ch.progress[q.id] || 0) < q.goal.n) break;
    grant(q.reward); ch.index++;                                    // 直接完成并进入下一环
  }
  save();
}
```
`updateHUD` 每 120ms 调 `questProgress()`，等于自动补算；`noteProgress()` 在 `ch.index++` 后也调一次，保证"点亮最后一座碑"这一帧就把后续可推的任务推完。

---

### P0-3　旧版 v3 存档升级后，任务链与世界进度被静默清零

**【文件:行号】** `js/state.js:50-55`（迁移段），关键两行：`js/state.js:51`（`chains[1]` 补种条件恒为假）、`js/state.js:53-55`（`worlds` 只补当前章节的空壳）

**【现象】** 本次把单世界 `state.world` / 单任务链 `state.quest` 换成 `state.worlds[chapter]` / `state.chains[chapter]`，但 `load()` 没搬旧字段：

- `state.chains = Object.assign(base.chains, raw.chains || {})` → `base.chains[1]` 一定存在，第 51 行 `if(!state.chains[1] || typeof index !== 'number')` **恒为假**，旧 `quest.index` 被丢 → 任务链从 0 重来；
- 旧存档没有 `worlds` → 第 55 行给当前章节塞了空的 `{opened:[],totems:[],bossDead:false}` → 宝箱全复原、方碑全灭、Boss 复活。

**13:09 快照实测**（造一份改动前存档：`quest.index=5`、`opened 3`、`totems 3`、`bossDead=true`）：

```
原石/角色等级/保底 均保留 = true
任务：老存档 quest.index=5 → 现链 index = 0     进度表 = {}
世界：opened 3→0   totems 3→0   bossDead true→false
```

**【复现步骤】** 用改动前导出的 `localStorage['primal-echo.save.v3']` 打开新版 → 任务回到"和岚说话"、营地外宝箱全部重新出现、Boss 复活。

**【建议修法】**（`js/state.js` `load()`，放在 `state.chains` 合并之前）

```js
// 1) 旧单链 → chains[1]
if(!raw.chains && raw.quest){
  state.chains[1] = { index: raw.quest.index || 0, progress: { ...(raw.quest.progress || {}) } };
}
// 2) 旧单世界 → worlds[1]
if(!raw.worlds && raw.world){
  state.worlds[1] = {
    opened: [...(raw.world.opened || [])],
    totems: [...(raw.world.totems || [])],
    bossDead: !!raw.world.bossDead,
  };
}
state.chains = Object.assign(base.chains, raw.chains || {});
state.worlds = Object.assign(base.worlds, raw.worlds || {});
```
第 51 行改成"只在 `chains[1]` 真的缺失时才补种"，别让它继续掩盖这层迁移。

---

## P1（明显影响体验 / 性能）

### P1-1　队伍面板每点一次"升级/突破/编队"，整块内容重复追加一份

**【文件:行号】** `js/ui.js:181`（升级）、`js/ui.js:184`（突破）、`js/ui.js:192`（编队）、`js/ui.js:149-199`（`panelParty` 只 append 不清空）

**【现象】** `panelParty(panel)` 是追加式渲染：每次调用都再 `head(panel,…)` 一次、再 `appendChild(wrap)` 一次。养成操作回调里直接 `panelParty(panel)` → 标题、卡片列表、编队按钮全部再来一份。**实测连点 5 次升级：`panel.children` 2 → 12**（每次 +2），玩家看到 6 个"队伍与养成"标题、重复卡片、滚动位置乱跳。

**【复现步骤】** 打开"队伍与养成"，资源调多，对同一张卡连点"升级"5 次。

**【建议修法】** 三处回调改成整块重开（`openPanel` 本身重建，天然幂等）：

```js
lvBtn.onclick  = ()=>{ if(doLevel(c.id)){ toast(`…`); openPanel('party'); updateHUD(); } };
ascBtn.onclick = ()=>{ if(doAscend(c.id)){ toast(`…`); openPanel('party'); updateHUD(); } };
b.onclick      = ()=>{ setPartySlot(i, c.id); openPanel('party'); updateHUD(); };
```

---

### P1-2　祈愿按钮连点：两层结果弹窗叠加，720ms 内可重复扣费

**【文件:行号】** `js/ui.js:249-260`（`doWish` 无锁）、`js/ui.js:262-292`（`showResults` 每次新建一层 `.result`）

**【现象】** 点"祈愿 ×10"后有 720ms 悬念定时器，期间按钮既没禁用也没重入保护。连点两下 = 两次 `pull()` = 扣 2×1200 原石 + `#app` 里叠两层 `.result`；玩家要连点两次"确定"，且第一次"确定"会 `closePanel(); openPanel('wish')` 把下层弹窗顶在面板之上。**13:09 实测：结果覆盖层数量 = 2。**

**【复现步骤】** 原石 ≥ 2400，打开祈愿，快速连点"祈愿 ×10"两下，0.8 秒后数全屏结果层数。

**【建议修法】**

```js
function doWish(bannerId, n, panel){
  if(panel._busy) return;                                   // ← 重入保护
  panel._busy = true;
  panel.querySelectorAll('.wishbtn').forEach(b => b.disabled = true);
  const sus = el('div','wishsus', '…');
  document.getElementById('app').appendChild(sus);
  sfx.ui();
  setTimeout(()=>{
    sus.remove();
    panel._busy = false;                                    // 结果出来后再允许操作
    const res = pull(bannerId, n);
    if(!res){ panel.querySelectorAll('.wishbtn').forEach(b => { if(!b.disabled) b.disabled = false; }); return; }
    showResults(res, ()=>{ closePanel(); openPanel('wish'); updateHUD(); });
    updateHUD();
  }, 720);
}
```

---

### P1-3　iPhone 竖屏首屏："进入横屏"是死按钮，唯一出口是 11px 小字

**【文件:行号】** `js/main.js:53-63`（`tryLandscape`）、`index.html:333`（`#btnLandscape`）、`index.html:232-247`（`.rotate` 遮罩 `z-index:75`）、`index.html:339`（`#btnStayPortrait` 11px 小字）

**【现象】** `tryLandscape()` 依赖 `documentElement.requestFullscreen()` + `screen.orientation.lock('landscape')`；iOS Safari 两者都没有，函数**静默空转**：点"进入横屏"屏幕不动、遮罩仍在。`body.portrait` 遮罩 `z-index:75` 压住标题页（60）、也压住新的角色创建页（70），玩家会以为游戏挂了。**13:09 实测（390×844 + coarse pointer）：**

```
body.touch = true   body.portrait = true
documentElement.requestFullscreen = undefined   screen 全局 = undefined
点“进入横屏”：未抛错，portrait 类仍在 = true
点“仍然竖屏继续”后 portrait = false
```

**【复现步骤】** iPhone Safari 竖屏打开 → "请 横 屏 游 玩" → 点"进 入 横 屏" → 无反应。

**【建议修法】** 先做能力检测，把"能用的那个"做成主按钮：

```js
const canFullscreen = typeof document.documentElement.requestFullscreen === 'function';
const canLock = typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.lock === 'function';
if(!canFullscreen && !canLock){
  document.getElementById('btnLandscape').style.display = 'none';
  const b = document.getElementById('btnStayPortrait');
  b.className = 'enter'; b.style.cssText = 'margin-top:22px;font-size:15px;color:#0a1220';
  b.textContent = '直接开始（横屏体验更好）';
}
```
另外 `tryLandscape()` 里 `el.requestFullscreen().then(go).catch(go)` 遇到**同步抛错**不会走 `.catch`，建议 `try{ …; }catch(e){ go(); }` 包一层。

---

### P1-4　HUD 每 120ms 全量重建 DOM，并在重建里反复创建 4 张立绘 `<img>`

**【文件:行号】** `js/main.js:439`（`if(hudT > 0.12){ updateHUD(); }`）、`js/ui.js:54-124`（`updateHUD`）、`js/ui.js:62`（`bar.innerHTML=''` 后逐张重建）、`js/ui.js:49-51`（`portrait()` 拼 `<img src="assets/portraits/xx.svg">`）、`js/ui.js:113`（技能按钮 `innerHTML`）

**【现象】** 每 0.12 秒清空重建 4 张队伍卡（每张一个 `<img>`）、重写任务栏、重写技能按钮 `innerHTML`（`conic-gradient` 冷却层被销毁重建，冷却环动画会跳）。**13:09 实测 5 秒（300 帧）：`innerHTML` 赋值 228 次 ≈ 45.6 次/秒，`appendChild` 76 次 ≈ 15.2 次/秒**；`<img>` 按 4×8.3 ≈ 33 个/秒 创建销毁。这是移动端掉帧与发热的主要来源之一，也是 `.pc` 的 `transition` 永远看不到效果的原因。

**【复现步骤】** DevTools Performance 录制 5 秒站立画面，看每 120ms 一波的 `#partyBar` 重建与 `Recalculate Style`。

**【建议修法】** 队伍栏只在"队伍变化/换人"时重建，每帧只改数值：

```js
const pcRef = new Map();                 // charId -> { root, hp, en }
function buildPartyBar(){ /* 现在 forEach 那段搬进来，并把三个节点存进 pcRef */ }
export function updateHUD(){
  if(pcRef.size !== partyIds().length || [...pcRef.keys()].join() !== partyIds().join()) buildPartyBar();
  for(const [cid, r] of pcRef){
    r.hp.style.width = Math.round(hpOf(cid)*100) + '%';
    r.en.style.width = Math.round(clamp((G?.combat?.energy?.[cid]||0)/CHAR_BY_ID[cid].burst.cost,0,1)*100) + '%';
    r.root.classList.toggle('on', state.party[state.active] === cid);
  }
  // 资源/任务文本：if(txt !== lastTxt) 再写
}
```
技能按钮同理：保留那个 `cdv` 节点，只 `setProperty('--p', …)` 和改 `textContent`。

---

### P1-5　小地图每 0.35 秒把 76×76 全图重画一遍

**【文件:行号】** `js/main.js:440`（`if(miniT > 0.35){ drawMini(); }`）、`js/main.js:453-459`（`drawMini`）、`js/world.js:307-327`（`drawMinimap` 双层 for 逐格 `fillRect`）

**【现象】** 每次重绘遍历 `76×76 = 5776` 格逐格 `fillRect`，地形是静态的却从不缓存。**13:09 实测：5 秒内小地图 `fillRect` 75,088 次（≈1.5 万次/秒）**，地图面板再额外跑一遍。

**【复现步骤】** 站着不动，Performance 过滤 `drawMinimap`，看每 350ms 一次的长任务。

**【建议修法】** 地形预渲染到离屏 canvas，之后每次只 `drawImage` 一张图 + 画 POI：

```js
buildMiniCache(){
  const c = document.createElement('canvas'); c.width = this.w; c.height = this.h;
  const x = c.getContext('2d');
  const mini = { [T.WATER]:'#12304f',[T.SAND]:'#8f8059',[T.GRASS]:'#315d3b',[T.STONE]:'#4a5665',[T.TREE]:'#24472e',[T.ROCK]:'#5b6675' };
  for(let y=0;y<this.h;y++) for(let i=0;i<this.w;i++){
    x.fillStyle = mini[this.tiles[this.idx(i,y)]] || '#315d3b';
    x.fillRect(i, y, 1, 1);
  }
  this._mini = c;
}
drawMinimap(ctx, player, size){
  if(!this._mini) this.buildMiniCache();
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0,0,size,size);
  ctx.drawImage(this._mini, 0, 0, this.w, this.h, 0, 0, size, size);   // 1 次代替 5776 次
  …原 POI / 玩家绘制…
}
```
换章节时 `world` 重建，`_mini` 自动失效。

---

### P1-6　章节相关文案/状态没跟着切章走

**【文件:行号】** `js/ui.js:334`（地图面板标题硬编码"风起之野"）、`js/ui.js:89`（全清文案硬编码"风起之野暂时安宁"）、`js/main.js:403-407`（`flags.bossHint` 两章共用一个标志）、`js/main.js:621`（NPC 交互提示显示"F 恢复"）、`js/main.js:104`（首次提示固定 WASD/键盘，触屏设备也这么写）

**【现象】** 切到第二章后：地图面板标题仍是"风起之野"；任务全清仍写"风起之野暂时安宁"；第二章的"Boss 还没到时候"提示因 `bossHint` 已在第一章置位而永不再出现；走到岑/烬/洄面前提示"F 恢复"（其实是对话）。不崩，但直接把玩家引到错误预期。

**【复现步骤】** 完成序章 → 地图面板"前往苍岩台地" → 再开地图看标题；清空第二章任务看任务栏文案。

**【建议修法】**

```js
const CH_NAME = { 1:'风起之野', 2:'苍岩台地' };
// panelMap
head(panel, `地图 · ${CH_NAME[state.chapter] || '未知区域'}`, '点击传送锚点可快速移动');
// updateHUD 全清分支
qb.innerHTML = `<div class="qt">委托全部完成</div><div>${CH_NAME[state.chapter]}暂时安宁。祈愿与探索仍可继续。</div>`;
// Boss 提示按章节记
if(… && !state.flags['bossHint'+state.chapter]){ state.flags['bossHint'+state.chapter] = true; save(); … }
// drawPrompt
const label = promptPoi.type==='chest' ? 'F 开启宝箱'
            : promptPoi.type==='totem' ? 'F 共鸣方碑'
            : promptPoi.type==='npc'   ? 'F 交谈' : 'F 恢复';
```

---

## P2（打磨项）

**P2-1　竖屏下 Boss 血条压住小地图** — `index.html:238`（`.bossbar{position:absolute;left:50%;width:min(420px,62vw)}`）vs `index.html:43`（`.minimap-wrap` 112px 左上）。`.bossbar` 虽写在 `.hud-left` 里，但 `absolute` 的包含块是 `.hud`，实际是**屏幕居中**：390 宽时占 x≈74–316，小地图 x≈10–122，重叠 48px。修：`@media (max-aspect-ratio:1/1){ .bossbar{top:auto;bottom:calc(150px + env(safe-area-inset-bottom));width:min(320px,86vw)} }`。

**P2-2　相机 clamp 用 `W/2*0.6`，靠边露黑边** — `js/main.js:384-385`。视图半宽是 `W/2`，却允许相机再往里 40%：1440 宽时露 288px 空白，860 宽时 172px。修：`clamp(cam.x, W/2, world.pxW - W/2)`（`cam.y` 同理），或在 `world.draw` 里给越界区铺边色。

**P2-3　触屏左半屏 130–214px 是死区** — `js/main.js:217-220`（`if(e.clientX < W*0.55) return;`）。竖屏 390 宽时摇杆（18–130）与攻击区（≥214）之间 84px 宽一条，点下去既不移动也不攻击。修：左半屏点击改成"朝点击方向走一小步/转向"，或把摇杆热区扩成 `left:0;width:45vw;height:45vh` 的透明容器。

**P2-4　`.stick` / `#app` 缺 `touch-action:none`** — `index.html:85`。`pointerdown` 里 `preventDefault()` 拦不住页面平移/缩放，真正生效的是 `touch-action`（canvas 有，摇杆容器没有）。修：`.stick,#app,.actions{touch-action:none}`。

**P2-5　十连保底文案 + 出五星时四星计数被清零（还带一句死代码）** — `js/gacha.js:54`：`state.pity.four = Math.max(0, state.pity.four - 1) > 0 ? 0 : 0;` 两支都是 0，等价于无条件清零。后果：一次十连里先出五星，四星计数被重置，后面 9 抽不再保证四星 → 十连可能出现"1 个五星 + 9 个三星"，与按钮上"×10 保底四星"不符。修：删掉那句里的三元，并决定口径——要么出五星时**保留**四星计数（原意），要么把文案改成"每 10 抽必得四星或以上"。

**P2-6　祈愿面板每次重开跳回限定池** — `js/ui.js:205`（`panel.dataset.banner || 'limited'`）+ `openPanel` 每次新建 panel，`dataset` 是空的。玩家在常驻池抽完，结果页关掉后回到限定池。修：把 tab 记在模块变量 `let lastBanner='limited'`，切换时回写。

**P2-7　对话/面板打开期间，`setTimeout`/`setInterval` 的伤害仍在结算** — `js/combat.js:288`（多段爆发 `setInterval`）、`js/combat.js:506`（Boss 雷环 `setTimeout`）。面板打开时主循环用 `update(0,…)` 冻住了敌人，但这些定时器走真实时间：读面板时会被扣血；切章后旧 `combat` 实例被丢弃，定时器还会对着旧数组打完最后几段。修：改成 `this.pending.push({t:0.7, fn})` 在 `update(dt)` 里推进，或在 `switchChapter()`/`closePanel()` 时清理。

**P2-8　主循环触发的对话会直接关掉玩家正在看的面板** — `js/main.js:393-402` 在 `update()` 里 `showDialogue(...)`，而 `showDialogue` 第一行就是 `closePanel()`。在 Boss 附近开背包看一眼会被强制弹对话、面板丢失。修：`showDialogue` 前 `if(isPanelOpen()) return;` 并把 `bossSpawned` 回滚，等面板关闭后的下一帧再触发。

**P2-9　渲染每帧新建径向渐变** — `js/main.js:635`（`drawVignette`）、`js/combat.js:661`（burst 特效）。**实测主画布 371 次 `fillRect`/帧（60fps ≈ 2.2 万次/秒）**，渐变还要每帧重新分配。修：暗角渐变在 `resize()` 时建一次存模块变量；burst 渐变按（颜色, 半径档）缓存。

**P2-10　"突破"按钮把等级上限当星级** — `js/ui.js:182`：`突破 →${levelCap(c.id)+(asc<6?1:0)}★`，Lv20 的角色显示"突破 →21★"。修：`突破 → Lv.${ASCEND_CAP[asc+1]}`。

**P2-11　死代码 / 误导性三元** — `js/ui.js:2` 导入的 `QUESTS`/`CHEST_TABLE` 未使用（`data.js` 的 `q1–q5` 与剧情任务链 `STORY_QUESTS` 重复，容易让人以为还有另一套任务）；`js/ui.js:426` 的 `refreshIfOpen` 无调用点；`js/ui.js:280` 的 `r.rarity>=4 ? '⚔' : '⚔'` 两支相同。修：删未用导入与 `QUESTS`（或注明"委托系统预留"），删 `refreshIfOpen`，图标直接写 `'⚔'`。

**P2-12　"清空队伍"这类异常状态没有兜底** — `js/state.js:72`（`activeId()` 回落到 `'lin'`）、`js/state.js:167-176`（`setPartySlot` 只校验下标）。把 `state.party` 全置 null 后：HUD 队伍栏空白、`state.active` 仍指 0、`activeId()` 却返回队伍外的 `lin`，`hurtPlayer` 里 `state.party.some(...)` 为假会直接 `partyWipe()`。实测未抛错、`deaths` 未暴涨（`lin` 血量是 1），但状态已自相矛盾。修：`load()` 末尾 `if(!partyIds().length) state.party[0]='lin';`，`save()` 前同样断言，HUD 显示"队伍为空，请在队伍面板编成"。

**P2-13　角色创建页：90ms 预览定时器 + 输入框可能选不中** — `js/main.js:686`（`previewTimer = setInterval(paintPreview, 90)`）在标题/创建页常驻运行，每次 `paintPreview` 都新建一个径向渐变并整只重画角色，属于纯装饰性 11Hz 开销（后台标签页会被浏览器降到 1Hz，但前台一直跑）；另外 `index.html:34` 给 `html,body` 设了 `user-select:none`，`.cinput` 没覆盖，iOS 上名字输入框可能无法定位光标/选择文本。修：`previewTimer` 改成只在可见时跑（`document.hidden` 判断或 `requestAnimationFrame` + 时间差），并给 `.cinput{-webkit-user-select:text;user-select:text}`。

---

## 附 A：模拟矩阵（一次性脚本，全部在 `/tmp/qa/run2`，未进工程）

| # | 场景 | 结果（13:09 快照） |
|---|---|---|
| A | 同一 NPC 连续对话两次（键盘 F） | **P0-1 复现**：第二段对话秒关；Boss 对话按空格同样被吞 |
| M | 遗留监听器 + s6（与墨对话） | **P0-1 复现**：`dialogueOpen=false` 但链 `5→6`，剧情不可见、任务被推进 |
| C | 先点亮 3 座碑，再按顺序做 s1/s2 | **P0-2 复现**：链卡在 s3，反复按 F 无进度 |
| K | 用更新前的 v3 存档启动 | **P0-3 复现**：链 5→0、opened 3→0、totems 3→0、bossDead true→false |
| I | 队伍面板连点升级 5 次 | **P1-1 复现**：`panel.children` 2→12 |
| N | 祈愿 ×10 连点两次 | **P1-2 复现**：两层 `.result` 叠加 |
| P | iPhone 竖屏首屏（390×844，coarse） | **P1-3 复现**：`requestFullscreen`/`screen` 均不存在，按钮空转 |
| L | 5 秒（300 帧）DOM/绘制计数 | innerHTML 228 次（45.6/s）、appendChild 76 次（15.2/s）、主画布 371 fillRect/帧、小地图 5.4k fillRect/次（每 0.35s） |
| E | 连续切换角色 50 次 | 无异常；成功 26/50（空位 `setActive` 返回 false，符合预期） |
| F | 祈愿 1000 抽（两池交替） | 无异常；五星 16（1.60%）、四星 123（12.3%）；保底已按池分开（13:08 修复） |
| G | 清空队伍（`party=[null×4]`）后跑 20 帧/开面板/切人 | 无异常、`deaths` 未增长，但状态自相矛盾（P2-12） |
| H | 面板开关 100 轮（5 种 ×100 = 500 次） | 无异常 |
| J | 任务全清后再交互 / 章节来回切 3 次 | 无异常；章节按钮出现、存档 `chapter` 跟随 |
| Q | 3 分钟（10800 帧）随机操作压测 | **0 异常**，`effects/numbers` 不泄漏，存档 1.4KB |

> 说明：`test/harness.mjs` 的 `removeEventListener` 是空实现，会让"遗留监听器"类问题在测试里无限放大。我的脚本把它补成真实解绑，**P0-1 的复现不依赖这个补丁**（浏览器里同一事件的监听器按注册顺序执行，这条路径真实存在）。

## 附 B：移动端布局核算（CSS 静态推算，未真机截图）

| 视口 | 小地图 | 技能盘（右下） | 摇杆 | 结论 |
|---|---|---|---|---|
| 860×420（横屏，命中 `max-height:460` 紧凑档） | 78px，x 10–88 | 约 166×164，x 682–848 | 96px，x 18–114 | 不重叠；`.pc` 92 宽 4 张一行（386 < 62%×860=533） |
| 390×844（竖屏，点"仍然竖屏继续"） | 112px，x 10–122 | 约 198×164，x 180–378 | 112px，x 18–130 | 技能盘/摇杆间隙 50px 不重叠；**Boss 血条 x74–316 压住小地图**（P2-1）；`.pc` 104 宽只能 2 张一行 |
| 1440×900（超宽） | 112px | 约 198px，x 1230–1428 | x 18–130 | 面板 `min(980px,100%)` 居中；地图边缘露 288px 黑边（P2-2） |

---

## 建议回归测试清单（10 条）

1. **冷启动**：清 `localStorage` → 打开页面 → 进入 → 创建页（选性别、填名字、预览跟着变、空名字回落"回响者"）→ 进入世界，HUD 原石 480、队伍 2 张卡。
2. **连续对话（键盘）**：与岚对话两次，第二次必须完整显示（第一遍 5 行、第二遍 1 行）；中途按 J/Space 只能推进文本、不能关掉对话框。
3. **连续对话（触屏）**：用右下"F"按钮开对话、点对话框推进；两种路径都不能丢对话。
4. **任务顺序**：先点亮 1 座方碑 → 对话 → 杀 3 只 → s3 应显示 1/3 并能继续点剩下 2 座；再补测"先开 2 个宝箱再做 s4"。
5. **存档往返**：做完 s1/s2、开 2 个箱、点亮 1 座碑、抽一次十连 → 刷新 → 章节/任务索引/宝箱/方碑/Boss/队伍/等级/保底全部一致。
6. **旧存档升级**：用改动前导出的 v3 存档覆盖 `localStorage` → 启动 → 任务链与世界进度（宝箱/方碑/Boss）**不得清零**。
7. **养成面板**：连点"升级"5 次、"突破"1 次、编队 3 次，面板始终只有 1 个标题 + 1 份卡片列表。
8. **祈愿**：连点"×10"两次只出 1 层结果；关掉结果后 tab 仍停在刚才的池子；扣费 = 次数×1200。
9. **三档视口截图**：860×420 / 390×844（点"仍然竖屏继续"）/ 1440×900，检查小地图、Boss 血条、任务栏、摇杆、技能盘互不遮挡且不出屏。
10. **章节闭环**：击败深渊之眼 → 与墨对话（能看到文本）→ 地图面板出现"前往苍岩台地" → 切章后标题/任务/Boss 名都是第二章 → 切回序章，宝箱与方碑状态仍是原样。
