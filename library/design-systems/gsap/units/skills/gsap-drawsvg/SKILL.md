# GSAP 描边绘制（DrawSVGPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/DrawSVGPlugin.min.js"></script>
<script>gsap.registerPlugin(DrawSVGPlugin);</script>
```

## 核心用法
```js
gsap.fromTo("#star", { drawSVG: "0% 0%" }, { drawSVG: "0% 100%", duration: 2, ease: "none" });
DrawSVGPlugin.getLength(path);  // 查路径总长
```

## 注意
只对 SVG path/line/polyline 等描边元素有效；起止百分比口径见 unit checks。
