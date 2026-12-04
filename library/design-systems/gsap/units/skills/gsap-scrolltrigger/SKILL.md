# GSAP 滚动触发（ScrollTrigger）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/ScrollTrigger.min.js"></script>
<script>gsap.registerPlugin(ScrollTrigger);</script>
```

## 核心用法
```js
gsap.to(".box", { x: 300, scrollTrigger: { trigger: ".box", start: "top 80%", scrub: 1 } });
ScrollTrigger.refresh();  // 布局变化后复核触发点
```

## 注意
演示段 s6 是盒内滚动口径（scroller 指定为盒元素）；整页使用时 trigger 按视口计算。pin 钉住会改布局，接入前验。
