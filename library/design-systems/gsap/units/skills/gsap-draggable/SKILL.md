# GSAP 拖拽（Draggable）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/Draggable.min.js"></script>
<script>gsap.registerPlugin(Draggable);</script>
```

## 核心用法
```js
Draggable.create(".chip", { type: "x,y", bounds: "#stage", inertia: true,
  onDragEnd: function(){ /* this.pointerX / this.target */ } });
```

## 注意
inertia:true 需要 InertiaPlugin 已注册。触摸与鼠标行为接入前真机验。
