# GSAP 开发工具（GSDevTools）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/GSDevTools.min.js"></script>
<script>gsap.registerPlugin(GSDevTools);</script>
```

## 核心用法
```js
GSDevTools.create({ animation: tl });  // 给时间线挂调试 UI
```

## 注意
仅开发/演示环境；会接管页面底部区域，生产构建不要打包。演示页未挂载（见 unit body.demo.note）。
