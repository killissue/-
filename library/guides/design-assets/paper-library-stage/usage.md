# 旧图书馆 · 3D 舞台底板

来源为《静音管理员》原创素材，使用纸片舞台动画生成包 v1.6 烘焙（现统一称[纸片动画（能力 12）](../../../../docs/动画包.md)）。

适合室内图书馆、值班室与档案馆叙事。含真实 3D 布局、高宽 1296×2304 的带边底板与舞台定位数据。

## 调用

引擎选择 stage3d/library.json 并读取 plates/library-overscan.png。按镜头调整 anchors。source/library-stage.js 可重新烘焙，需在离屏浏览器加载包内 common/papercraft.js 与 stage3d/lib/three.module.js，调用 renderLibraryPlate() 后写出 PNG。保留 overscan 供 yaw 摆动。

## 有走位、取放或局部遮挡的镜头

保留底板；需要交互的还书台、书、人物及活动手臂分成世界坐标中的纸面。用[局部空间合成与穿模自检](../../../../integrations/paper-render-relations/README.md#纸片动画局部空间镜头与穿模自检)：台面挡住身体是正确遮挡，身体进入柜体才是穿模；两项分开验收。取物先让手抬过台沿，再抬离台面后转动道具。仅运镜或纯平面卡片不启用。
