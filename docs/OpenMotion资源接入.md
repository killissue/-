# OpenMotion 资源接入

工作台入口为「项目 → 能力与资料 → 设计资料库」。审片里的能力库窗口也可打开目录。资料可按名称、品牌、用途、动效和类型检索。公共标志小人等本地自有条目见 [本地资料库](../library/00-资料包说明.md)。

| 资源 | 可在导演台使用的内容 |
| --- | --- |
| 本地源码 | Decision Tree、NYT Graph、Orbit Launch。可下载固定版本的 ZIP，包含来源与许可。Orbit Launch 可在资源卡内播放，也可将源码解压后离线拖动时间。 |
| 上游可编辑源码 | 官方模板、上游查到工程清单的目录候选及 Motion Design Remix 源码。逐项保留来源。 |
| 参考案例 | 上游目录里的原片链接、编舞与制作说明。可用来比较镜头顺序、视觉层次和节奏。 |
| 制作配方 | 口播、双语字幕、分镜转动效、拆解和风格配方。根据项目需要阅读。 |
| 组件与设计规范 | 标题揭示、Ink & Water、Motion.md、Motion Package 与 Brand Kit。Product Story 提供本地材料包。 |

「建立改编草稿」写入导演台现有项目及文案初版，保留固定提交、条目标识、可替换项和素材边界。「复制创作引用」可将同一段信息用于当前项目。HyperFrames 项目中的合成、音轨与动效编辑需要对应引擎。参考影片、品牌标识和第三方素材保留各自来源与使用条件。

AI 可以按需读取同一目录。

```powershell
node scripts/director.mjs resources --query "粒子"
node scripts/director.mjs resources --id motion-orbit-launch
```

目录固定在 OpenMotion 提交 `5817760863b1578183c045258667eb7486e60d8f`。更新时向生成器提供已核对的上游 Git 工作区与完整提交号。目录在本机读取，外部视频和资料链接由用户选择打开。源码归档以提交标识命名，便于旧草稿追溯。

```powershell
python scripts/sync-openmotion-resources.py "<OpenMotion 源码目录>" "<完整提交号>"
```

[OpenMotion 目录说明](https://github.com/nexu-io/openmotion/tree/5817760863b1578183c045258667eb7486e60d8f/library/templates/catalog) · [OpenMotion 资源索引](https://github.com/nexu-io/openmotion/blob/5817760863b1578183c045258667eb7486e60d8f/library/README.zh-CN.md)
