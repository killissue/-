# GSAP 滚动定位（ScrollToPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/ScrollToPlugin.min.js"></script>
<script>gsap.registerPlugin(ScrollToPlugin);</script>
```

## 核心用法
```js
gsap.to(window, { scrollTo: { y: "#section", offsetY: 60 }, duration: 1 });
gsap.to(box, { scrollTo: { y: 400 } });  // 任意可滚动元素
```

## 注意
落点口径见 unit checks；长页面滚动中保留用户可打断的默认行为。
