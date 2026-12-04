# GSAP 自定义缓动（CustomEase）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/CustomEase.min.js"></script>
<script>gsap.registerPlugin(CustomEase);</script>
```

## 核心用法
```js
CustomEase.create("stairs", "M0,0 L0.25,0 L0.25,0.33 L0.5,0.33 L0.5,0.66 L0.75,0.66 L0.75,1 L1,1");
gsap.to(".dot", { x: 260, ease: "stairs", duration: 1.6 });
```

## 注意
曲线可用官方 Ease Visualizer 画好后导出路径数据；归一化口径见 checks。
