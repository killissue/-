# 蓝棉袄摊主 · 人物动作卡

来源为《卖拐》纸片舞台改编原创素材，使用纸片舞台动画生成包 v1.6 烘焙。

冬装摊主，包含拿东西、递物、指点、微笑和走路循环，适合摊位喜剧和三人对话。

## 调用

把 characters/cards/seller-manifest.json 的 cards 和 motions/seller-motions.json 的 clips 合并到项目自己的清单，再用 motion-lib.cuesFor 取动作。保留 feet、eyes、shadowFeet 并按场景指定 anchor 与 scaleX。
