---
name: character-performance
description: 编排人形角色、公共标志小人与故事舞台演员的骨骼动作，检查脚底支撑、握点、转身和道具交接。
---

# 骨骼与角色表演

先确定人物意图、受力点和动作节拍，再选适合当前角色的驱动。动作可自行设计，已有手势只提供起点。

- 故事舞台使用 actor-motion 的 sampleActor(gesture, seconds)，支持 idle、walk、wave、reach（伸手与收回，不自动锁定道具）。stagePose 可单独按秒采样。GLB 道具的整体变换不推断为人形动作。
- 公共小人从 library/guides/design-assets/public-sign-figure/motion/index.mjs 创建 createPublicSignMotion(THREE)。使用共用目录 sampleSharedAction("carry",seconds) 或直接 signPose(motion.sampleCarry(seconds)) 输出标准姿态。原始对象保留足底、握点和道具状态。
- VRM 1.0 使用 integrations/humanoid-rig/rig.mjs 的 bindHumanoid(vrm)，先驱动再调用绑定对象的 snapshot(seconds)。保留原 pose() 局部四元数供烘焙。运行 node scripts/humanoid-rig.mjs verify 检查默认取放动作。
- 骨骼算法位于shared/skeletal-motion/limb-ik.mjs 和 shared/skeletal-motion/actor-motion.mjs，单元清单跟踪入口内容。solveChain(from, goal, a, b, pole, policy) 接受 Three.js 向量、两段骨长与弯曲方向。strict 拒绝不可达锚点，clamp 保持骨长并通过 reached 返回可达性。接触动作需要核对实际末端与目标的偏差。

姿态快照 forma-pose/v1 使用秒、米、Y 向上、三维坐标数组。舞台及公共小人采用角色场景坐标，VRM 采用实例世界坐标。比较时先对齐原点、朝向和比例。关节位置不能单独恢复骨骼扭转、表情和手指。保留具体角色的原始运动数据。

试看片段先看动作前后，再看连续帧。检查膝肘弯向、支撑期足底漂移和交接前后道具位置。夸张动作可保留预期的停顿、变形与速度变化。修改算法后同步版本、依赖和回归样例。

## 把舞台或公共小人的四肢动作移到 VRM

在已载入角色的渲染循环中，从仓库根目录对应的模块导入以下接口。绑定只做一次。

    import {bindHumanoid} from "./integrations/humanoid-rig/rig.mjs";
    import {stagePose,signPose} from "./shared/skeletal-motion/actor-motion.mjs";
    const rig = bindHumanoid(vrm);
    const pose = stagePose("wave", seconds);
    // 搬运动作可改用 signPose(motion.sampleCarry(seconds))
    const actual = rig.applyLimbs(pose);
    vrm.update(deltaSeconds);

按世界方向驱动八段肢体，目标骨长保持不变。角色应使用连续的标准肢体骨链与统一缩放。根位移、身体朝向、道具和足底锚点由场景控制。若必须贴合目标，请在迁移后用 solveTwoBone 二次定位，并对照 actual 或更新后的 snapshot 核对偏差。


## 共享动作目录与资源治理

优先使用 shared/skeletal-motion/action-library.mjs 的 actionLibrary、sampleSharedAction，不为新的角色复制同一动作配方。原公共小人的 createPublicSignActionPlayer 可由 integrations/public-sign-action/player.mjs 调用。VRM 使用 rig.applyAction(id,time)；带原生接触的 carry 必须明确使用 {allowDirectionOnly:true} 才能移植四肢，并另做目标接触求解。影棚的通用动作选项从同目录取得显示标签。角色原件及独立离线包仍保留；在线资源只做模块引用。
