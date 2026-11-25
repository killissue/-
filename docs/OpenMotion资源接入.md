# OpenMotion 资源接入

工作台入口为「项目 → 能力与资料 → 设计资料库」，审片中的能力库也能打开。[本地目录](../library/guides/openmotion/catalog.json)保留收录条目的分类与来源。选资源时先写清当前镜头的问题，再从下面挑一项做对照。

本地目录不收录已有本地设计系统对应项的 152 条重复品牌样式索引，以及 4 条偏产品功能介绍的参考。同步时按[排除清单](../scripts/openmotion-excluded-ids.json)过滤，不重新引入这些条目。品牌的本地设计规范仍在[设计系统库](../library/design-systems/README.md)。

| 问题 | 优先看 | 拆什么，怎么验 |
| --- | --- | --- |
| 动作怎样收成一个可辨认的标志？ | Deezer｜声波心形标志（参考案例） | 标出元素独立运动、合拢和停稳的时刻。用自己的标志试同一关系，静音看末帧是否能独立识别 |
| 怎样换材质而不丢掉识别？ | Creative Cloud｜标志主片（参考案例） | 对照切点前后中心轮廓的位置和形状。自制两版只换材质，核对观众是否还能追住同一个形状 |
| 标题怎样出现又不抢阅读时间？ | 标题揭示组件（设计规范） · 双语字幕（制作配方） | 分开记录出现、可读、退出三个时点。固定文案和版式，只改停留时间，用实际画幅读一遍 |
| 下一镜怎样接住上一镜？ | 圆环遮罩转场 · 分镜转动效（制作配方） | 对照切点两侧的焦点位置、移动方向与速度。只调整衔接中的一个变量 |
| 图表或流程应先让观众看懂什么？ | [Decision Tree](../library/guides/openmotion/source/decision-tree-5817760.zip) · [NYT Graph](../library/guides/openmotion/source/nyt-graph-5817760.zip)（本地源码） | 用自己的节点或数据比较「先给上下文」和「先给结论」的揭示顺序，复述一遍才能判断哪版清楚 |

参考案例用来观察，不等于素材授权。制作配方和设计规范用来取方法；需要可编辑工程时看条目是否标为「上游可编辑源码」并核对引擎。带本地归档的有 Decision Tree、NYT Graph，另有 [Product Story 材料包](../library/guides/openmotion/source/product-story-package-5817760.zip)，后者用于查叙事规范、素材清单和内容预设。

「建立改编草稿」写入导演台现有项目及文案初版，保留固定提交、条目标识、可替换项和素材边界。「复制创作引用」可将同一段信息用于当前项目。HyperFrames 项目中的合成、音轨与动效编辑需要对应引擎。参考影片、品牌标识和第三方素材保留各自来源与使用条件。

```powershell
node scripts/director.mjs resources --id title-reveal
node scripts/director.mjs resources --id openmotion-ring-mask-reveal
node scripts/director.mjs resources --id decision-tree
```

目录固定在 OpenMotion 提交 `5817760863b1578183c045258667eb7486e60d8f`。更新时向生成器提供已核对的上游 Git 工作区与完整提交号。目录在本机读取，外部视频和资料链接由用户选择打开。源码归档以提交标识命名，便于旧草稿追溯。

```powershell
python scripts/sync-openmotion-resources.py "<OpenMotion 源码目录>" "<完整提交号>"
```

[OpenMotion 目录说明](https://github.com/nexu-io/openmotion/tree/5817760863b1578183c045258667eb7486e60d8f/library/templates/catalog) · [OpenMotion 资源索引](https://github.com/nexu-io/openmotion/blob/5817760863b1578183c045258667eb7486e60d8f/library/README.zh-CN.md)
