# GSAP 缓动包（EasePack）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/EasePack.min.js"></script>
<script>gsap.registerPlugin(EasePack);</script>
```

## 核心用法
```js
gsap.to(".dot", { x: 260, ease: "slow(0.3, 0.7)", duration: 2 });   // SlowMo
// 另含 rough(...) 粗糙抖动、expoScale(...) 等
```

## 注意
注册后以字符串名调用；SlowMo 两参数是慢段占比与中段速度比。
