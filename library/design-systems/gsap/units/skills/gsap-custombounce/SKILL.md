# GSAP 自定义弹跳（CustomBounce）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/CustomBounce.min.js"></script>
<script>gsap.registerPlugin(CustomBounce);</script>
```

## 核心用法
```js
CustomBounce.create("drop", { strength: 0.6, squash: 2 });
gsap.to(".ball", { y: 150, ease: "drop", duration: 1.3 });  // 需先注册 CustomEase
```

## 注意
依赖 CustomEase；squash 让落地帧压扁，幅度别过头（见 checks 抽帧口径）。
