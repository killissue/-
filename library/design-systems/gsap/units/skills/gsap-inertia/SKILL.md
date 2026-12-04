# GSAP 惯性（InertiaPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/InertiaPlugin.min.js"></script>
<script>gsap.registerPlugin(InertiaPlugin);</script>
```

## 核心用法
```js
gsap.registerPlugin(InertiaPlugin);  // 之后 Draggable 的 inertia:true 与补间的 inertia 可用
gsap.to(el, { inertia: { x: { velocity: 300, end: 500 } } });
```

## 注意
通常与 Draggable 搭配；单独使用时给属性级速度与终点。
