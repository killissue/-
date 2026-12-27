# Forma 技术路线 02 · 2D 纸片烘焙
不是三渲二角色换一层纸纹。传统二维纸片从对象分层开始，材质烘在可重用的小纸卡像素中，动作时只合成与变形纸卡，形成舞台、镜头、因果和遮挡。

| 层级 | 使用已有本体 | 本次恢复/强化 |
| --- | --- | --- |
| 原画与分层 | 能力 12 的 v1.6 原始底板、卡、锚点清单 | 从历史源恢复；旧卡不再烘 |
| 纸片印刷 | paper-stage-pack 1.4 printFx 定版源码 | 重新接入 Canvas 2D、缓存、独立 RGBA 验证 |
| 动作 | 能力 11 骨骼可选、旧姿势卡 | 样片使用真实旧卡，按绝对帧选择，不冒充自动蒙皮 |
| 场景关系 | integrations/paper-render-relations | 具名锚点、独立阴影、遮挡和交接 |
| 节拍与出片 | integrations/paper-stage-story | 新故事《遗落的书签》，216 帧，完整解码与颜色检查 |
| 设计系统 | 恢复旧 ID paper-stage | 单元 skills/print-layer-bake 和候选配方 recipes/paper-bake-baseline |

不变量：透明轮廓不变、坐标/角色锚点不漂移、已烘焙原件不重复烘焙、预览与生产时钟一致；每次材质、光向、原画变化仅重烘发生变化的卡。全屏遮罩不是纸片内部材质，不作为默认效果。既有三渲二纸墨居民基准、公共小人骨骼和其他风格均保留。

原完整包 paper-stage-pack 位于用户 Muse 端，尚未收到完整原件。这里保留历史印刷层原代码，原辅助噪声函数以兼容实现提供；完整原件传入后优先比对 common/papercraft.js、engine/stage.html、VERSION、规格文件和历史样片，以原算法而非兼容层为事实源。详细复现与能力边界见 [纸片烘焙集成](../integrations/paper-bake/README.md)。
