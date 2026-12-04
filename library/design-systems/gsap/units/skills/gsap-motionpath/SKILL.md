# GSAP 路径运动（MotionPathPlugin）

让元素沿任意 SVG 路径运动：对齐、锚点、朝向跟随切线。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/MotionPathPlugin.min.js"></script>
<script>gsap.registerPlugin(MotionPathPlugin);</script>
```

## 核心用法
```js
gsap.to("#plane", {
  motionPath: { path: "#route", align: "#route", alignOrigin: [0.5, 0.5], autoRotate: true },
  duration: 3.4, ease: "power1.inOut"
});
```
轨迹同步描出：对同一 path 做 strokeDashoffset 补间，时长/缓动与运动一致即可。

## 注意
- align 以路径所在 SVG 的坐标系对齐元素；跨 SVG 或响应式缩放时接入前复测锚点偏差（见 unit checks）。
- autoRotate 的 0° 朝向是元素自身 +x 方向，素材朝向需预先对正。
