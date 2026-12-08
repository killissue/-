# 公共标志小人：对白与侧跑

现有角色的可复用动作，不新增人物、不替换原有 SVG 和旧源码包。

- **对白**：按人物说给谁、想表达什么选意图，不按台词关键词匹配。对白重音的秒数以实际录音标记。内侧手肘朝角色前方折，手臂跨肘点连续绘制。
- **侧跑**：两侧膝都沿局部前方弯折；骨盆采用抬高后的版本，接地脚点锁在世界坐标，蹬离后有腾空。并非站姿规则直接套用。

```js
import {dialoguePresets, dialoguePose, runPose} from './index.mjs';

const pose = dialoguePose('think', 1.18, {anchorSec: 1.18, intensity: 0.8});
const stride = runPose(0.24);
```

对白返回 `controls`、`segments`、`limbs` 和脚点；Canvas 可用 `drawFigure(ctx, parts, pose.controls, {x,y,scale})`，读取原站姿 SVG 的同名分层。跑步返回世界坐标的髋、膝、脚和 `phase`；`facing` 为投影方向，镜像时在渲染层翻转。两条是独立调用路径，不自动混合，也不自动生成配音。运行源码不依赖额外 npm 包。

两个 HTML 均可直接打开，无需联网。`dialogue-preview.html` 无声并排、可切换四组台词和隐藏释义；`running-preview.html` 对照屈膝调整，最后是无标记侧跑。资料库里继续从原「公共标志小人」卡进入。

**范围**：当前适合 2D 站姿对白、固定速度侧跑；走转跑、加速减速、道具接触和多人碰撞尚未接入。对白结束可设置 `returnNeutral:false` 保留姿态，不必硬归零。
