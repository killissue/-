# GSAP 布局翻转（Flip）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/Flip.min.js"></script>
<script>gsap.registerPlugin(Flip);</script>
```

## 核心用法
```js
var state = Flip.getState(".card");
container.appendChild(card); card.classList.toggle("big");  // 先改 DOM/类名
Flip.from(state, { duration: 0.7, ease: "power2.inOut", absolute: true });
```

## 注意
先记录状态、再改布局、最后 Flip.from——顺序不能反。嵌套时按官方口径用 nested:true。
