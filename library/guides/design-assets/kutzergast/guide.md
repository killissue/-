# kutzergast · Finn V6 科普动画工作流

这套 Canvas 2.5D 工程适合用旁白、剖面和运动解释科学问题。资料来自用户提供的 kutzergast.zip。海报取自包内 desk 示例第 2.8 秒。示例只作制作参考，新选题需重新创作画面、文稿和节奏。

## Forma 可发现的独立入口

不需要先猜本资料包名称：用 `listCapabilities` 检索 Finn、kutzergast、QHD，或按能力契约检索局部高光与节拍缓动。两个能力分别为 finn-light-rhythm（直接导入 integrations/finn/finn.mjs，不依赖源 ZIP、无全局 S()）与 finn-qhd（手动登记，预检后才执行）。
从 Forma 根目录运行 `node integrations/finn/cli.mjs doctor` 检查两个原包和真实浏览器；`node integrations/finn/cli.mjs prepare <新工程目录> [--install]` 一次创建原包＋QHD 适配的独立工程，保留旧资料不覆盖。依赖锁在工程中安装。再运行 doctor <工程目录>、check custom。完整参数见 integrations/finn/README.md；不要把登记等同安装或出片。

## 高清节奏版 · 晚霞实测

在原包新建的工程中解压 finn-light.zip。保留原 render.cjs 和 timeline.js，使用独立的 render-qhd.cjs 输出 2560×1440，30 fps。高清版仅用于 custom，关闭颗粒和运动模糊，跳过 1080p 专用的 edge.py。高光用 light.js 在矢量层绘制。

新版工程已加载 FinnRhythm/FinnLight 独立模块（旧 ZIP 手工兼容方式为粘贴原片段，只在旧工程使用）。将镜头内秒数传给 FinnRhythm.beat，默认 120 BPM。用 travel 控制流光位移，pulse 控制击中时的半径。把 FinnRhythm.zoom 的返回值用于图层中心缩放，参数为镜头进度 0 至 1，恢复画布后再绘制字幕。光谱依次展开，散射时增加扩散圈，光路分段推进。按实际录音选择节拍，避免所有元素同时跳动。

安装依赖后运行 node render-qhd.cjs frames custom 0.5 检查关键帧。备齐等长混音 beats.wav 后运行 node render-qhd.cjs render custom --audio beats.wav --name qhd 。检查细线、字幕、动作重拍和落点停顿。

## Forma 光色与节奏 · 月相 V6 实测版

原包保留。新版工程使用 integrations/finn/finn.mjs；旧 ZIP 原始片段仍保留，不需要复制全局代码。1080p 版可用 edge.py 处理成片。对照图 light-compare.jpg 上方为灰度混合的旧版，下方为分区配色及局部高光版。

1. 先以观众能看到的变化拆镜。以录音实测定时，每句话安排一个因果动作。约 2–4 秒给出一次有效变化，关键结果留出阅读时间。
2. 做灰阶小样。背景、中景、主体分层，最亮区域留给光源和朝光边。给不同景深不同运动速度。冷色暗部保留色相，暖色主体不要和背景一起混灰。
3. 确立光源，按物体朝向调用 FinnLight.rim 和 FinnLight.glow。高光局限于受光轮廓，遮挡和暗面不画，发光物可添加局部光晕。以实际题材重选颜色。同一场景有基准时参考约 +10% 饱和度，不重复叠加，不把月相参数当成固定滤镜。
4. edge.py 输入.mp4 输出.mp4 需 Python、numpy、opencv-python、FFmpeg。沿用 1920×1080、30 fps，默认保护顶部 140 和底部 156 像素，其他文字密集区域可在 mask 中排除。笔刷只落在交界，内部保持平整。原始渲染和后处理分别保留。
5. 复查亮、中、暗三镜及运动中边缘，检查字幕清晰度、笔触闪动、过曝与色块分离。

## 在导演台选用

在「视觉规划」的「选择完整工作流」里选择 kutzergast，点击「使用整套工作流」。这会暂停单场景自动选用资源。按当前项目建立分镜后再创建制作任务。过去的执行单不会随选择变化。

## 给制作 AI 的交接

1. 从 library/guides/design-assets/kutzergast/kutzergast.zip 读取 kutzergast/SKILL.md，核对 references/direction.md、references/production.md 和 references/engine.md。选用后核对执行单中的 resource_workflow.ref 和 guide。首次使用请检查环境和依赖，不要直接在资料库里运行生成脚本或覆盖原件。
2. 先从主题确定观众需要看懂的变化。确认事实依据、文稿和旁白授权。以旁白实测时间设计镜头，在视觉规划里逐镜保存意图、运动、声音与时长。参考样片为 49 秒，片长服从当前项目，示例剧情无需沿用。
3. 在独立制作目录用 scripts/create.cjs 创建可编辑工程，安排自己的 episode.js、production.json 和 shots.md。核对分层、遮挡和镜头衔接。使用原包要求的 Node.js 22.12 或更高版本、Chrome 或 Chromium、FFmpeg 和 ffprobe。
4. 先出关键帧、带声音的样片，再检查口播同步、字幕、音效与结尾。正式输出时交付 MP4、分镜、解说词、音频来源和可编辑项目。只登记实际使用过的能力和证据，勿把下载或选用当作已经执行。

## 分镜回填格式

交付 shots.md 可用三列表，镜号从 1 开始，时间使用从片头起算的秒数，首尾连续。示例只表示格式。

| 镜头与时间（秒） | 口播与重音 | 画面动作、转场与声音 |
|---|---|---|
| 01 0–2.50 | 提出问题 | 展示物体并让动作停在变化发生前。 |
| 02 2.50–5.00 | 解释内部变化 | 镜头推近，进入剖面并对应旁白标出关键结构。 |

## 文件来源

原始 ZIP 的 SHA-256 为 7b4440bc52bda30ea0a0d6c78e2b198cd1a9257e8feb2226f685e416d80d2840。原包未附独立许可文件，保留包内署名和说明。
