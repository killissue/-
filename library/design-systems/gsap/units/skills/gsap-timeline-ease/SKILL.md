# GSAP 时间线＋缓动（核心）

GSAP 3.15.0 核心库：属性补间引擎 + Timeline 编排 + 全套缓动。零依赖。

## 接入
```html
<script src="assets/gsap.min.js"></script>
```
或与插件同页内联。插件使用前必须 `gsap.registerPlugin(...)`。

## 核心用法
```js
var tl = gsap.timeline({ repeat: -1, repeatDelay: 0.8 });
tl.to(el, { x: 300, duration: 2, ease: "power2.out" }, 0)
  .add(subTimeline, "label")          // 嵌套子时间线 + 标签
  .play("label");                      // 按标签跳转
tl.seek(3.25);                         // 跳到任意时刻（逐帧捕获用这个，不要用 ticker）
tl.timeScale(2);                       // 整条时间线变速
```
缓动对照：power2.out 先快后慢 / back.out 冲过头再回 / elastic.out 弹着到位 / sine.inOut 平滑。

## 与本工作台管线的关系
- 逐帧渲染：用 `tl.seek(t)` 逐帧驱动，与统一时钟（__draw(t)）语义兼容；接入前按 checks 实测 seek 与连续播放的一致性。
- `from()` 补间默认 immediateRender:true——排在后面的 from 段会让元素提前进入起始态（如隐形），需显式 `immediateRender:false`。
- 适合：HTML 互动件、界面动效、演示页。不替换纸片舞台/套件的确定性手写求值管线（已多片验证，且 GSAP 不做 IK/姿态）。

## 许可
GreenSock standard no-charge license：免费含商用，非 MIT。见包内 SOURCES.md。
