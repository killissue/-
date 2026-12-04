# GSAP 文本补间（TextPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/TextPlugin.min.js"></script>
<script>gsap.registerPlugin(TextPlugin);</script>
```

## 核心用法
```js
gsap.to("#line", { text: "第二句话", duration: 1.2, ease: "none" });  // 逐字打出
```

## 注意
本质是把 textContent 当属性补间；不等同于字幕管线，成片字幕不走这个。
