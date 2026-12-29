# Forma 三渲二人物技术栈基准 V1：纸墨居民

2026-12-27 确认为这条创作技术路线的对照基准，而不是所有动画的唯一画风。保留原骨骼、线稿、赛璐珞、猫造型与其他既有材质选择。人物系列：苔青、麦穗、钟伯、小枣。
[实际正侧背面与表情参考](reference.jpg) · [基准技术证据](reference-evidence.json)。

## 人物模型 V4 更新

源码基于原基准骨骼继续优化：四位角色保留原身份与动作，细化个体服装、配饰、赛璐珞材质，增加眼白、调整鼻口间距，并为口腔设置独立深红、柔粉、米白三层色块。口腔随原语义表情开合，转面及重复取样保持三维关系；苔青短围巾包含贴合肩颈的两层环绕布带、前方搭结和双垂片。所有新增外观仅在对应纸墨居民人物上启用，不更改其它画风、时间轴、接触锚点或骨骼。上方 V1 参考图及技术证据作为历史对照保留，当前渲染命令输出优化后的角色。

## 不变量
1. 真实三维空间、三维几何、视角与遮挡由同一个原生影棚承担。
2. 共用原骨骼动作、语义表情、空间约束、绝对时刻；不另外维护一套姿态。
3. 连续衣袖和裤腿贴合关节链，保持稳定网格拓扑；人物比例、服饰、发型和服装色彩是独立视觉参数，不改变动作接触锚点。
4. 内部材质是实际表面色块与克制的局部纹理，默认不加全屏纸纹或颗粒遮罩。轻微后期纸纹只作为明确选择的可选处理。
5. 正侧背视图以及不同时间取样可重复验证；不能让背面表情透出或随镜头贴屏。
6. 所有其他画风仍可选。对后续新造型的视觉比较优先复用、优化本体，也允许有意派生其他路线。

## 复现

在仓库根目录安装已有依赖、构建。Chromium 可通过 `DIRECTOR_DEBUG_BROWSER` 指定，`PATH` 应可找到 Bun；Python/Pillow 用于实际设计表，FFmpeg/FFprobe 用于视频。每次指定新的独立输出目录。

```sh
npm ci
npm run build
bun examples/storybook-persona-baseline/render.mjs work/storybook-baseline-preview --preview
python examples/storybook-persona-baseline/sheet.py work/storybook-baseline-preview work/storybook-baseline-preview
bun examples/storybook-persona-baseline/render.mjs work/storybook-baseline
bash examples/storybook-persona-baseline/finish.sh work/storybook-baseline
bun test tests/storybook-persona.test.ts tests/storybook-baseline.test.ts tests/story-cel-material.test.ts tests/line-expression.test.ts tests/storybook-face-layout.test.ts
```

脚本用原生 API 持久化隔离项目、编排四段镜头时间，实际出图和原生光栅输出，不绕开影棚。输出 1280×720 / 24 fps / 240 帧 / 10 秒，刻意静音，无全屏纹理；最终 Rec.709 编码与完整解码检查。原始镜头与表情参数可编辑，跨设备不要求视频二进制哈希一致。自动技术证据与人工美术判定分开；基准不是物理衣料仿真、矢量逐帧手绘或任意第三方 GLB 自动重材质。
