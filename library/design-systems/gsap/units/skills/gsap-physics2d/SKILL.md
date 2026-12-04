# GSAP 二维物理（Physics2DPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/Physics2DPlugin.min.js"></script>
<script>gsap.registerPlugin(Physics2DPlugin);</script>
```

## 核心用法
```js
gsap.to(".ball", { physics2D: { velocity: 320, angle: -55, gravity: 500 }, duration: 2.2 });
```

## 注意
轨迹由 velocity/angle/gravity 积分；要落地反弹需自己分段或用 CustomBounce 缓动，别混淆。
