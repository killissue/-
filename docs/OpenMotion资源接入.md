# OpenMotion 本地资源

工作台入口为「项目 → 能力与资料 → 设计资料库」。[目录](../library/guides/openmotion/catalog.json)只收录随工程带来的本地包，不收录必须在线打开的参考案例、工程、配方或规范。来源链接和许可证仍用于追溯，不是访问本地包的前提。

| 本地包 | 可以拿来练什么 |
| --- | --- |
| [Decision Tree](../library/guides/openmotion/source/decision-tree-5817760.zip) | 用自己的节点和连线试一次分支流程的揭示顺序 |
| [NYT Graph](../library/guides/openmotion/source/nyt-graph-5817760.zip) | 换成自己的数据，对照「先给坐标和上下文」与「先给结论」 |
| [Product Story](../library/guides/openmotion/source/product-story-package-5817760.zip) | 拆看叙事规范、动效说明、素材清单和内容预设 |

前两个是 HyperFrames 工程，编辑和导出仍需相应引擎。ZIP、附带的文件和许可都可以本地读取。外部品牌标识和第三方素材不因附带参考而获得授权。

动效收势和字幕检查分别用本地的[折门收势](../library/guides/design-assets/fold-mark-settle-ab/guide.md)与[字幕过切点](../library/guides/design-assets/subtitle-shot-cut-check/guide.md)练习卡；不需要打开以前的外链条目。

```powershell
node scripts/director.mjs resources --id decision-tree
node scripts/director.mjs resources --id nyt-graph
node scripts/director.mjs resources --id product-story-package
```

同步时向脚本提供经核对的 OpenMotion Git 工作区和提交号。脚本只重新打包以上三个项目，不会恢复外链条目。目录记录来源提交；本地包文件名含提交缩写，便于追溯。

```powershell
python scripts/sync-openmotion-resources.py "<OpenMotion 源码目录>" "<完整提交号>"
```
