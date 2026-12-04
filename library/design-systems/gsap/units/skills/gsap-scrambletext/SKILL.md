# GSAP 文字乱码（ScrambleTextPlugin）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/ScrambleTextPlugin.min.js"></script>
<script>gsap.registerPlugin(ScrambleTextPlugin);</script>
```

## 核心用法
```js
gsap.to("#title", { scrambleText: { text: "新的标题", chars: "01<>#", revealDelay: 0.2, speed: 0.4 }, duration: 1.6 });
```

## 注意
中文乱码字符集覆盖有限，中文标题接入前先验（见 checks）；终态文本必须逐字一致。
