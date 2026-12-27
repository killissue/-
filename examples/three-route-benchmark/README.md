# Forma 三路线实战基准 V1.1 · 把光还给夜晚

本例不是新的渲染引擎。用同一个原创故事、15s、24fps、360帧、四镜头固定切点，独立验证已存在的三渲二、纸艺拼贴和动态图形生产实际入口。三个影片刻意静音、无共同配乐；技术验收不是用户艺术批准。

- 统一 story.json，场景从 0/84/168/252/360 帧切分。
- storybook: 原生 Story Stage，纸墨居民角色、共享骨骼、表情、原创 GLB 和 WebGL 光栅导出。见 storybook/README.md。
- paper: 原历史 printFx 局部卡片烘焙、17 张原创 SVG、真实 PaperRelations 锚点合成。见 paper/README.md。
- motion: 现有 film() 时间采样与官方 render-motion.mjs 编码入口。见 motion/README.md。
- reference-evidence.json 为本轮真实成片及隔离 Forma 执行单的证据摘要；MP4、完整源码素材、日志与 PNG 原件在单独验收包，不提交大型二进制。
- V1 原始实战中，全面动效影片有真实 CLI 却没有完整契约。V1.1 在原有 forma-choreography 能力追加一个可信本机影片输出契约，保留旧登记和冻结选择；原 paper-bake 本体增加有界卡片规格参数，样例不再复制烘焙实现。无需新渲染器。

## 复用
从仓库根，复制本目录到一个新的工作目录 `work/three-route-benchmark`（若之前已存在，请先使用独立备份或新检出，禁止覆盖）。脚本依赖当前项目已有 Bun/Node/Chromium、FFmpeg/FFprobe、Python/Pillow/NumPy；手动配置可用浏览器。不打包安装依赖，不下载私有素材。

1. `bun work/three-route-benchmark/orchestrate.mts plan` 在独立数据目录生成三份冻结执行单；保留初始待输入证据。
2. 各子目录 README 说明实际渲染命令。三渲二指定新输出目录 storybook/run-1；纸片按纸卡源→烘焙→关系合成；动效使用受控本地 TypeScript 场景与 native-job.json，通过官方命令输出 native-output/scene.mp4，另运行原 film() 采样验证。
3. 三部视频复查尺寸、帧数、解码和故事状态，整理实际证据。actual-routes.json 是本例批次文件路径模板，默认剧情审查未完成；观看新片后才将 verifiedNarrative 置 true。先用 `node work/three-route-benchmark/verify-media.mjs work/three-route-benchmark --bind-native-motion` 绑定本次官方动效渲染报告（必须已有实际报告及原生采样回执）。`verify-media.mjs` 核对三部新片及对应 SHA、规格和完整解码，禁止旧回执证明新出片。`bun work/three-route-benchmark/orchestrate.mts finish` 回写实际使用及同批证据。该脚本仅供经实际验收的作者运行，不会自动证明审美，也不负责生成缺失输入。成果需用户批准，不调用 acceptRunBatch。

## 实战揭示的下一步
接口匹配只能提示输入缺失，不会自动创造原件；三条路线目前由作者分别编码动作。需要将共享剧情事件、对象状态和约束作为可编辑的中间输入；在已有时间轴/接触机制上做通道适配，再实现由证据驱动的修改传播。3D 抓盖部分缺精确 IK 接触，2D 纸艺则已有逐帧具名锚点；不应把二维锚点误认为三维物理解算。记录每一次真正的渲染/使用，区分试样、实际采用和用户审美选择，再做同硬件串行成本对比。
