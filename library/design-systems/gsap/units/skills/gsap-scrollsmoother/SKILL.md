# GSAP 平滑滚动（ScrollSmoother）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/ScrollSmoother.min.js"></script>
<script>gsap.registerPlugin(ScrollSmoother);</script>
```

## 核心用法
```js
// 页面结构必须是 #smooth-wrapper > #smooth-content 包住全部内容
ScrollSmoother.create({ smooth: 1, effects: true });
```

## 注意
依赖 ScrollTrigger；会接管整页滚动，演示页默认不开启（s21 按钮手动开）。与 pin 类效果共用时坐标要复核。
