# GSAP 文字拆分（SplitText）

把文本拆成字符/单词/行，逐个做入场与波浪类动画。中文按字拆分。原 Club 付费插件，现全免费。

## 接入
```html
<script src="../gsap-timeline-ease/assets/gsap.min.js"></script>
<script src="assets/SplitText.min.js"></script>
<script>gsap.registerPlugin(SplitText);</script>
```

## 核心用法
```js
var split = new SplitText("#title", { type: "chars", charsClass: "char" });
gsap.from(split.chars, { yPercent: 130, opacity: 0, stagger: 0.09, ease: "back.out(2)", immediateRender: false });
```

## 注意
- 拆分会改 DOM 结构（每字一个 span）：接入页面前截图比对排版基线与行高（见 unit checks）。
- 放在时间线后段的 from 段同样要 `immediateRender:false`，否则文字在整页一打开就隐形。
- 不用于成片字幕（字幕有既定管线）；适合标题入场、演示页、互动件。
