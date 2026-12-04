# GSAP 自定义摆动（CustomWiggle）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/CustomWiggle.min.js"></script>
<script>gsap.registerPlugin(CustomWiggle);</script>
```

## 核心用法
```js
CustomWiggle.create("wig6", { wiggles: 6, type: "easeOut" });
gsap.to(".dot", { rotation: 14, ease: "wig6", duration: 1.4 });  // 需先注册 CustomEase
```

## 注意
依赖 CustomEase（同一时间线先注册）；type 决定摆幅衰减方式。
