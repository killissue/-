# Shared rain · Forma 特效分支 0.2 基准
从项目根运行：
```
bun examples/vfx-rain-baseline/sample.mjs examples/vfx-rain-baseline/rain.json work/rain-samples.json
DIRECTOR_DEBUG_BROWSER=/path/to/chromium node examples/vfx-rain-baseline/render.mjs work/vfx-rain-baseline
```
实际 144 帧、24fps。固定种子同一事件轨，二维剪纸与 Three.js 线段真实 WebGL 深度测试的并列对照。落点依据水平平面解析轨迹；不是 arbitrary mesh collisions，不自动修改现有影棚或项目数据；样片是作者编排的展示，尚未内置雨轨编辑。无音轨。
