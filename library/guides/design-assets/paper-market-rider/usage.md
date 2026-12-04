# 推车师傅 · 人物动作卡

来源为《卖拐》纸片舞台改编原创素材，使用纸片舞台动画生成包 v1.6 烘焙。

土黄色棉袄与眼镜角色，附匀步、犹豫试步、拄杖步三个可单独调用的四相动作。

## 调用

把 characters/cards/rider-manifest.json 的 cards 和 motions/rider-motions.json 的 clips 合并到项目自己的清单，再用 motion-lib.cuesFor 取动作。保留 feet、eyes、shadowFeet 并按场景指定 anchor 与 scaleX。
