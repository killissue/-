# GSAP CSS 规则（CSSRulePlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/CSSRulePlugin.min.js"></script>
<script>gsap.registerPlugin(CSSRulePlugin);</script>
```

## 核心用法
```js
var rule = CSSRulePlugin.getRule(".item::after");
gsap.to(rule, { cssRule: { scaleX: 0.4 }, duration: 1, yoyo: true, repeat: -1 });
```

## 注意
改的是样式表规则本身，所有匹配元素同步变化；与单元素补间不要混用同一属性。
