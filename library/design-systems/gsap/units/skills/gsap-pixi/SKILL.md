# GSAP Pixi 桥（PixiPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/PixiPlugin.min.js"></script>
<script>gsap.registerPlugin(PixiPlugin);</script>
```

## 核心用法
```js
// 需 PixiJS 环境：按 Pixi 口径补间（anchor、tint、colorize 等）
gsap.to(sprite, { pixi: { anchor: 0.5, tint: 0x00FF00 }, duration: 1 });
```

## 注意
本工作台暂无 PixiJS 管线，登记备用；未接入前不标可用。
