# 纸片小人资源工程包（pictogram-figure-pack）

公共标志小人的长期复用工程包。纯 JS、无构建步骤，浏览器 `<script>` 直接加载，与现有逐帧捕获生产方式一致。**新片必须从本包取小人、姿势与道具绑定，禁止再在场景代码里重建小人或写死道具坐标。**

## 锁定规格摘要（不可变）

- 总高 7.0 u、头 ⌀ 1.0 u；三段脊柱共 2.5 u；腿 1.625＋1.625 u，无脚，胫骨圆端为接地点，支撑腿端点在支撑相锁地；臂 1.375＋1.375 u（右臂带肘，全长 2.75 u）；肢宽 0.8 u。
- 侧面躯干为双圆皮带形（胸 R 0.62 u / 腰 R 0.50 u，外公切线闭合）；颈宽 0.44 u，两端藏入头与躯干。
- 正面躯干为锁定 FRONT 参数闭合轮廓：浅弧虚圆 R 1.3 u（圆心 (0,−1.08 u)）＋肩圆 R 0.40 u（圆心 (±0.40 u, −1.886 u)）＋下圆 R 0.62 u（圆心 (0,−0.75 u)），肩点 (±0.51 u, −2.00 u)、髋点 (±0.52 u)；轮廓左右镜像对称（审计镜像闸门守）。
- 侧面图层序：骨盆根 → 左腿 → 左臂 → 颈 → 躯干（皮带）→ 头 → 右腿 → 右臂（顶层）。
- 标准色仅：红 #E30613 / 绿 #009A44 / 黑 / 白。
- 正面表情只用嘴弧＋外部符号，**永不加眼睛**；符号置头外右上、锚距 > 0.6 u。
- 逐项参数对照见来源片设计包：`~/workspace/stickman-vfx-20261201/design-pack/README.md`。

## 目录与 API 清单

| 文件 | 导出（全局函数/常量） |
| --- | --- |
| `figure/geo.js` | `mulberry32`、`clamp`、`lerp`、缓动族、`TAU`、`D2R`、`rot`、`GEO`、`arcSample`、`polyPath`、`bonePath`、`disc`、`beltPath`（宿主页须先提供全局 `ctx`） |
| `figure/draw.js` | `sideSkeleton(P)` 侧面骨骼 FK；`drawFigureSide(o)` 侧面绘制（返回骨骼）；`frontTorsoPath()` 正面躯干轮廓；`drawFigureFront(o)` 正面绘制；`drawSymbol(kind,cx,cy,u,pop)` 外部符号片（? / ! / ♪ / ♥） |
| `figure/anchors.js` | `palmSide(o)` 右手掌世界坐标；`anchorsSide(o)` 侧面挂点表；`frontArmPoints(a,s)` 正面臂点复算；`anchorsFront(o)` 正面挂点表 |
| `figure/ik.js` | `ikSolve(S,T)` 两骨 IK 核心；`solveArmIK(o,target)` 侧面右臂解；`solveArmIKFront(o,side,target)` 正面臂解 |
| `figure/gait.js` | **默认步态源**（v1.2，正式替换原慢走包）：`ajianGaitPose(tier,t)` slow（默认慢走）/walk/run/sprint 四档；`ajianClipPose(name,t)` 15 片段；数据表 `AJIAN_GAIT`/`AJIAN_CLIPS` |
| `figure/poses.js` | `guideAt(x)` / `childAt(x)` 实例工厂（需全局 `GY`）；姿势库见下；`lerpPose(a,b,p)` 全字段姿势插值 |
| `props/suitcase.js` | `drawSuitcase(x,y,s)` 箱体原画法；`drawSuitcaseBound(caseX,groundY)` 绑定定位（返回握点世界坐标） |

挂点表字段：侧面 handR/handL、elbowR/elbowL、shoulderR/shoulderL（＋shoulder＝右肩）、headC、headTop、chest、waist、pelvis、footL/footR；正面 handR/handL、elbowR/elbowL、shoulderR/shoulderL、headC、headTop、footL/footR。

## 姿势库清单（figure/poses.js）

| 姿势 | 签名 | 来源 |
| --- | --- | --- |
| 站立 | `standPose(sway)` | 影片逐字抽取 |
| 指路 | `pointPose()` | 影片 shot6 向导姿势（armR sh:82 系） |
| 鞠躬致谢 | `bowPose(bend)` ＋ `bowDrop(bend)` | 影片 shot9 鞠躬参数化；调用方另加 y 偏移 `bowDrop(bend)` px（u=66 基准，按 u/66 线性缩放） |
| 弯腰指路 | `guideBendPose(bend)` | 影片 shot4（bend ≤ ~22，同 bowDrop 偏移） |
| 思考 | `thinkPose()` | 脊柱轻前倾＋右手抬至头侧（现有参数空间内组合），配 `drawSymbol('?', ...)` |
| 招手迎宾（正面） | `waveFrontAt(t)` | 影片 shot9：返回 `{armL, armR, mouth}` 片段给 `drawFigureFront`，armR sh = 150＋sin(t·7)·16 |
| 姿势过渡 | `lerpPose(a, b, p)` | 全字段线性插值 |
| Ajian 步态（默认，慢走=slow） | `ajianGaitPose('slow'\|'walk'\|'run'\|'sprint', t)` | Ajian 引擎（MIT）生成、FK 矢状面映射；48 点/周期；返回 `{pose,yOff,speedU,period}`，y=GY-3.38u+yOff·u，背景滚动须用 speedU 同步防滑脚；骨盆下沉 slow .058/walk .081/run·sprint .15u（封顶保腾空） |
| Ajian 片段 | `ajianClipPose(name, t, {loop})` | 15 片段 12fps 采样；返回 `{pose,bob,dx,dz}`，y=GY-3.38u-bob·u，前后位移 dz·u；侧向动作侧面衰减、道具按挂点契约另绑（见 gait.js 头注） |

## 道具契约（props/）

- 道具只能挂骨骼挂点，禁止与姿势无关的绝对坐标。
- 拖行道具两点求解：握点钉手（拉拖臂用 IK 反解到握点）；轮底钉地（`drawSuitcaseBound` 只解定位：原点 y = groundY − 66，轮底恰落 groundY；握点 = (caseX+6, groundY−184)）。地面线随场景走（平地 = GY，坡面/光带等按场景地面函数在 caseX 处取值）。
- 停驻例外：人物未持握时（如挥手段），道具在同一 groundX 直立停放（`drawSuitcase(caseX, groundY−66, 1)`），持握↔停驻切换不得跳位。
- 新道具按同一契约新增到 `props/`：画法与绑定求解分离，求解只许引用挂点与地面线。

## 审计（渲染前闸门）

从包根目录运行（playwright 经本包或来源片 node_modules 解析）：

- `node audit/audit-pack.mjs` — ① 默认慢走（Ajian slow）全周期 720 采样：支撑相接地点偏差、最大入地量；② 拉箱绑定抽样（站立＋行走各 25 点）：握点偏差、轮底偏差；③ 姿势库每条目无异常渲染且非空；④ 正面站立镜像对称（v1.3 起，防正面躯干弧线回归）。阈值一律 ≤ 2 px（镜像为像素差上限）。
- `node test/golden-check.mjs` — 金帧回归：侧面站立与影片 stage.html 自身函数同参数渲帧逐像素比对，必须 0 差异（几何闸门）；正面帧自 v1.3 起包内渲染检查（来源片 stage.html 带旧正面弧线 bug，不再作正面参照，正面对称由审计镜像闸门守）；步态帧为 Ajian slow 包内渲染检查（原 gaitPose 已删，无影片对照）。
- `node test/render.mjs <outdir> <帧>` — 接触表渲染（`test/stage.html`，`window.__draw/renderFrame` 模式）。

**v1.0 实测（2026-12-01）**：金帧三姿势 PNG 逐字节一致、差异像素 0/2,073,600、最大通道差 0；审计支撑相 L/R 偏差 0.000 px、最大入地 0.000 px、握点偏差（站立/行走）0.000 px、轮底偏差 0.000 px，姿势库 8 条目全部非空通过。接触表见 `contact-sheet.png`。

## 新片接入（三步）

1. 舞台页按序加载：先设全局 `ctx`（及需要时的 `GY`），再 `<script>` 引入 `figure/geo.js`、`figure/draw.js`、`figure/anchors.js`、`figure/ik.js`、`figure/poses.js`、`figure/gait.js`、`props/*.js`。
2. 人物一律用 `drawFigureSide/drawFigureFront` ＋姿势库（或 `lerpPose` 过渡）；道具一律走挂点＋绑定求解。
3. 渲染前跑 `audit/audit-pack.mjs` 与（如改动过包内代码）`test/golden-check.mjs`，不过闸不许出片。

## 版本与变更记录

- **v1.0（2026-12-01）**：自《指路的光》`design-pack/stage.html` 逐字抽取建包（小人核心、挂点、IK、行李箱画法与绑定求解、standPose/gaitPose 函数体与来源文件逐字比对一致）；姿势库补入指路/鞠躬/弯腰指路/思考/招手五条招牌动作参数化与 lerpPose；含当日像素闸门（金帧）与绑定审计数字（见上）。
- **v1.1（2026-12-28）**：Ajian Motion（MIT 引擎，未用其非商用角色）全部 18 动作入包为候选姿势源 `figure/gait.js`：步态 slow/walk/run/sprint 四档预生成（48 点/周期、骨盆下沉补偿、speedU 防滑脚）＋15 片段（wave/shoes/tray-stop/run-hello/raise-cup/offer-left/set-case/forward/back/left/right/open/align/sit/chop-wrist，12fps）。现有 gaitPose 保留原地慢走；锁定几何/图层序/标准色不变，金帧 0 差异、审计全过（含 5 条 Ajian 渲染条目）。
- **v1.2（2026-12-28）**：Ajian 步态包正式替换原慢走包成为默认步态源（非 candidate 并存）：删除原正弦原地慢走 `gaitPose`，默认慢走改用 `ajianGaitPose('slow', t)`；审计步态/拉箱行走采样、接触表、金帧步态帧同步切换（金帧几何闸门保留站立/正面 0 差异）；锁定几何/图层序/标准色不变。
- **v1.3（2026-12-29）**：修正面躯干 bug（用户批注《公共小人的一天》黄昏正面挥手「正面身体很奇怪」）：`frontTorsoPath` 旧代码把弧端点镜像写成中心对径（`atan2(-dy,-dx)`），顶弧/底弧绕大圈、底弧起点取错点，躯干画成不对称圆肚、左肩凸包。按锁定 FRONT 圆参数重构闭合轮廓（浅弧顶＋肩圆＋外公切线＋下圆底弧，左右镜像），锁定圆心/半径/肩髋点/层序/标准色不变；审计新增正面镜像对称闸门（实测差 5px），金帧正面改包内检查，侧面金帧仍 0 差异。
