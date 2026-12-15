# kutzergast · Finn V6 科普动画工作流

这套 Canvas 2.5D 工程适合用旁白、剖面和运动解释科学问题。资料来自用户提供的 kutzergast.zip。海报取自包内 desk 示例第 2.8 秒。示例只作制作参考，新选题需重新创作画面、文稿和节奏。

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
