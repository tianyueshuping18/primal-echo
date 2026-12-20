# RESUME · 原初回响（断点续跑说明书）

> 任何一次新会话/压缩后：先读这个文件，再读 `git log --oneline | head -10`，然后从「下一步」继续。
> 工程：`/root/workspace/games/primal-echo`　线上：https://tianyueshuping18.github.io/primal-echo/
> 仓库：`tianyueshuping18/primal-echo`　Token：`/root/.dsh/github/token`（600，私有，勿外发）

## 铁律
1. 不提交 token、不把用户名/邮箱写进页面或 README。
2. 公开提交作者固定 `Primal Echo <primal-echo@users.noreply.github.com>`。
3. 每次改完必跑 `node test/smoke.mjs`，全绿才 push。
4. 推送：`cd games/primal-echo && git add -A && git commit -m "…" && git push "https://x-access-token:$(cat /root/.dsh/github/token)@github.com/tianyueshuping18/primal-echo.git" main`
5. 全部美术原创（程序化或自绘 SVG），不引入任何第三方商业素材。

## 现状（按文件）
- `index.html`：HUD（小地图/资源/Boss 血条/队伍栏/技能键/摇杆）、横屏优先 + 竖屏旋转提示、对话与抽卡样式、地名横幅。
- `js/data.js`：8 元素、12 角色（lin lan sun yan ji you zhi ying chi mu jing tai）、9 敌人、反应表、双卡池、宝箱表。
- `js/state.js`：存档 v3、队伍、等级/突破、任务进度（接 story.js 的 6 条序章任务）。
- `js/world.js`：76×76 程序化岛屿、树/岩/水、POI（营地/锚点/方碑/宝箱/NPC/Boss）、小地图。
- `js/combat.js`：实时战斗、10 种反应、顿帧/屏震/受击闪白/击退/失衡条/后台支援、Boss 二阶段、领域、投射物。
- `js/gacha.js`：0.6% 基础、74 软保底、90 硬保底、四星 10 抽保底、50/50 大保底。
- `js/ui.js`：HUD 刷新、队伍/祈愿/行囊/地图/设置面板、对话打字机、抽卡悬念与五星闪光。
- `js/story.js`：序章三幕（岚/墨/研）、6 条任务、NPC 对话。
- `js/audio.js`：WebAudio 程序化音效（命中/战技/爆发/祈愿/失衡）。
- `test/harness.mjs` + `test/smoke.mjs`：无浏览器 DOM/Canvas 桩 + 25 条冒烟断言。

## 已完成
- [x] GitHub Device Flow 授权、仓库创建、Pages 上线、提交作者脱敏
- [x] 横屏 HUD 重排、竖屏提示、roundRect 兜底
- [x] 序章剧情/对话系统/任务链、12 角色、命中手感三件套、程序化音效
- [x] Boss 血条（含失衡格）、地名横幅、抽卡悬念动画
- [x] 3D 模式：地形/水面/树林/阴影/天空渐变/相机抬升、DOM 伤害数字、宝箱与 Boss 状态刷新
- [x] 静态检查 test/static.mjs（语法/立绘/隐私/3D 方法/vendor 体积）

## 持续运转协议（2026-12-20 起）
1. 每轮开始：读本文件 → `git log --oneline | head -5` → 跑 `node test/smoke.mjs`、`test/playthrough.mjs`、`test/campaign.mjs`、`test/bosses.mjs`、`test/static.mjs`、`test/perf.mjs`。
2. 挑「下一步」里第一条未完成的做，做完必须：测试全绿 → commit → push → 更新本文件勾选状态。
3. 没有新需求时按优先级自选：3D 打磨 > 手感 > 内容（第三章）> 性能 > 文案。
4. 每 3 轮做一次「验收复跑」：两套测试 + 线上 curl 全部资源 200 + 手机竖屏/横屏布局静态检查。
5. 引擎不关就一直做，直到用户叫停或验收矩阵全绿。

## v4.1 新增
- 秘境二阶段：守卫清空后出现「秘境幻影」首领（55% 血量 / 90% 攻击），奖励提升到 💎320 🪙3000 📖8
- 敌人按 y 轴排序绘制（近处覆盖远处）
- docs/mobile-checklist.md：24 条真机验收步骤；static 测试新增移动端适配检查

## v4.0 新增
- 秘境精英房：门开启后按 F 进入，3 名强化守卫（+60% 血 / +20% 攻），清空奖励 💎260 🪙2400 📖6，一次性
- 小屏横屏适配：<390px / <340px 高度两档压缩（按钮、队伍栏、小地图、对话框）
- 交互提示区分：秘境门 / 机关石 / 木箱

## v3.9 新增
- 角色资料：12 人原创 bio + 台词，角色详情页展示
- 好感度：上场击杀累积（上限 10），每点 +0.5% 攻击（最高 +5%），可用摩拉赠礼
- 队伍面板显示好感度，详情页可赠礼

## v3.7 新增
- 机关石解谜：三块石盘站 0.8 秒点亮（8 秒内全亮）→ 秘境门开启 + 华丽宝箱（2D/3D 双端建模）
- 终章后日谈：通关后再和岚对话，读到结局后续
- 3D：机关石发光、秘境门门框与传送光面

## v3.6 新增
- 角色天赋专精（战技/爆发 Lv.1–10，倍率 +9%/级，书籍+摩拉消耗）
- 分章环境音（低音量垫底 + 慢速呼吸 LFO，随章节切换）
- 六套测试全部纳入每轮回归（smoke/playthrough/campaign/bosses/static/perf）

## v3.4 新增
- 性能验收 test/perf.mjs：30 敌人压力下单帧绘制调用 ≈2300（fillRect 1239 / fill 582 / arc 423），阈值 3600
- 连锁反应、反应环特效、可破坏物、终章演出

## v3.2 新增
- 可破坏物：木箱/矿脉（12 个/章），攻击破坏掉摩拉与阅历；攻击优先锁定敌人
- 第十章终章演出：Boss 倒下后进入「风还在」结算页（统计章节/击杀/宝箱/祈愿/反应/回廊）
- 成就 +1（风还在）

## v3.1 新增
- 2D 缩放（滚轮 / 双指捏合 0.8–1.9）、3D 俯仰（拖动纵向）
- 完美闪避（无敌帧内被打中回能量 + 慢动作）、猎犬突进 AI
- 支线目标（每章 4 项）、首领元素化出招、重击、质量控制（画质档位）

## v2.8 新增
- 十个首领按元素分化出招：熔岩预警、水漩涡弹幕、连锁落雷、冰环、震地、藤蔓、旋风拉拽（js/combat.js bossAI）
- 地面预警系统 hazards：延迟爆炸 + 2D/3D 双端可视化
- 重击（H / 重按钮）：范围伤害 + 失衡累积 + 体力消耗
- 支线目标（每章 4 项可领奖）、测试 test/bosses.mjs（十章首领机制）

## v2.2 新增
- 深渊回廊（无尽波次）模式：菜单 → 深渊回廊；每波奖励原石，全灭自动退出
- 任务指引箭头（屏幕边缘指向当前目标）、连击计数、低血警示、敌人元素附着标
- 成就 21 个、每日委托池 8 条、新手引导清单（8 项埋点）
- 3D：分章灯光氛围、天气粒子、攻击挥砍动画、换章重建场景

## v1.9 新增
- 每章天气/粒子：萤火、浮尘、气泡、余烬、落雪、雷雨（含闪电）、落叶、光点、虚空微光、金色星屑
- 每章杂兵构成随主题变化；首领血量/攻击随章节递增
- 3D：天气粒子系统、换章自动重建场景（dispose + 重建）

## v1.8 新增
- 十章主线：js/chapters.js 统一章节表（1–3 章沿用原 story.js/story2.js/story3.js，4–10 章在本文件）
- 每章独立地貌主题（meadow/crag/tide/ember/frost/storm/verdant/sky/void/aether）、首领名称与元素
- 任务链、对话、NPC 全部由章节表驱动；地图面板可在已完成的章节之间往返
- 新验收 test/campaign.mjs：模拟玩家从建号打到第十章，60 幕全绿

## v1.5 新增
- 3D 模式（Three.js）：第三人称相机、地形/水面/树林、角色-敌人-Boss 3D 化、特效环、WebGL 失败自动回退
- 3D 交互：DOM 交互提示、受击红闪、宝箱/方碑/Boss 变化即时刷新场景

## v1.4 新增
- 第三人称视角：相机方位角（拖动旋转）、移动自动回正、角色背面/正面切换
- 相机空间渲染：world/combat 改为以屏幕中心为原点绘制，支持任意角度旋转
- 每日委托（3 条/天，按日期刷新）、成就系统（10 个）、宝箱光柱、音量与存档导入导出
- 角色详情面板（大立绘/技能/命座/升级突破）

## v1.2 新增
- 角色创建：性别（女/男，影响立绘与渲染）、自定义名字（NPC 用 {name} 称呼）
- 数值平衡（据 docs/balance.md）：敌人随队伍等级缩放、Boss 26000HP/350ATK、升级摩拉 40×lv、祈愿 120 原石/抽、两池保底拆分、远程倍率 0.88、后台支援 0.55×/独立计时
- 验收测试 `test/playthrough.mjs`：模拟真人从创建角色到通关两章共 67 项断言

## 下一步（按顺序）
1. [进行中] 接入子代理产出：`assets/`（立绘/图标）→ 队伍栏与祈愿卡；`js/story2.js`（第二章）→ 章节系统；`docs/balance.md` → 数值调参；`docs/qa.md` → 修 P0/P1。
2. 章节系统：`state.chapter`（1/2），第二章地图换种子+配色+POI，锚点面板可跨章传送，任务链随章节切换。
3. 立绘接入：队伍栏头像、角色卡、祈愿结果卡；`<img src="assets/portraits/x.svg">` 失败时回退文字头像。
4. 手感补完：闪避残影、切人入场斩、击杀慢动作、区域首次进入镜头推近。
5. 移动端实测清单：390×844 竖屏提示、860×420 横屏 HUD 不遮挡、1440×900 桌面。
6. 每次 push 后 curl 验证 `index.html` 与全部 js 返回 200。

## 已知坑
- `world.draw` 依赖 cam 与视口尺寸；改 HUD 不要动 canvas 层级。
- `combat.useBurst` 的 multi 用 setInterval，快速切人会重复触发，注意去重。
- 竖屏只在触屏设备显示旋转提示（`isTouch && isPortrait`）。
- 存档 key：`primal-echo.save.v3`，改结构要加迁移。

## 子代理任务板
task-1 美术 assets/ · task-2 数值 tools+docs/balance.md · task-3 剧情 js/story2.js · task-4 QA docs/qa.md
