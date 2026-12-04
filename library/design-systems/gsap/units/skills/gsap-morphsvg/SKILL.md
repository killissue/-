# GSAP 形状形变（MorphSVGPlugin）

任意 SVG 形状间平滑形变：自动转换形状类型、处理点数不一致。原 Club 付费插件，现全免费。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/MorphSVGPlugin.min.js"></script>
<script>gsap.registerPlugin(MorphSVGPlugin);</script>
```

## 核心用法
```js
gsap.to("#shape", { morphSVG: "#targetShape", duration: 1.3, ease: "power2.inOut" });
```
目标形状元素可 `visibility:hidden` 放在同页 SVG 里。变回原形要指向一个独立的原始形状元素，不要 morph 到自身（自身 path 已被前段改写）。

## 与本工作台的关系
- 适用于 SVG 资产的形变需求（图标、标记、路牌图形）。
- 纸片小人是 Canvas 闭合路径绘制，不走 SVG，本单元登记备用，不动小人定义。
