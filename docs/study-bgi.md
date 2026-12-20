# better-genshin-impact 研究笔记：自动战斗 / 索敌 / 路径 → 网页游戏移植

- 研究基准：`github.com/babalae/better-genshin-impact`，commit `a8e84dd`（2026-12-20），`git clone --depth 1`，62 MB
- 阅读范围：`BetterGenshinImpact/GameTask/{AutoFight,AutoPathing,AutoTrackPath,Common}` + `Docs/design/*`
- 结论先行：BGI 里**值钱的不是算法，而是"在只有截图的情况下如何把决策做稳"**——比例控制 + 死区、多帧确认、脱锁等待、失败阈值 + 脱困动作、参数分档而不是连续调参。这些都是我们（有真值数据）可以直接抄、而且抄完比它更强的东西。

---

## 0. 移植前提：哪些约束可以丢，哪些设计仍值得抄

| BGI 的处境 | 它的做法 | 我们的处境（真值可读） | 处理 |
|---|---|---|---|
| 拿不到敌人坐标，只有血条像素 | 用血条连通域高度当"距离代理" | `enemies[].x/y/r/hp` 直接读 | 丢掉距离代理，保留"分档"思想 |
| 拿不到技能是否就绪 | ONNX 分类器 + OCR 读 CD 数字 + 兜底 CD | `combat.cd[charId+'_skill']`、`combat.energy[charId]` 直接读 | 丢掉 OCR，**保留"记账 + 兜底"结构** |
| 切人是按键，可能失败/卡死 | 250 ms 轮询 + 2 帧确认 + 脱困动作 | `setActive(i)` 同步调用 | 保留**节流、重试、后摇**三段式 |
| 视角是鼠标增量，会抖 | 比例控制 + 增益分级 + 死区 | `player.face` 直接赋值 | **这条必须抄**，否则转向会抖 |
| 目标识别有噪声（假 Boss/假血条） | 帧间连续计数 + 缺帧衰减 | 无噪声 | 丢掉，但"滞回"用来抗目标跳变 |

---

## 1. 自动战斗：判定顺序与阈值

### 1.1 外层结构：两种策略，同一个骨架

- **txt 脚本**（`AutoFight/Script/*`）：一行一个命令 `角色名 方法(参数)`，主循环按行跑，跑到末尾回到第一行，直到战斗结束（`AutoFight/AutoFightTask.cs:364-545`）。
- **JSON 策略**（`AutoFight/Script/JsonCombatStrategy.cs` + `AutoFightJsonTask.cs`）：动作带 `condition.expression` 和 `priority`，**每轮从优先级最高的开始，取第一个条件成立的动作执行，执行完立刻中断本轮**（`:336-441`）。这一条是整个项目最值钱的架构决定：**优先级表 + 一行表达式语言**，比 if-else 树好维护一个数量级。

`CombatCommand.Execute`（`AutoFight/Script/CombatCommand.cs:120-160`）决定"要不要先切人"：
- 上一条命令和本条是同角色 → 不切；
- `wait/ready/mousedown/keydown/scroll` 这类宏命令 → 不切（它们不改角色）；
- 其余 → 先 `avatar.Switch()` 再执行。

### 1.2 技能 CD 门（"什么时候先别动手"）

- 可跳过角色集合里的角色，若 `GetSkillCdSeconds() > 0` → **跳过本命令**（`AutoFightTask.cs:414-460`）。
- 全队都在 CD → 睡 `min(所有 CD)` 秒再继续，避免空转刷屏（`AutoFightTask.cs:377-382`）。
- 战斗硬超时 `Timeout = 120 s`（`AutoFight/AutoFightConfig.cs:203`）；旋转索敌累计 ≥ 6 次直接判战斗结束（`AutoFightTask.cs:465`）。

### 1.3 条件语言（JSON 策略的谓词集，`ConditionEvaluator.cs:24-28, 442-457`）

| 谓词 | 语义 | 阈值来源 |
|---|---|---|
| `last-exec(秒, >/<, 动作)` | 某动作距上次执行的时间 | 执行历史（序号 + 名称 + 相对开战时间） |
| `q-ready` / `e-ready` | 爆发/战技是否就绪 | Q：ONNX 分类器，**置信度 ≤ 0.7 判 Unknown**（`Model/Avatar.cs:793-830`）；E：CD 记账 |
| `e-cd` / `e-cd(角色)` | 战技剩余秒 | `Script/ESkillCdTracker.cs:122-170`，读不到按角色预置 CD 兜底 |
| `low-hp` | 当前角色低血 | **血条固定点 (808,1010) 像素等于纯红**（`Common/BgiVision/BvStatus.cs:314-323`） |
| `battle-time(毫秒)` | 开战时长 | 单调时钟 |
| `onfield` / `in-party` | 是否在场/在队 | 两帧确认的编号识别 |
| `since(动作) / count(动作) / min() / max()` | 组合条件 | 执行历史窗口 |
| `last-check` | 距上次战斗结束检查 | 全局时间戳 |

**注意 `low-hp` 的实现**：它不做血条比例测量，只采一个像素点判"是否已经到红色底段"。这是典型的"用最便宜的代理量替代精确量"——真值环境里我们直接 `hp/maxHp`，但**这种"一个采样点定阈值"的降级思路，在性能吃紧的移动端 canvas 里仍然有用**。

### 1.4 爆发（Q）

`Avatar.UseBurst`（`Model/Avatar.cs:744-780`）：
1. 先判 `IsBurstReadyByClassify`，非 Ready 直接返回（**绝不"试试看"**）；
2. 按 Q 后 200 ms 截图，用"侧边角色编号块是否消失 / Q 图标是否转 CD"作为**成功判据**——按键返回值不算数；
3. 判定成功后**再等 1500 ms** 让爆发动画走完，避免后续指令打进动画里；
4. 最多 10 次循环，仍未进入 CD 就放弃。

### 1.5 盾奶位优先：项目里唯一"强制性切人"

`AutoFightSkill.EnsureGuardianSkill`（`AutoFight/AutoFightSeek.cs:474-600`）在每个"换了角色"的命令之前插入：
- 盾奶位 E 就绪 → `TrySwitch(10)` → 放 E → **200 ms 内检测到 CD 才算成功**（`AvatarSkillAsync`）；
- 失败最多重试 5 次，每 3 次穿插普攻 + 下落攻击，防止角色卡在飞天/爬墙状态；
- E 在 CD 且开了 `burstEnabled` → 只在"该角色在后台 + Q 图标就绪"时切人放 Q（后台 Q 用霍夫圆检测，`:530-580`）；
- 开 `guardianCombatSkip` 时，主循环直接跳过该角色的输出命令（`:414`）。

### 1.6 决策流程图（文字版，BGI 原始顺序）

```
战斗开始
│
├─ [每轮] 所有角色都可跳过 && 全队 CD>0 → 睡 min(cd)，回到本轮开头
│
├─ [逐条命令 i = 0..N]
│   ├─ 0. 超时(120s) 或 旋转索敌≥6 次 → 结束战斗
│   ├─ 1. 首条命令 && 首次检查 && 开了旋转寻敌 → SeekAndFight（找敌人/判结束）
│   ├─ 2. 角色就位？(为空 / 是盾奶位且设了跳过) → continue
│   ├─ 3. CD 门：本角色可跳过 && cd>0 → continue（打日志一次）
│   ├─ 4. 命令是 Q 且开了「Q 前检查」→ 先判战斗是否结束
│   ├─ 5. 命令是 check → 判战斗是否结束
│   ├─ 6. 执行命令（内部：需要则先切人 → 放技能/普攻/等待）
│   ├─ 7. 战斗人次 ++（同一角色的连续命令只算 1 次）
│   ├─ 8. 末条命令 或 开了快速检查且换人且(超时 或 命中指定角色) → 判战斗是否结束
│   └─ 9. 结束 → break
│
└─ 战斗结束 → 拾取（万叶长 E / 光柱扫描 15 s，按人次阈值 `battleThresholdForLoot` 控制）
```

### 1.7 决策流程图（文字版，JSON 策略顺序——我们要抄的那个）

```
每轮（无固定节拍，动作自然限速；无人命中时空转 200 ms）
├─ 0. 截图一次 → 条件求值全部复用（避免每条件一截图）
├─ 1. 按 priority 升序遍历条目（主条件条目 + morePriorities 展开，稳定排序）
│   ├─ 条件不成立 → 下一条
│   ├─ 条件成立：
│   │   ├─ a. 需要则切人（切人前/后各有一个可选的"战斗结束检查"时机）
│   │   ├─ b. 执行动作（keydown/attack/wait/...）
│   │   ├─ c. EnsureCast：动作后验"E 是否进 CD"，没进 → 普攻+下落 打断，再重放该动作，最多 5 次
│   │   └─ d. 记录 lastExec[动作] = now → **中断本轮，回到 0**
└─ 全程无动作成立 → 200 ms 后重来（`AutoFightJsonTask.cs:440-443`）
```

---

## 2. 索敌与朝向

### 2.1 两种索敌，用途不同

**A. 静态索敌（找敌人 / 判战斗结束）** —— `AutoFightSeek.SeekAndFightAsync`（`AutoFightSeek.cs:263-447`）
- 掩膜：`Scalar(255,90,90)` 取红色血条（`:265`），只裁 `1500×900` 区域；
- **用血条连通域高度当距离**：`h ∈ (2,7)` 太远 → 按住 W 前进；`h ∈ (6,25)` 合适 → 就地打；`h < 3` 或 `h > 25` → 当作没看见（`:318-342`）；
- 找不到血条 → 打开编队界面，用两个像素判"是否已脱战"（`:355-370`）；
- 旋转：每次 `MoveMouseBy(w/6, 0)`，前 3 次带纵向偏移（`w/6, h/7`、`w/6, 0`、`w/6, -h/5`）以覆盖上下视野（`:377-390`）；
- 次数上限 `25 + adjustedX/5`（`:274`），旋转因子 1..13 映射到 `100 … -60` 像素/帧（`:248-252`）——**用档位枚举代替连续速度参数**，用户只需要拖滑块。

**B. 持续索敌（战斗中贴脸）** —— `AvatarRecognition.ContinuousTargetingLoopAsync`（`Model/AvatarRecognition.cs:422-560`）
```
每 50 ms（targetingDetectionInterval）：
├─ 不在主界面 → 跳过（避免菜单里乱转）
├─ 血条列表 = 红色连通域，过滤 x>200（左侧 UI 区）
├─ 若有"传奇血条"（Boss）→ 本帧不追（避免被固定血条锁死）
├─ 取离预瞄点 (w/2, 0.444h) 曼哈顿最近的血条
│    → 鼠标增量 = 偏差 × (0.35, 0.25)  ← 比例控制，不一步到位
├─ 血条全无 → 退化：追"伤害数字/元素反应文字"（颜色模式或 OCR）
└─ 连伤害数字都没有 → 距上次见到目标 > lockLostWaitTime(0.5 s) 才向右甩 250 px 扫描
```
- 与战斗循环互斥：`_skipSeekCount` 引用计数，占位时索敌整帧跳过（`AvatarRecognition.cs:74-110`）；
- 结束时点中键回正视角 + `ReleaseAll`（`:560+`）。

### 2.2 目标优先级：项目里没有"评分函数"

它用的是三条隐式规则，值得注意：

| 维度 | 实现 | 位置 |
|---|---|---|
| 空间 | 离**预瞄点**（不是屏幕中心，是偏下的 0.444h，即角色身前地面）曼哈顿距离最近 | `AvatarRecognition.cs:452-470` |
| 类别 | Boss（传奇血条）判定成立 → 整帧不追，交给脚本按动作处理 | `:470-472` |
| 时序 | 血条丢失后用"伤害数字/反应文字"作为"目标曾在此"的证据，避免转头丢失 | `:490-528` |

Boss 判定本身是**帧间稳定度**：以 `(x/5, y/2)` 分箱，`y < 100` 连续 2 帧、`y 100..200` 连续 4 帧、`y ≥ 200` 连续 10 帧才判传奇；缺一帧只递减不清零（`AvatarRecognition.cs:125-182`）。这是"越靠近屏幕上方（越大只的怪）越容易确认"的隐含常识编码。

### 2.3 防抖三件套（最该抄的部分）

1. **比例控制 + 增益分级 + 死区**：`CameraRotateTask.RotateToApproach`（`AutoPathing/CameraRotateTask.cs:34-68`）
   `|Δ| > 90° → 增益 4；> 30° → 3；> 5° → 2；否则 1`，且 `|Δ| < maxDiff`（调用方给 2~10°）就直接停手。→ 转向既不振荡也不磨蹭。
2. **多帧确认**：出战角色识别，颜色法 1 帧即可，箭头法**必须连续 2 帧同结果**才生效（`Model/PartyAvatarSideIndexHelper.cs:343-368`）。
3. **脱锁等待**：目标丢失后 `0.5 s` 内不改变朝向（`AutoFightConfig.cs:215`、`AvatarRecognition.cs:530-540`）；软锁 `lockT` 到期或目标死亡才释放。

### 2.4 屏幕 → 世界方向

`Navigation.GetTargetOrientation`（`AutoPathing/Navigation.cs:57-78`）用 `atan2(Δx, Δy)` 算出 0..359 的目标朝向，再与画面朝向（`CameraOrientation.Compute`）做差，差值送进上面的比例控制器。**换算本身是平凡的，价值在于"差值 → 分级增益 → 死区"这条链路**；我们直接有 `player.face`，缺的正是这条链路。

---

## 3. 队伍切换

### 3.1 什么时候切（触发条件）

| 触发源 | 条件 | 位置 |
|---|---|---|
| 脚本显式 | 命令前缀了角色名，且与上一条不同 | `CombatCommand.cs:120-160` |
| 策略表达式 | `onfield()` / `e-ready(角色)` / `q-ready(角色)` / `last-exec(...)` 组合 | `AutoFightJsonTask.cs:336-420` |
| 战术保命 | 盾奶位 E 就绪（每换人前一次） | `AutoFightSeek.cs:474` |
| 路径场景 | 主行走位 / 盾奶位上盾（E 未就绪则跳过） | `AutoPathing/PathExecutor.cs:1234-1260` |
| 失败补救 | `EnsureCast` 5 次仍没进 CD → 视为没放出去 | `AutoFightJsonTask.cs:395-430` |

**没有任何"能量满就切人放 Q"的通用规则**——Q 的时机是策略文件里的一行表达式（`q-ready() && t > 5 && count(入场) < 2` 之类），不是代码里的硬逻辑。这点很关键：**把战术放在数据层，代码只提供谓词。**

### 3.2 怎么切（实现：按键序列 + 画面判定）

`Avatar.Switch`（`Model/Avatar.cs:327-368`）：
```
for i in 0..29:
   截图；若 画面高亮编号 == 目标编号 → 成功返回
   SimulateSwitchAction(目标)：先按 Drop（取消当前动作），再按 1..5
   若 i == 10 且 战斗进行中 → PerformUnstuckAction（跳 → 随机方向按 1s → 再切 → 普攻 → 释放全部键，:448-464）
   睡 250 ms
```

- `TrySwitch(times=`4`)` 是常用版本，第 9 次（≈2.25 s）触发脱困（`:370-418`）；路径场景用 5 次，盾奶位用 8~10 次。
- **判据永远是画面**（角色编号块是否高亮），不是"按键发出去了"。
- 切人后要等后摇：`Ready()` 等编号块重新出现，最多 20×150 ms（`:994-1022`）；`UseBurst` 成功后再硬等 1500 ms（`:744-780`）。
- 原神切人自身有约 1 s 内部 CD，代码用"250 ms 轮询 + 2.5 s 才脱困"近似绕过，不做显式 CD 表。

### 3.3 队伍构成上的隐含规则

`User/AutoFight/群友分享/万能战斗策略（萌新推荐）.txt` 开头写死了配队要求：**盾（刚需）+ 主 C + 副 C + 万叶/琴（拾取）**，并且盾奶位编号要单独配置。策略文件本身按"每个角色一行脚本"组织，盾/奶/减抗/挂元素的角色脚本里都有 `e` 开头、`q` 收尾，主 C 脚本里是长串 `attack/charge/moveby`。

---

## 4. 路径与卡住

### 4.1 数据模型（可以直接照搬）

`AutoPathing/Model/Waypoint.cs`：

| 字段 | 含义 | 取值 |
|---|---|---|
| `Type` | 点类型 | `path` / `target` / `teleport` / `orientation` |
| `MoveMode` | 移动方式 | `walk` / `run` / `dash` / `climb` / `fly` / `jump` / `swim` |
| `Action` | 到达后做什么 | `fight` / `combat_script` / 各元素采集 / `mining` / `pick_around` / `use_gadget` / `set_time` … |
| `ActionParams` | 动作参数 | `combat_script` 直接内嵌一段战斗脚本 |
| `PointExtParams.Misidentification` | 识别异常怎么办 | `previousDetectedPoint` / `mapRecognition` / `ScheduledArrival` |

`Type` 决定"靠近到多近"：`target` 要精确到 2 单位，`path` 粗到 4 单位即可，`orientation` 只转向不过去（`PathExecutor.cs:239-292`）。

### 4.2 分层重试

- 按 `teleport` 点把整条路径**切成若干段**，每段独立重试 `RetryTimes = 2`（`PathExecutor.cs:108, 198-208, 592`）。
- `RetryNoCountException` 不消耗重试次数（暂停导致的偏移等）。
- 段内任一点抛 `HandledException` → 整段放弃，且**整条路线不记成功**（`:341-350`）。

### 4.3 单点执行：粗接近 → 精确接近

| 阶段 | 判据 | 参数 |
|---|---|---|
| 粗接近 `MoveTo` | 按住 W 直走，每帧算距离；`distance < 4` 到达 | 单点超时 **240 s**（`:843`） |
| 距离异常 | `distance > 500` 视为"坐标识别失败/被传送"；每 10 次把坐标重置到"上次可信位置"；50 次后放弃此点（`:872-905`） | 500 / 10 / 50 |
| 精确接近 `MoveCloseTo` | 小碎步 `W 60 ms + 停 20 ms`，`distance < 2` 到达；到达后停 1 s | 最多 **25 步**（`:1143-1160`） |

### 4.4 卡住检测（核心，可直接照抄逻辑）

`PathExecutor.cs:915-940`：
```
每 1000 ms + 额外延时 采样一次坐标 → 压入队列（保留最近 9 个）
若 最新样本 与 第 8 个样本 的 |Δx| + |Δy| < 3：
    _inTrap += 1
    if _inTrap > 2 → 抛 RetryException（整段重试或放弃）
    否则 → TrapEscaper.RotateAndMove() 脱困，然后重新按 W 继续
```

`TrapEscaper`（`AutoPathing/TrapEscaper.cs`）的两级脱困：
- **大脱困** `RotateAndMove`（`:139-200`）：抬键 → 下落 → 普攻（打断飞行/攀爬）→ 按 `_lastActionIndex % 3` 轮流 后退 1000 ms / 左移 700 ms / 右移 700 ms，**每次幅度 +1000 ms（越卡越大）**，若距上次动作 >10 s 则复位序号；
- **小脱困**（边走边撞）：进入攀爬状态即视为"前方有高障碍"，退 700 ms 并把随机角 ±30~45° 加到目标朝向上（`:105-135`），**1.5 s 后随机角自动归零**（`:96`），最多 5 s 无进展、总 25 s 上限。

### 4.5 另一个细节：边走边转不动

偏角连续 `> 5°` 持续 `> 2 s` 且至少 3 帧 → 松开 W、站定转向（容差 2°）、再按 W 继续走（`PathExecutor.cs:952-975`）。**先纠正再移动，别指望边走边修**。

---

## 5. 参数表（BGI 默认值 → 我们的建议值）

| # | 参数 | BGI 默认 | 出处 | 建议（Primal Echo） |
|---|---|---|---|---|
| 1 | 战斗硬超时 | 120 s | `AutoFightConfig.cs:203` | 90 s（Boss 150 s） |
| 2 | 索敌识别间隔 | 50 ms | `AutoFightConfig.cs:221` | 100 ms（10 Hz 决策节拍） |
| 3 | 脱锁等待 | 0.5 s | `AutoFightConfig.cs:215` | 0.35 s |
| 4 | 切人轮询间隔 | 250 ms | `Avatar.cs:327-368` | 一次性 `setActive`，改为**切人 CD 0.9 s** |
| 5 | 切人重试 | 4 次（常规）/10 次（盾奶） | `Avatar.cs:370`、`AutoFightSeek.cs:474` | 2 次，全败则本轮跳过 |
| 6 | 脱困触发 | 第 9~10 次重试（≈2.25~2.5 s） | `Avatar.cs:390-425` | 切人 0.6 s 后仍在原角色 → 强制打断 |
| 7 | 爆发后摇 | 1500 ms | `Avatar.cs:744-780` | 爆发动画时长 + 0.15 s |
| 8 | E 检测窗口 / 轮询 | 200 ms / 35 ms | `Avatar.cs:591-650` | 不需要（真值） |
| 9 | CD 读不到兜底 | 用角色预置 `skillCD` | `ESkillCdTracker.cs:133-170` | 同构：`data.js` 里 `skill.cd` 兜底 |
| 10 | 全队空转等待 | 睡 `min(cd)` | `AutoFightTask.cs:377-382` | 睡 0.2 s，且此时跑"走位/闪避" |
| 11 | 无人命中空转 | 200 ms | `AutoFightJsonTask.cs:440-443` | 同 |
| 12 | 血条"距离"分档 | h 2~7 远 / 6~25 中 / 其余无效（源码在 6~7 处重叠，先判"远"那支） | `AutoFightSeek.cs:318-342` | 换成 `dist - target.r` 分档：>340 远 / 96~340 中 / <96 近 |
| 13 | 旋转档位 | 因子 1..13 → 100..-60 px/帧 | `AutoFightSeek.cs:248-252` | 转角增益 1/2/3/4（>5°/30°/90°） |
| 14 | 转向死区 | 2~10°（调用方给） | `CameraRotateTask.cs:71` | 6° |
| 15 | 到达容差（粗/精） | 4 / 2 单位 | `PathExecutor.cs:866, 1143` | 14 px / 8 px（玩家 r=13） |
| 16 | 单点超时 | 240 s | `PathExecutor.cs:843` | 3.5 s（距离/速度 × 2） |
| 17 | 段级重试 | 2 次 | `PathExecutor.cs:108` | 2 次 |
| 18 | 卡住采样 | 1000 ms × 9 样本，阈值 3 单位 | `PathExecutor.cs:915-940` | 400 ms × 8 样本，阈值 6 px |
| 19 | 卡死次数上限 | 3 次 → 放弃该段 | `PathExecutor.cs:931` | 3 次 → 跳过该 waypoint |
| 20 | 偏角修正 | >5° 持续 >2 s 且 ≥3 帧 → 松键站定 | `PathExecutor.cs:952-975` | >6° 持续 >0.5 s → 停手转向 |
| 21 | 脱困随机角 | ±30~45°，1.5 s 归零 | `TrapEscaper.cs:37-96` | 横向偏移 ±60 px，0.35 s |
| 22 | 精确接近步数 | ≤25 步（60 ms + 20 ms） | `PathExecutor.cs:1143` | 不需要（有寻路网格） |
| 23 | 低血阈值 | 血条底段像素纯红 | `BvStatus.cs:314` | `hp/maxHp < 0.35` |
| 24 | 拾取触发人次 | `battleThresholdForLoot ≥ 2` | `AutoFightConfig.cs` | 不需要 |

---

## 6. 对网页游戏的 10 条可落地建议

> 挂钩点全部是现有文件：`js/combat.js`（`pickTarget` / `lockTarget` / `cd` / `energy`）、`js/main.js`（`doAttack` `doSkill` `doBurst` `doDodge` / `onSwitch`）、`js/data.js`（角色与技能表）、`js/state.js`（队伍）。

**1. 目标评分改成显式函数 + 滞回，别再让第一名随时换人**
`score = 0.50 × (1 − d/R) + 0.25 × (1 − hp/maxHp) + 0.15 × 威胁 + 0.10 × 朝向`，威胁 = 正在蓄力/贴近的敌给 1.0，Boss +0.15 直接加在总分上（不乘权重）。**切换条件：新目标比当前目标高 0.08 以上，且当前目标已失去锁定 0.3 s**。挂在 `combat.js:287` 的 `pickTarget` 里，额外接一个 `currentTarget` 参数。

**2. 软锁改成"锁定 + 脱锁等待"两段式**
`lockT` 从 1.6 s 降到 1.2 s；锁定丢失（死亡/超距）后 **0.35 s 内不改朝向、不放普攻**（对应 BGI `lockLostWaitTime = 0.5` 的降档）；Boss 进入二阶段时强制 `lockTarget = null` 并清 `lockT`。位置：`combat.js:515`（`lockT` 递减处）。

**3. 朝向用比例控制 + 死区，禁止每帧 `face = atan2(...)` 直赋**
每帧 `Δ = wrap(targetAng − face)`；`|Δ| < 6°` 不动；否则 `face += clamp(Δ, ±turnSpeed × dt)`，`turnSpeed = 540 °/s`（远距离 720，`|Δ| > 90°` 时）。现在 `normalAttack` 里直接赋 `player.face = angA`（`combat.js:318`），连续普攻会互相打架。

**4. 技能就绪统一走"记账 + 兜底"，不要靠动画回调判断**
`combat.cd[key] = 施放时刻 + def.skill.cd × (1 − cdMul)`，查询一律 `cdRemain(id,'skill') > 0 → 未就绪`；**表里没有记录时按 `data.js` 的 `skill.cd` 兜底**（BGI `ESkillCdTracker.ApplyFallback` 同构）。同一角色同一技能 0.2 s 内重复触发做防抖丢弃（BGI 200 ms debounce，`ESkillCdTracker.cs:82`）。

**5. 切人加节流与后摇，别允许"切人瞬间接技能"**
全局切换 CD **0.9 s**（原神约 1 s 的内部 CD）；切人成功后 **0.35 s 内忽略技能/爆发输入**；切人失败（目标 id 非法/角色阵亡）不重试，但自动打野时最多重试 2 次、每次间隔 0.25 s。挂 `main.js:163` 的 `onSwitch`。

**6. 自动战斗的"该切谁"用优先级表 + 谓词，不要写 if 树**
谓词只需四个：`onfield(id)`、`e-ready(id)`、`q-ready(id)`、`low-hp(pct)`；优先级固定为 `保命(治疗) > 盾/增益 > 挂元素(反应缺口) > 主 C 输出`，每轮**只执行第一条成立的，然后重新评估**（BGI JSON 策略的核心语义）。最小 schema：

```
{ "actions": [
  { "id":"heal",   "when":"low-hp(0.35) && e-ready(mu)",      "priority":10, "char":"mu",  "do":"skill" },
  { "id":"shield", "when":"e-ready(yan) && !buff(shield)",    "priority":20, "char":"yan", "do":"skill" },
  { "id":"burst",  "when":"q-ready(lin) && enemyCount>=2",    "priority":30, "char":"lin", "do":"burst" },
  { "id":"combo",  "when":"true",                             "priority":90, "char":"lin", "do":"attack" }
]}
```

（`mu` = 沐雨的「润物」是唯一 E 治疗，`yan` = 砚的「岩壁」是唯一 E 护盾，`lin` = 凛做主 C；`buff(shield)` / `enemyCount` 需要新加两个内置量，其余四个谓词全部可由 `combat.cd` / `combat.energy` / `hp` 直接算出。）

**7. 爆发要有 gate，不要能量一满就空放**
条件：能量满 && 目标在 `burst.radius × 0.8` 内 && 敌人数 ≥ 2 或目标为 Boss && 当前无爆发动画在播；满足后 **0.5 s 窗口内不重复判定**（避免同一帧多角色抢爆发）。BGI 的 `checkBeforeBurst` 是反向用法（放 Q 前先确认战斗没结束），我们是"放 Q 前确认有收益"。

**8. 自动寻路必须先有卡住检测，否则一定卡死在树边**
每 **0.4 s** 采样 `(player.x, player.y)`，保留最近 8 个样本；最新与最旧差 `< 6 px` 判"疑似卡住"。第 1 次：垂直方向横移 **60 px / 0.35 s**；第 2 次：反方向 **120 px / 0.5 s**；第 3 次：放弃该 waypoint、跳到下一个（对应 BGI 的 3 次上限 `PathExecutor.cs:931` + `TrapEscaper` 的 ±30~45° 递增偏移）。检测要**排除"正在打怪/对话/施法"状态**，否则会把原地输出误判成卡住。

**9. 路径点执行器：到达 → 停顿 → 再执行 action**
`waypoint = { x, y, tolerance, action, timeout }`；粗接近容差 **14 px**（= 玩家半径 13），精确接近 **8 px**；单点超时 `3.5 s`（正常距离/速度 × 2），整段重试 **2 次**；到达后停 **0.15 s** 再执行 action（BGI 到达后停 1 s，我们对动作游戏缩短）。`type` 决定容差：`target` 精确、`path` 粗、`orientation` 只转不过去。

**10. 决策节拍 10 Hz + 一帧一动作 + 观测面板**
自动战斗主循环固定 **100 ms 一拍**（BGI 是"动作自然限速"，我们帧率不稳定，必须显式节拍）；每拍**只做一件事**：移动 / 普攻 / 战技 / 爆发 / 切人 / 闪避，六选一，防同一帧挤四条指令；同时把最近 20 拍记录成 `{t, target, targetScore, action, reason}`，在设置里做一个"自动战斗调试"开关显示当前目标和评分条（对应 BGI 的 `drawRecognitionResults` 叠加层）。**没有这个面板，参数永远调不准。**

---

## 7. 最该先实现的 3 条

1. **#1 目标评分 + 滞回**（顺带 #2 脱锁等待）：现在 `pickTarget` 每次调用都可能换目标，`normalAttack` 一次连招里会跨两个敌人转向，这是手感最刺眼的问题，改动只在 `combat.js` 一个函数内。
2. **#4 CD 记账 + 兜底**：所有自动战斗的上层条件（`e-ready` / `q-ready`）都建立在"就绪判定可靠"上，这一条不做，后面 5 条全是空中楼阁。
3. **#6 切人优先级表**（连同 #5 节流）：它把"打谁、何时切人、何时放技能"三件事收成一张数据表，之后调平衡不需要改代码，也方便日后做成每角色一份 JSON。

---

## 8. 引用索引（文件:行号）

| 主题 | 位置 |
|---|---|
| txt 策略主循环 | `AutoFight/AutoFightTask.cs:364-545` |
| CD 门 / 全队等待 / 超时 | `AutoFightTask.cs:414-460`、`:377-382`、`:465` |
| JSON 策略优先级展开 | `AutoFight/AutoFightJsonTask.cs:194-222`、`:336-441` |
| 条件谓词表 | `AutoFight/Script/ConditionEvaluator.cs:24-28`、`:442-457` |
| Q 就绪分类器（置信度 0.7） | `AutoFight/Model/Avatar.cs:793-830` |
| 低血判定（像素采样） | `Common/BgiVision/BvStatus.cs:314-323` |
| 爆发释放与成功判据 | `AutoFight/Model/Avatar.cs:744-780` |
| 战技释放与 CD 检测窗口 | `AutoFight/Model/Avatar.cs:591-650` |
| 盾奶位优先 | `AutoFight/AutoFightSeek.cs:474-600` |
| 静态索敌 / 血条高度分档 / 旋转 | `AutoFightSeek.cs:263-447`、`:318-342`、`:377-390` |
| 持续索敌 / 预瞄点 / 增益 0.35·0.25 | `AutoFight/Model/AvatarRecognition.cs:422-560`、`:452-483` |
| 传奇血条帧间判定 | `AvatarRecognition.cs:125-182` |
| 切人循环 / 重试 / 脱困 | `AutoFight/Model/Avatar.cs:327-368`、`:370-418`、`:448-464` |
| 切人后摇等待 | `Avatar.cs:994-1022` |
| CD 记账与兜底 | `AutoFight/Script/ESkillCdTracker.cs:82`、`:122-170` |
| 转向比例控制 + 死区 | `AutoPathing/CameraRotateTask.cs:34-68`、`:71` |
| 出战角色两帧确认 | `AutoFight/Model/PartyAvatarSideIndexHelper.cs:343-368` |
| 朝向换算 | `AutoPathing/Navigation.cs:57-78` |
| 路径分段 / 重试 | `AutoPathing/PathExecutor.cs:108`、`:198-208`、`:592` |
| 粗接近 / 距离异常 / 超时 | `PathExecutor.cs:802-905`、`:843`、`:866`、`:872-905` |
| 精确接近（25 步 / 60 ms） | `PathExecutor.cs:1143-1160` |
| 卡住检测 | `PathExecutor.cs:915-940` |
| 偏角过大松键站定 | `PathExecutor.cs:952-975` |
| 脱困动作 / 随机角 | `AutoPathing/TrapEscaper.cs:105-200`、`:37-96` |
| 路径点数据模型 | `AutoPathing/Model/Waypoint.cs`、`Model/Enum/ActionEnum.cs:7-32` |
| 路径场景切人 | `PathExecutor.cs:1234-1260` |
| 低血恢复 | `PathExecutor.cs:681-712` |
| 官方配队/策略说明 | `Docs/design/auto-fight-strategy.md`、`Docs/design/combat-team.md`、`User/AutoFight/群友分享/万能战斗策略（萌新推荐）.txt` |
