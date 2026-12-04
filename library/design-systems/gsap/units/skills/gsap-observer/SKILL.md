# GSAP 事件观察（Observer）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/Observer.min.js"></script>
<script>gsap.registerPlugin(Observer);</script>
```

## 核心用法
```js
Observer.create({ target: ".pad", type: "touch,pointer",
  onRight: function(){}, onLeft: function(){}, onUp: function(){}, onDown: function(){},
  tolerance: 12 });
```

## 注意
tolerance 是触发方向识别的最小位移；页面滚动容器上使用时注意与滚动的抢夺（preventDefault 口径）。
