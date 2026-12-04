# GSAP 物理属性（PhysicsPropsPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/PhysicsPropsPlugin.min.js"></script>
<script>gsap.registerPlugin(PhysicsPropsPlugin);</script>
```

## 核心用法
```js
gsap.to(".dot", { physicsProps: { x: { velocity: 260, acceleration: 200, friction: 0.12 } }, duration: 2 });
```

## 注意
按属性分别给速度/加速度/摩擦；终点由积分决定，规格里写参数不写终点。
