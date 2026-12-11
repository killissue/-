# 公共标志小人：对白、侧站与侧跑

现有角色的可复用动作，不新增人物、不替换原有 SVG 和旧源码包。

- **对白**：按人物说给谁、想表达什么选意图，不按台词关键词匹配。对白重音的秒数以实际录音标记。内侧手肘朝角色前方折，手臂跨肘点连续绘制。
- **侧站**：面向右时两膝都朝前，小幅屈膝；近脚主承重，远脚在投影中略错后。脚底位置固定，篮筐等道具仍挂原手腕。
- **侧跑**：两侧膝都沿局部前方弯折；骨盆采用抬高后的版本，接地脚点锁在世界坐标，蹬离后有腾空。并非站姿规则直接套用。

```js
import {dialoguePresets, dialoguePose, runPose} from './index.mjs';

const pose = dialoguePose('think', 1.18, {anchorSec: 1.18, intensity: 0.8});
const stride = runPose(0.24);
```

对白返回 `controls`、`segments`、`limbs` 和脚点；Canvas 可用 `drawFigure(ctx, parts, pose.controls, {x,y,scale})`，读取原站姿 SVG 的同名分层。跑步返回世界坐标的髋、膝、脚和 `phase`；`facing` 为投影方向，镜像时在渲染层翻转。各动作独立调用，不自动混合，也不自动生成配音。运行源码不依赖额外 npm 包。

纯侧面站着说话或接道具时，先从 `dialoguePose` 取上半身控制（也可以传自己编排的控制），再用同一份控制解算和绘制：

```js
import {dialoguePose,profileStandPose,drawFigure} from './index.mjs';

const {controls}=dialoguePose('think',1.18,{anchorSec:1.18});
const pose=profileStandPose(controls); // pose.legs.L/R: hip、knee、ankle、sole、support
drawFigure(ctx,parts,controls,{x,y,scale,stance:'profile'});
```

侧站只改关节姿态，仍由原站姿 SVG 的四段腿部素材绘制，不重画、不缩放。画脚影和接地线用 `legs.L/R.sole`，与绘制时同样用 `facing` 镜像 X。默认绘制和 `dialoguePose` 保留旧站法兼容；纯侧镜头明确选 `stance:'profile'`，侧跑仍用 `runPose`。侧站不负责转身、踏步或全身重心仿真。

### 双手持道具

在道具上标记实际握点。用与人物原点相同的场景坐标传入（共同镜头变换之前），包内统一处理缩放和镜像，不用手动翻转坐标：

```js
import {solveProfileGrips,drawFigure} from './index.mjs';

const placement = {x,y,scale,grips:{L:backGrip,R:frontGrip},strictGripTolerance:0.5};
const check = solveProfileGrips(controls,placement); // 不绘制，可提前验收
drawFigure(ctx,parts,controls,{...placement,stance:'profile'});
```

- `L` 是远手、`R` 是近手，镜像不换 ID。每个握点是场景坐标 `[x,y]`；只绑定一只时，另一只沿用原动作。握点取自道具同一帧，不改变腿型或脚点。
- `gripContacts.L/R` 返回目标、实际手腕和偏差（均为场景坐标单位）。设置 `strictGripTolerance` 后超差会在绘制前报错；没有设置时调用方必须检查偏差，不能把够不到当成抓住。旧镜头仍可用人物局部 `farHandTarget`，但不能与 `grips` 混传。
- 遮挡仍由镜头安排：篮背、远手可见部分、篮前沿按真实关系合成。本接口不自动判断物体穿插或手指遮罩。

两个 HTML 均可直接打开，无需联网。`dialogue-preview.html` 无声并排、可切换四组台词和隐藏释义；`running-preview.html` 对照屈膝调整，最后是无标记侧跑。资料库里继续从原「公共标志小人」卡进入。

**范围**：当前适合 2D 站姿对白、固定速度侧跑；走转跑、加速减速、完整道具交接和多人碰撞尚未接入。对白结束可设置 `returnNeutral:false` 保留姿态，不必硬归零。

## 自定义动作：只传关节点，不叠画两段手臂

```js
import {drawJointChain, solveProjectedArm, armBendDuringTurn} from './index.mjs';

const bend = armBendDuringTurn(turnProgress, facing); // 0 到 1；facing 为 ±1
const arm = solveProjectedArm(shoulder, wristTarget, upperArmLength, bend);
drawJointChain(ctx, arm, {stroke: '#35c7a0'});
// 已有姿态也可直接传 {shoulder, elbow, wrist}，不用重算。
```

- 坐标和线宽使用同一个空间；优先使用角色局部坐标，由 Canvas 一起缩放。在世界像素中绘制时，同时缩放默认线宽 14.7 与圆滑过渡 2.25。
- 连续轮廓只改变怎样绘制，不改输入的关节。等长手臂解算达不到目标时会返回 `reachError`；不要假报接触。转身用连续的投影弯曲面，不直接切换肘弯正负。
- 保存新动作前，用正式镜头检查最难的 2–3 秒：原速看动作，再看格挡、接触、换向前后帧；别只查骨长或接触距离。
- 两个离线 HTML 内嵌片段由 `node sync-previews.mjs` 从同一源码生成。修改描边请改 `joints.mjs`，不要手改预览里的生成片段。
