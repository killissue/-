# GSAP 路径编辑助手（MotionPathHelper）

GSAP 3.15.0 官方插件，原 Club/免费情况见包内 SOURCES.md；许可为 GreenSock 免费许可（含商用，非 MIT）。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/MotionPathHelper.min.js"></script>
<script>gsap.registerPlugin(MotionPathHelper);</script>
```

## 核心用法
```js
MotionPathHelper.create("#obj", "#path");  // 拖锚点改路径并读回数据
```

## 注意
开发期编辑工具，依赖 MotionPathPlugin；演示页未挂载。导出数据与 MotionPath 口径一致性接入时验。
