# 特效系统 · 路由与职责
与 skeletal-motion 一样，video-vfx 继承 core，是横向共享分支，不是另一套制作引擎。旧 system_id 和技能 ID 保持不变；历史执行仍锁原版本。新单位使用既有 unit.json，分支以 runtime 入口和用途索引原功能，不复制源码。

## 分工
| 门类 | 功能与实际路径 | 能力、边界 |
|---|---|---|
| 事件与编排 | shared/motion-score.ts，impactTrack、linkShots | forma-motion/impact、inherit；接触事件须由现有物理/作者输入 |
| 粒子与轨迹 | shared/motion-score.ts particleField；shared/vfx/rain.ts | forma-motion/particles、dust-trajectories；新 forma-vfx-rain。未实现任意流体、烟雾和碰撞 |
| 纸艺适配 | integrations/paper-render-relations/card_effects.py；projectRainToPaper | 已有 FluidInk 透明序列、明确锚点；纸片烘焙负责材质，不做全屏纹理 |
| 三维适配 | client/src/story-stage/vfx-rain-adapter.ts | Three 真实深度测试和线段；当前为可调用基准，尚无影棚编辑轨 |
| 局部合成 | Cinetic FX、EffectCraft、glslify 纸片 shader；按原清单 | 依迁入资源、许可、环境和实际输入验证，不强行替换原能力 |
| 光色/渲染 | Vork、Finn、Hardlight、Aura 等已有能力，按具体契约使用 | 这些能力具有更广用途，仍留在原能力中心；不可一概宣称已接线 |
| 技能 | skills/video-vfx-builder | 爆发特效编排、形状先于泛光、局部深度柔化、声画同步、确定性；原三方来源与许可保留 |

## 新制作规则
五拍是能量、爆发、点状冲击的编排配方，不是降雨、雾、水流、过场的普遍法则。持续特效用起始/持续/结束及真实接触；环境特效可以没有高潮。局部合成不必有三维坐标，但必须明确画面坐标、遮罩与端点；空间特效使用统一世界坐标和绑定锚点。
效果语义先定、渲染后选：事件、范围、方向、速度、种子、寿命和接触数据由效果本体负责；2D 纸面与 3D 渲染适配器只消费同一份数据。颜色、粒子轮廓、材质、亮度由设计资料决定。优先使用原有工具和实际输入输出契约，不因风格名匹配就假称环境可执行。
