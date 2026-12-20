# NKGMoba 操控与 UI 研究（可迁移到网页 Canvas ARPG）

- 研究对象：`/tmp/nkgmoba`（NKGMobaBasedOnET，ET 框架 + Unity + FairyGUI），master `5921c3e`
- 方法：全仓检索 → 逐行读关键文件 → 反序列化 BSON 配表 → 按相机/视野做几何推导
- 结论先行：这是 **PC 端 MOBA**（WASD + 鼠标右键），**没有虚拟摇杆**；技能只有 Q/E 真正接
  了逻辑，面板上却画了 7 个技能位。真正值得搬的是它的**一键分流、射程分层、攻击三段状态机、
  目标描边**，而不是它的 HUD 排布。

> 标注约定：`[事实]` 有代码/配置出处；`[推导]` 由坐标或公式算出；`[建议]` 是我们的取舍。

---

## 0. 摘要

### 0.1 值得搬的五件事

| # | 做法 | 一句话 | 出处 |
|---|---|---|---|
| 1 | 一键分流 | 同一次右键：命中敌人=攻击，命中地面=移动 | `MapClickCompoent.cs:56`、`CommonAttackComponent.cs:68` |
| 2 | 射程分层 | 射程内才结算，射程外先寻路追，追路 300ms 节流 | `CommonAttackComponentSystem.cs:106`、`Server/Model/NKGMOBA/Battle/Component/CommonAttackComponent.cs:72` |
| 3 | 攻击三段 | 前摇 → 击点 → 后摇 CD，CD 由攻速反推 | `CommonAttackComponentSystem.cs:74-94` |
| 4 | 目标描边 | 悬停/当前目标描边宽 5，敌方红、友方蓝 | `OutLineComponent.cs:113-120` |
| 5 | 分层频率 | 世界 60Hz、行为树/AI 30Hz | `SyncContext.cs:19-24` |

### 0.2 不要照抄的三件事

1. **相机零平滑**：`position = unit.Position + offset`，offset 取首帧差值（`CameraComponent.cs:44,55`）。
   构图完全由场景初始摆位决定，换分辨率/换出生点就会偏。
2. **底部单排 7 个技能位**：`SkillQ/W/E/R + 天赋 + D + F` 挤在 392×116 的设计区里
   （`FUI5V5Map.xml:4-60`），PC 用键位、手机不可能点到。
3. **显示与数据脱节**：CD 条/数字在启动时全部隐藏（`FUI5V5MapStartSystem.cs:86-105`），
   普攻 CD 初值 750ms 与实际 `(1/攻速-前摇)=1033ms` 不一致（`CommonAttackComponent.cs:68`
   vs `CommonAttackComponentSystem.cs:92`），动画击点 0.32s 与配表 0.30s 不一致。

---

## 1. 摇杆（`Joystick` / 虚拟摇杆 / SetDir / drag）

### 1.1 事实：全仓没有摇杆实现

```bash
grep -ril "joystick\|摇杆" /tmp/nkgmoba            # 0 个 .cs 命中
grep -ril "VirtualJoystick\|SetDir\|moveDir" ...    # 0 个
```

命中的只有 `Unity/ProjectSettings/InputManager.asset`（Unity 默认手柄映射里的
`joystick button N` 字段，与游戏逻辑无关）和 `RecastNavMesh/SDL2.dll`（二进制误命中）。预制体只有 23 个，无任何摇杆/触控面板。
`UserInputComponent.cs` 整套是键盘状态机：WASD + J + Space + 鼠标左右键，含 0.5s 双击判定
（`UserInputComponent.cs:186`）和 `*_long` 长按标记（`UserInputComponent.cs:312-359`）。

**结论**：死区比例、半径映射、跟手方式、八向吸附这些参数，这个工程**一个都没有**，不能引用它的
数值。下面 1.2 给它真实存在的“近似物”，1.4 才是我们要用的值。

### 1.2 它真实存在的输入链路（可以迁移的部分）

| 链路 | 规则 | 出处 |
|---|---|---|
| 右键点地面 → 移动 | 射线命中 `CustomTag=="Map"` 才发 `Frame_ClickMap` | `MapClickCompoent.cs:60-70` |
| 点 UI 不穿透 | `Stage.isTouchOnUI` 优先吃掉点击 | `MapClickCompoent.cs:60` |
| 小地图右键 → 移动 | 地图 200px ↔ 世界 100 单位，y 轴取反 | `FUI5V5MapStartSystem.cs:108-113` |
| 按下阈值 | **无**：鼠标按下当帧就触发，没有“按下/抬起”区分，也没有拖动阈值 | `MapClickCompoent.cs:58-71` |
| 移动目标死区 | 新旧目标距离 < 0.1 世界单位直接忽略 | `Server/Model/NKGMOBA/MoveComponent.cs:25-34` |
| 转身 | 0.1s 的 `Quaternion.Slerp`，连续角度、无吸附 | `TurnComponent.cs:20,37` |
| 客户端位置纠正 | 首段速度 × (客户端距离/服务器距离) 追平 | `UnitPathComponent.cs:25-35` |

`[事实]` 1 世界单位 = 100 码（代码注释“1.75 为 175 码”，`CommonAttackComponentSystem.cs:105`）。

### 1.3 把“没有的参数”换算成可比的量

| 概念 | 本工程的实际量 | 占攻击射程比 |
|---|---|---|
| 输入死区（近似） | 0.1 世界单位 = 10 码 | 5.7% |
| 屏幕→世界映射 | 小地图 1px = 0.5 单位 | — |
| 双击窗口 | 0.5s | — |
| 转身耗时 | 0.1s | — |

`[建议]` 死区取 0.15（比它的 5.7% 大一档，因为手指精度远低于鼠标）；不要用 0.05 以下，
否则松手时会残留抖动。

### 1.4 我们采用的摇杆参数（横屏，CSS px）

| 参数 | 值 | 说明 |
|---|---|---|
| 底座方式 | 浮动（触点即圆心），松手回到底部位 | 解决“底座固定、一按就满速” |
| 热区 | `x < 0.45W && y > 0.55H`，且不吃 HUD 命中 | 见 5.4 |
| 半径 R | `clamp(0.145H, 52, 84)`（H=390 → 57） | 摇杆直径 ≈ 0.29H |
| 死区 | `deadZone = 0.15` | 归一化后 |
| 输出 | `amp = ((m/R - dead)/(1-dead))^1.3` | 轻推更细腻，指数 1.3 |
| 满速 | `m >= R` 即 1.0，不放大 | 不做“超出半径加速” |
| 松手 | 100ms 线性归零 | 去掉瞬间 0 的顿挫 |
| 方向平滑 | 一阶低通 τ=50ms | 抗抖 |
| 八向吸附 | 不做 | 吸附会让走位“卡角” |

---

## 2. 技能与普攻

### 2.1 键位与实现状态 `[事实]`

| 键 | 有逻辑 | 出处 |
|---|---|---|
| Q | 是（发字符串 `"Q"`） | `PlayerHeroControllerComponent.cs:46-49` |
| E | 是（发字符串 `"E"`） | `PlayerHeroControllerComponent.cs:51-54` |
| W / R / D / F / 天赋 | 否，仅 HUD 图标 | `FUI5V5Map.xml:27-60` |
| 普攻 | 右键点敌人 | `CommonAttackComponent.cs:68-76` |

技能指令不携带方向/坐标，只是 `"Q"` 字符串进行为树黑板 `PlayerInput`
（`UserInput_SkillCmdHandler.cs:19`）。**没有长按施法、没有拖动施法、没有点按自动瞄准**。

数据层预留了四种指示器（`SkillReleaseMode.cs:11-32`）：`ARange 1` 圆环、`AArrow 2` 箭头、
`ATarget 3` 鼠标选目标、`None 4` 以自身为中心；但全仓无任何指示器实现代码，属于纯枚举占位。
技能 CD/消耗是按等级字典（`SkillDesNodeData.cs:38-48`）。

### 2.2 HUD 技能区坐标（FGUI 设计稿 1280×720）`[事实]`

| 元素 | xy | 尺寸 | 出处 |
|---|---|---|---|
| 技能条背板 | 419,599 | 392×116 | `FUI5V5Map.xml:4` |
| Q | 505,616 | 45×44 | `:13-19` |
| W | 557,616 | 45×44 | `:27-33` |
| E | 610,616 | 45×44 | `:20-26` |
| R | 663,618 | 45×44 | `:34-40` |
| 天赋 | 467,615 | 32×33 | `:41-46` |
| D | 721,615 | 32×33 | `:47-53` |
| F | 761,615 | 32×33 | `:54-60` |
| 头像 | 347,599 | 118×126 | `:88-94` |
| 血条 / 蓝条 | 466,677 / 466,692 | 329×14 / 328×14 | `:5-12` |

主技能图标间距 52–53px（图标 45 + 缝 7~8），副技能间距 40px（图标 32 + 缝 8）。
**在 720 高的设计稿里，45px 图标只占 6.25% 高**；放到 2340×1080 实机（FGUI 缩放 1.5）是
67.5 物理 px，在 379dpi 屏上约 **28dp**，远低于 48dp 的最小点击尺寸。这是 PC HUD 直接搬手机
的典型翻车点。

### 2.3 冷却与禁用反馈 `[事实]`

- 实现：`Dictionary<unitId, Dictionary<name, CDInfo>>`，每帧扫一遍，`now-last>=interval` 就
  置 `Result=true`（`CDComponent.cs:214-224`）。没有事件、没有 Tween。
- UI：`Skill{Q,W,E,R,D,F,Talent}_Bar` 进度条 + `_CDInfo` 文本，启动时统一 `visible=false`
  （`FUI5V5MapStartSystem.cs:86-105`），运行期没有更新代码 → **CD 永远不显示**。
- 血条/蓝条有 `TweenValue(value, 0.2f)` 的 200ms 补间（`FUI5V5MapController.cs:37-39`）。
- 描边：目标宽 5、敌方红/友方蓝（`OutLineComponent.cs:113-120`），无冷却/不可用态描边。

### 2.4 数值表 `[事实]`

| 项 | 值 | 出处 |
|---|---|---|
| 普攻射程 | 1.75 单位 = 175 码（硬编码） | `CommonAttackComponentSystem.cs:105-106,137` |
| 追击重寻路节流 | 300 ms | `Server/Model/NKGMOBA/Battle/Component/CommonAttackComponent.cs:71-72` |
| 普攻 CD 初值 | 750 ms | 同上 `:67-68` |
| 普攻 CD 实际 | `(1/攻速 − 前摇)×1000` = 1033 ms | `CommonAttackComponentSystem.cs:92` |
| 攻击前摇（配表） | 0.30 s | `Config/HeroBaseDatas/AllHeroDatas.bytes`（德莱厄斯） |
| 攻击后摇（配表） | 0.60 s | 同上 |
| 攻速 | 0.75 次/秒（一轮 1.33s） | 同上 |
| 移速（配表） | 435（只显示，实际移动用 5 单位/s） | 同上；`UnitPathComponent.cs:23` |
| 动画击点（客户端硬编码） | 0.32 s | `CommonAttackComponent.cs:101` |
| 技能碰撞半径 | Q 圆 3.82 / 角色 0.5 | `Config/ColliderDatas/CircleColliderData.bytes` |

---

## 3. 自动索敌与锁定

### 3.1 现状 `[事实]`

1. 目标来自鼠标射线（`MouseTargetSelectorComponent.cs:98-112`），每帧重置，**没有评分函数**。
2. 右键点敌人：缓存 `m_CachedUnit` 并发攻击（`CommonAttackComponent.cs:68-76`）；
   换目标时先 `CancelCommonAttack`（`CommonAttackComponentSystem.cs:46-49`）。
3. 攻击开始先 `Turn(target.Position)`（0.1s 转身，`CommonAttackComponent.cs:85`）。
4. 追击：目标距离 ≥1.75 就取消本次攻击、寻路追；回到 1.75 内取消寻路并继续打
   （`CommonAttackComponentSystem.cs:106-140`）。
5. 锁定表现：只有悬停描边（宽 5），**没有锁定圈、没有锁定保持、没有切换手势、没有头像锁定**。
6. 全局搜 `LockTarget/SelectTarget/AutoAttack/FindTarget/AttackRange` 均无实现命中。

### 3.2 缺口 = 我们的机会

我们已经有 `pickTarget`（`js/combat.js:287-302`）和 1.6s 的 `lockTarget`
（`js/combat.js:337`），但：评分只看距离+血量，锁定只持续 1.6s 且只用于画圈，
下一次攻击仍会重新评分。玩家感觉“不索敌”，本质是**没有保持**。

### 3.3 建议评分公式 `[建议]`

```
score = 0.50*(1 - d/R)                 // 距离
      + 0.20*(1 - hp/maxHp)            // 残血
      + 0.15*frontCone(d)              // 朝向：|夹角|<=30° 得 1，60° 线性降到 0
      + 0.15*threat(e)                 // 正在攻击玩家 / 精英 0.6 / 首领 1.0
锁定保持：2.5s 内不换目标，除非
  - 目标死亡、离开 1.6R、或玩家主动滑动切换
切换手势：右侧 1/4 屏横滑 >40px 切下一个（按屏幕 x 排序），双击空地解锁
```

---

## 4. 相机

### 4.1 参数 `[事实]`

| 项 | 值 | 出处 |
|---|---|---|
| 投影 | 透视，FOV 30（垂直），near 0.3 / far 1000 | `Init.unity:577` |
| 初始位姿 | pos (-9.74,16.34,3.55)，四元数 (0,0.913,-0.408,0) | `Init.unity:602-603` |
| 俯角 | **48.16°** `[推导]`，由四元数前向量 (0,-0.745,-0.667) 得 | 同上 |
| 跟随 | `pos = unit.Position + offset`，`LateUpdate`，**零平滑** | `CameraComponent.cs:44,55` |
| 前瞻/缩放/拖动 | 无 | 全仓无 Zoom/FOV 改动 |

### 4.2 视野推导 `[推导]`

相机高 h=16.34、俯角 p=48.16°、半垂直视角 15°：

- 地面近/远边：`h/tan(p+15°)=8.3`、`h/tan(p−15°)=25.0` → 纵深 **16.7 单位（1670 码）**
- 轴向距离 `h/sin p = 21.9`，画面高 `2·21.9·tan15° = 11.75`
- 16:9 画面宽 **20.9 单位**；19.5:9 宽 **25.5 单位**；21:9 宽 **27.4**
- 横向能装 **11.9 个普攻射程**（16:9）／14.6 个（19.5:9）

**要点**：视野按“高度”定标，宽屏会白送可视宽度（+22% 到 +31%）。竞技向必须锁定横向视野，
否则宽屏玩家先看见人。

### 4.3 与我们的对比 `[事实]`

| 项 | 本工程 | 我们（`js/main.js`） |
|---|---|---|
| 跟随 | 刚性贴附 | `lerp(cam, player, dt*7)`（`:894-895`） |
| 前瞻 | 无 | 无 |
| 拖动 | 无 | `camYaw -= dx*0.0075`、`camPitch += dy*0.003`（`:578-580`） |
| 回正 | 无 | 移动时 `ROT_SPEED=5.2` rad/s 回 0（`:31,886-891`） |

`[建议]` 我们比它先进（有平滑、有回正），缺的是**前瞻**与**回正延迟**：移动中立刻回正会让
玩家没法边走边看侧后方。

---

## 5. UI 布局

### 5.1 基准与适配 `[事实]`

- 设计分辨率 **1280×720**，`ScaleWithScreenSize` + `MatchWidthOrHeight`
  （`FGUIProject/NKGMoba/settings/Adaptation.json`；代码 `FUIComponent.cs:11`）。
- FGUI 该模式的实现是 `scale = min(screenW/designW, screenH/designH)`
  （`UIContentScaler.cs:156-161`），**不是**几何平均。
  - 1920×1080：`min(1.5,1.5)=1.5` → 设计区精确 1280×720
  - 2340×1080：`min(1.828,1.5)=1.5` → 可用设计区 **1560×720**（高度锁死，宽度多 280）
  - 结果：高度百分比在宽屏上不变，宽度百分比会被“稀释”；锚在 `center` 的元素会向中间靠
- 主要锚点：底部技能组 `center-center,bottom-bottom`（`FUI5V5Map.xml:110-112`）、
  小地图 `bottom-bottom,right-right`（`:136-138`）、Buff `bottom-top,left-left`
  （`:114`）、GM 面板 `left-left,middle-middle`（`:154-156`）。
- 无安全区处理：血条固定上抬 180px、飘字固定上抬 100px（`HeroHeadBarComponent.cs:76`、
  `FallingFontComponent.cs:126`），这两处在不同分辨率下会错位。

### 5.2 横屏百分比布局表（设计稿 1280×720 → 百分比）

| 元素 | x% | y% | w% | h% | 锚点 |
|---|---|---|---|---|---|
| 技能条背板 | 32.7 | 83.2 | 30.6 | 16.1 | 中下 |
| 血条 | 36.4 | 94.0 | 25.7 | 1.9 | 中下 |
| 蓝条 | 36.4 | 96.1 | 25.6 | 1.9 | 中下 |
| Q | 39.5 | 85.6 | 3.5 | 6.1 | 中下 |
| W | 43.5 | 85.6 | 3.5 | 6.1 | 中下 |
| E | 47.7 | 85.6 | 3.5 | 6.1 | 中下 |
| R | 51.8 | 85.8 | 3.5 | 6.1 | 中下 |
| 天赋 | 36.5 | 85.4 | 2.5 | 4.6 | 中下 |
| D | 56.3 | 85.4 | 2.5 | 4.6 | 中下 |
| F | 59.5 | 85.4 | 2.5 | 4.6 | 中下 |
| 头像 | 27.1 | 83.2 | 9.2 | 17.5 | 中下 |
| 属性面板 | 16.3 | 83.2 | 15.1 | 16.7 | 中下 |
| 商店/回城 | 63.1 | 83.2 | 12.1 | 16.3 | 中下 |
| Buff 列 | 32.8 | 63.5 | 16.3 | 19.4 | 技能条上方左 |
| Debuff 列 | 49.0 | 63.5 | 14.3 | 19.4 | 技能条上方右 |
| 小地图 | 84.5 | 72.2 | 15.6 | 27.8 | 右下 |

换算到 2340×1080：`px = %×2340` / `%×1080`（例：小地图 1976,780 起，366×300）。

**结构性观察** `[推导]`：底部这套东西整体横跨 x 16.3%–75.2%，中心在 45.8%W（不是 50%），
左下 0–16%W、右下 75–84%W 是空的。也就是说 **PC 版把左下角整个留给了“没有摇杆”**，我们补上
摇杆天然不冲突。

### 5.3 触控尺寸换算 `[推导]`

以 2340×1080、6.8"（≈379dpi，1dp≈2.37px）计：

| 元素 | 设计 px | 实机 px | ≈dp | 结论 |
|---|---|---|---|---|
| Q/W/E/R | 45 | 67.5 | 28 | 太小（需 ≥48dp≈114px） |
| 天赋/DF | 32 | 48 | 20 | 不可点 |
| 小地图 | 200 | 300 | 127 | 可点 |
| 血条 | 14 高 | 21 | 9 | 只读，OK |

**这是最硬的一条**：原工程技能图标在手机上是 28dp，手指根本点不准。我们现有按钮 54–86 CSS px
（≈54–86dp）反而合格，问题只在数量与排布。

### 5.4 我们建议的横屏百分比布局（2340×1080 基准）

| 元素 | 位置（中心/区域） | 尺寸 | 备注 |
|---|---|---|---|
| 摇杆热区 | x 0–45%W, y 55–100%H | — | 不吃 HUD 命中 |
| 摇杆底座 | 中心 (13%W, 80%H) | 直径 0.29H | 浮动，按下时移到触点 |
| 主攻 | 中心 (88.5%W, 76%H) | 0.16H | 长按 350ms = 重击 |
| 战技 E | 中心 (77.5%W, 85.5%H) | 0.125H | |
| 爆发 Q | 中心 (93%W, 89.5%H) | 0.125H | |
| 闪避 | 中心 (70%W, 93%H) | 0.115H | |
| 互动 F | 中心 (50%W, 78%H) | 0.11H | 仅可交互时出现 |
| 更多 ⋯ | 中心 (96.5%W, 64%H) | 0.08H | 队伍/祈愿/背包/地图 |
| 小地图 | 右上角，内缩 2%W/3%H | 0.18H | |
| 队伍栏 | 左上 x 2–20%W, y 4–18%H | — | |
| 安全区 | 全部再内缩 `env(safe-area-inset-*)` | — | |

---

## 6. 帧率、同步与插值

### 6.1 工程做法 `[事实]`

- 世界固定 **60Hz**、行为树 **30Hz**（`SyncContext.cs:19-24`，实际是累加 1/60 两次跑一次 1/30，
  见 `:58-66`）。
- 服务器移动以 **10ms** 为步长推进，位置 `Lerp(StartPos, Target, 已用时长/总时长)`
  （`Server/Model/NKGMOBA/MoveComponent.cs:70-81`）。
- 客户端把路径拆成点串，**每 3 个点广播一批**，逐段 `MoveToAsync` 插值
  （`Server/Hotfix/NKGMOBA/System/UnitPathComponentSystem.cs:20-30`；
  `Unity/.../UnitPathComponent.cs:47-67`）。
- 无预测、无回滚、无帧同步（ET 是状态同步）。全仓没有 `LogicFrame` / `FrameSync` /
  `Rollback` / `Prediction` 的实现，相关词只命中 Box2D 与第三方库。唯一的“纠偏”是首段
  按距离比缩放速度（`UnitPathComponent.cs:25-35`）。

### 6.2 对单机浏览器有借鉴意义吗

`[建议]` 只有两点有，其余没有：

1. **分层频率**有用：战斗/移动 60Hz，索敌+AIBT 30Hz（每 2 帧跑一次）。我们的 `pickTarget`
   每帧对全部敌人遍历，怪多时可以直接砍半。
2. **固定步长**有用：`accumulator += dt; while(accumulator>=1/60){ step(1/60); }`，
   渲染用 `alpha` 插值。现在我们是“变 dt 直接积分”，低端机掉帧时位移/位移类技能会不一致。
3. 网络插值、3 点一批广播、服务器 10ms tick —— 与我们无关，不要引入。

---

## 7. 规则伪代码（可直接翻成 JS）

### 7.1 浮动摇杆

```js
onDown(p):
  if (!inZone(p) || hitUI(p)) return
  base = {x:p.x, y:p.y}; active = true     // 触点即圆心
onMove(p):
  dx = p.x-base.x; dy = p.y-base.y; m = hypot(dx,dy)
  n = min(1, m/R)
  if (n < DEAD) { vx=vy=0; return }
  a = pow((n-DEAD)/(1-DEAD), 1.3)
  vx = dx/m*a; vy = dy/m*a
onUp():
  active=false; vx=vy=0; fadeOut(100ms)
```

### 7.2 点击分流（UI 优先）

```js
onTap(p):
  if (hitUI(p)) return                    // 对应 Stage.isTouchOnUI
  e = pickEnemyAt(p, TAP_RADIUS=44)
  if (e) { attack(e); return }            // 打人
  moveTo(worldFromScreen(p))              // 走位
```

### 7.3 索敌评分 + 锁定保持

```js
score(e) = 0.50*(1-d/R) + 0.20*(1-hp/maxHp)
         + 0.15*cone(e) + 0.15*threat(e)
lock: if (locked && !dead && d<1.6R && age<2.5s) keep
      else locked = argmax(score)
```

### 7.4 攻击状态机（照抄它的三段）

> 结构照抄原工程，时间常数用我们的建议值（原工程：前摇 0.30s / 后摇 0.60s）。

```js
attack():
  if (cd>0) return
  faceTo(target)                          // 0.1s 转身
  state = WINDUP; t = 0.12                // 前摇
  on hitPoint: dealDamage(); cd = atkInterval - windup
  state = RECOVER; t = 0.18               // 可被闪避取消
  if (dist > range) queueChase(target)    // 1.75 外先追
```

### 7.5 相机

```js
target = player + vel*LOOKAHEAD          // LOOKAHEAD = 0.18*viewW, 上限 120
cam = springDamp(cam, target, ω=14, ζ=0.9)
if (dragging || sinceDrag < 1.2s) skipRecenter
else camYaw += clamp(-camYaw, -1, 1) * 4.0 * dt   // rad/s
```

---

## 8. 十条改造建议（含可直接落地的参数）

> 落点均指本仓库 `games/primal-echo`；行号为当前版本。

**1. 摇杆改浮动底座，死区 0.15**
`js/main.js:511-558`：`stickBegin` 里把 `base` 设为触点；`STICK_R = clamp(H*0.145, 52, 84)`；
`STICK_DEAD = 0.15`（灵敏度档位改成 0.12/0.15/0.18）；`amp` 加 `^1.3`；
`inStickZone` 收窄为 `x<W*0.45 && y>H*0.55` 并跳过 HUD 命中；松手 100ms 归零。

**2. 主攻按钮“长按=重击”，删掉「重」按钮**
`index.html:478-480`：移除 `data-act="heavy"`；在 `js/main.js` 的攻击按钮上监听
`pointerdown` 起 350ms 计时，未抬起且未移动 → `doHeavy()`，抬起 <350ms → `doAttack()`。

**3. 索敌评分改成四因子**
`js/combat.js:287-302`：改为
`0.50*(1-d/R) + 0.20*(1-hp/maxHp) + 0.15*cone30 + 0.15*threat`；
`cone30` 用 `max(0, 1-|angle|/(π/3))`；`threat`：正在攻击玩家 0.6、精英 0.4、首领 1.0。

**4. 锁定从 1.6s 延长到“保持制”**
`js/combat.js:337,515`：`lockT` 改为 2.5s 且**每次攻击刷新**；只有死亡 / 距离 >1.6R /
玩家滑动手势才换目标；双击空地 `lockTarget=null`。

**5. 锁定圈常驻 + 目标血条变色**
`js/combat.js:915-925`：把“只在 lockT>0 时画”改为常驻；加 0.9 倍内圈实线（宽 2）+
外圈虚线（宽 1），目标头顶血条描边改成 `#ffd166`。

**6. 射程分层：命中 96 / 索敌 320 / 垫步 140**
`js/combat.js:313-334`：`seekR` 260→320，`gap>90`→`gap>140`，
垫步 `dashT` 0.12→0.10、速度 520→560；命中判定保持 96（近战）/340（远程）不变。

**7. 按钮收敛到 4+1，直径按屏高定**
`index.html:77-88,96-105`：主攻 `0.16H`、E/Q `0.125H`、闪 `0.115H`、⋯ `0.08H`；
间距 ≥`0.02W`；命中区用 `::after` 外扩 12px；按钮数 6 → 4（+ 情境 F）。

**8. CD 反馈三件套**
`index.html` 的 `.act.cooling`：完成后 150ms 白闪；剩余 <1s 显示一位小数；
不可用时 `opacity:.45` 且点击不抖动，改为 80ms 红边闪烁（`box-shadow` 动效，不动布局）。

**9. 相机加前瞻 + 回正延迟**
`js/main.js:886-895`：`cam.x/y` 的 `lerp(dt*7)` 换成临界阻尼 `ω=14, ζ=0.9`；
目标点加 `vel * min(0.18*viewW, 120)`，前瞻用 τ=0.25s 平滑；
拖动结束后 **1.2s** 才开始回正，`ROT_SPEED` 5.2→4.0，`|camYaw|<0.02` 截止。

**10. 固定步长 + 索敌降频**
`js/main.js:823-831`（`loop`，当前是 `dt=clamp(...,0,0.05)` 直接积分）：改成
`acc += dt; while(acc>=1/60){ step(1/60); acc-=1/60; }`，渲染用
`alpha=acc/(1/60)` 插值；`combat.pickTarget` 与敌人 AI 改成每 2 帧（30Hz）跑一次，
用世界坐标缓存结果；3D 模式才开插值渲染，2D 直接按 dt 画。

### 最该先改的三条

1. **第 1 条（浮动摇杆）**——玩家最直接的痛感，改动集中在一个函数里，风险最低。
2. **第 3+4 条（评分 + 锁定保持）**——“不索敌”的真正原因是没有保持，评分只是次要。
3. **第 2 条（长按重击、删重按钮）**——按钮复杂度的第一刀，且不改战斗数值。

---

## 9. 证据索引

| 结论 | 文件:行 |
|---|---|
| 无摇杆 | 全仓 `grep -ril joystick` 零命中（仅 InputManager.asset / SDL2.dll） |
| 键盘输入状态机 | `Unity/Assets/Model/NKGMOBA/Component/UserInputComponent.cs:95-358` |
| 双击窗口 0.5s | 同上 `:186` |
| 右键点地 | `Unity/Assets/Hotfix/NKGMOBA/Component/MapClickCompoent.cs:56-72` |
| UI 点击优先 | 同上 `:60` |
| 小地图映射 | `.../FUI5V5Map/FUI5V5MapStartSystem.cs:108-113` |
| 转身 0.1s | `Unity/Assets/Model/NKGMOBA/Component/TurnComponent.cs:20,37,53` |
| 移动死区 0.1 | `Server/Model/NKGMOBA/MoveComponent.cs:25-34` |
| 服务器 10ms tick | 同上 `:70` |
| 客户端速度纠正 | `Unity/Assets/Model/NKGMOBA/Component/UnitPathComponent.cs:25-35` |
| 技能键 Q/E | `Unity/Assets/Hotfix/NKGMOBA/Component/PlayerHeroControllerComponent.cs:44-55` |
| 技能指令字符串 | `Server/Hotfix/NKGMOBA/Handler/ActorHandler/GlobalActorHandler/UserInput_SkillCmdHandler.cs:19` |
| 指示器枚举 | `Unity/Assets/Model/NKGMOBA/Battle/SkillSystem/BuffData/BuffEnums/SkillReleaseMode.cs:11-32` |
| CD 轮询 | `Unity/Assets/Model/NKGMOBA/Battle/Component/CDComponent.cs:214-224` |
| CD UI 全隐藏 | `.../FUI5V5Map/FUI5V5MapStartSystem.cs:86-105` |
| 描边宽 5 | `Unity/Assets/Model/NKGMOBA/Battle/Component/OutLineComponent.cs:113-120` |
| 射程 1.75 | `Server/Hotfix/NKGMOBA/System/CommonAttackComponentSystem.cs:105-106,137` |
| 追击节流 300ms | `Server/Model/NKGMOBA/Battle/Component/CommonAttackComponent.cs:71-72` |
| 普攻 CD 公式 | `Server/Hotfix/NKGMOBA/System/CommonAttackComponentSystem.cs:92` |
| 相机零平滑 | `Unity/Assets/Model/NKGMOBA/Component/CameraComponent.cs:44,55` |
| FOV 30 / 俯角 | `Unity/Assets/Init.unity:577,602-603` |
| 设计分辨率 | `FGUIProject/NKGMoba/settings/Adaptation.json`；`FUIComponent.cs:11` |
| FGUI 缩放=min | `Unity/Assets/ThirdParty/FairyGUI/Runtime/Scripts/UI/UIContentScaler.cs:156-161` |
| HUD 坐标 | `FGUIProject/NKGMoba/assets/FUI5v5Map/Battle/FUI5V5Map.xml` |
| 血条上抬 180 | `Unity/Assets/Hotfix/NKGMOBA/Component/HeroHeadBarComponent.cs:76` |
| 60Hz/30Hz | `Unity/Assets/Model/NKGMOBA/Battle/NPBehave/Core/NPBehave/SyncContext.cs:19-24,58-66` |
| 英雄数值 | `Config/HeroBaseDatas/AllHeroDatas.bytes`（BSON；德莱厄斯） |
| 碰撞半径 | `Config/ColliderDatas/CircleColliderData.bytes` |
