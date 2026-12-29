# 公共标志小人

本条是导演台「设计资料库」中的基础人物，适合科普人物动作、通用场景分镜与步态演示。资源标识为 `public-sign-figure`。在视觉规划的场景指南中可搜索「公共标志小人」并挂载。

这是[骨骼动画（能力 11）](../../../docs/动画包.md)的参考入口。此处的卡片只是人物取景范围，不是负责纸边、舞台与镜头的纸片动画包。

## 新制作默认：三维骨架，二维平涂

用[新版空间骨骼源码包](/guides/design-assets/public-sign-figure/spatial-source.zip)或[调用说明](/guides/design-assets/public-sign-figure/motion/README.md)里的 `createPublicSignFigure`。新镜头用实际空间关系计算屈膝、取物、转身与遮挡，出画仍是平涂小人。首个随包动作是「拿一盒茶」；旧对白、侧跑、静态素材没有强制迁移。

## 旧素材与分镜兼容

- [正面站姿](/guides/design-assets/public-sign-figure/front.svg)
- [侧面站姿](/guides/design-assets/public-sign-figure/standing.svg)
- [侧面行走](/guides/design-assets/public-sign-figure/walking.svg)
- [完整原始交互 HTML 压缩包](/guides/design-assets/public-sign-figure/source.zip)

SVG 保留物理质感、分组和透明背景。站姿和行走关键姿态可以直接排进分镜。连续步态、表情和控制面板可以从源码包研究，按项目需要复用。

## 旧二维对白、侧站与跑步

- [对白肢体预览（无声）](/guides/design-assets/public-sign-figure/motion/dialogue-preview.html)：四句对白、八种站姿表演，从说话对象、意图和重音选动作。新版保持内侧肘自然前屈，并连续绘制肘部轮廓。
- **纯侧站**：站着说话或接道具时用 `profileStandPose` 和 `stance:'profile'`；近脚主承重，远脚略错后，双膝同向小幅屈曲。只改关节，不替换腿部素材。脚影与脚底用返回的 `sole`；持物可用 `solveProfileGrips` 和 `drawFigure` 读取同帧道具握点：`grips.L` 远手、`grips.R` 近手；缩放和镜像统一处理，开启 `strictGripTolerance` 时，握点偏差超限不出帧。
- [侧跑预览](/guides/design-assets/public-sign-figure/motion/running-preview.html)：使用抬高骨盆、减小支撑屈膝后的版本，保持支撑脚点并保留腾空。
- [调用说明](/guides/design-assets/public-sign-figure/motion/README.md) 与 [统一源码入口](/guides/design-assets/public-sign-figure/motion/index.mjs)：按镜头用 `dialoguePose`、`profileStandPose` 或 `runPose` 取帧。不新增角色或 Skill，不自动把走位和对白混合。

## 角色使用

- 使用同一图形定义保持头径、颈段、躯干和四肢比例。在镜头之间保留形态辨识度。
- 卡片提供统一取景范围。布局时可以缩放和平移整个角色。动作变化应沿用骨骼绘制层次，并核对支撑腿接地点。
- 绿是原示例配色。用于其他场景时，按角色的视觉层次和叙事语义选色。导视语义场景可沿用原示例的红绿对应关系。

## 来源

用户提供 `gong-gong-biao-zhi-xiao-ren-biao-zhun-shi-li.html`。压缩包保存原始字节，SHA-256 为 `54b79dc46985c8e3008e6260920fcd707c2e971bcd729a891c50a27a59b83d0a`。三个 SVG 由源文件的人物构建函数提取，移除了诊断叠层。

自定义动作统一由 `motion/index.mjs` 的 `drawJointChain` 绘制手臂；不要把上臂和前臂两段 SVG 分别盖在肘点。连续换向和接触目标的用法见[调用说明](/guides/design-assets/public-sign-figure/motion/README.md#自定义动作只传关节点不叠画两段手臂)。

### 短叙事的立体受光和手部接触
复用同一原件的 `style:'lit'`；静态支撑且需拿取/推压明确物件时，可用 `motion/spatial/anchored-pose.mjs` 对局部握点求解。脚底不随手位漂移、达不到目标时拒绝；可配合 K26 实体光影模块和 V5 Blender 方案，不是通用蒙皮或物理碰撞。

### 火柴人、象形人物与跨地面动作

简笔、平涂或受光角色均可参考相同的骨骼关系，而不是固定一种画风。对于跳跃、落地、登阶、接触交接，优先读取 [身体与足底分开编排](../design-assets/public-sign-figure/motion/README.md#跨地面动作身体与足底分开编排)：`createAnchoredPose` 支持独立身体位移及真实足底目标，作者负责时间和支撑转换；不可达拒绝，不宣称物理求解。配合原生骨架、平涂/受光分支，从最终机位直接看动作。


### 统一动作库与资源去重

Forma 的「骨骼与角色表演」设计系统 1.1 管理共用动作目录。工作台内通过 integrations/public-sign-action/player.mjs 的 createPublicSignActionPlayer 选择站立、走路、招手、伸手与收回，或原生搬运配方；不再为不同角色复制动作源码。公共小人的原始造型、色彩和完整搬运接触约束保留。在线 spatial/pose.mjs、spatial/limb-ik.mjs 是引用唯一共享源的轻量入口，独立下载 spatial-source.zip 仍完整、可离线使用。旧对白和侧跑资源保留作为独立兼容能力，不冒充已迁移的新动作。

### 二维工程包 v1.5（pictogram-pack）

本地骨骼包原件已同步入仓：[pictogram-pack/](../design-assets/public-sign-figure/pictogram-pack/README.md)（VERSION v1.5）。纯 JS 无构建，含锁定几何绘制、挂点、IK、姿势库、道具契约与审计/金帧测试。**Ajian 步态包已正式替换原慢走包，成为骨骼系统默认步态源**（非 candidate 并存）：Ajian Motion（MIT 引擎数据，未用其非商用角色）18 动作在 `figure/gait.js`，步态四档 slow（默认慢走）/walk/run/sprint（`ajianGaitPose`，背景滚动用返回的 `speedU` 同步防滑脚）＋15 日常片段（`ajianClipPose`）；原正弦原地慢走 `gaitPose` 已删除。侧向片段（wave/open/left/right/align）在 2D 侧面幅度衰减，建议正面或符号辅助。v1.3 修正面躯干弧线 bug（旧轮廓不对称圆肚），正面轮廓按锁定 FRONT 圆参数左右镜像，审计含正面镜像闸门。 v1.4 新增动作工具 `figure/motion.js`：姿势连续轨道（Catmull-Rom＋预备/过冲/回弹）、idle 生命层、打击速度凹陷、符号连续生长，审计含流畅度闸门（近静止帧/速度突变）；新片动作默认走工具，不手工线性插值、不冻结定格。 v1.5 新增接触对齐工具 `figure/contact.js`：`pinHand` 手掌 IK 钉接触点、`catchHand` 扶住、`handoff` 递物两手同钉握点，审计含接触误差闸门（扶住 ≤2px/两手 ≤5px）；双人接触默认走工具，不手摆凑位置。身体表面接触（扶背/推肩）未证明、明确不在承诺内。
