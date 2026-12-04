# 五秒双工具镜头

导演台项目「多工具协同 · 轨道样片」使用同一个 1080p、30 fps、150 帧时间轴。Three.js 生成球体和光照的 PNG 序列，Remotion 按整数帧读取序列并合成字幕。Remotion 单独生成的 MP4 作为回退批次。

## 本机复现

在导演台根目录用 PowerShell 运行 `./scripts/dependencies.ps1 -Install -Scope Experiments` 安装锁定的可选渲染依赖，再执行以下命令。执行单需有一张 `orbit` 场景卡，冻结计划为 150 帧、30 fps，并按顺序包含 `protocol`、`baseline`、`three`、`assembly`、`review` 目标。首次验证对应历史执行单 #9。使用当前符合条件的执行单编号，每次渲染使用新的交付目录并追加批次。

```text
node experiments/dual-engine-shot/run-shot.mjs <执行单编号>
node experiments/dual-engine-shot/review-shot.mjs <执行单编号>
```

默认使用本机 Edge 和导演台已安装的 FFmpeg、FFprobe 二进制文件。浏览器位置来自 `integrations/67js/config.json`，也可通过 `DIRECTOR_RENDER_BROWSER` 为本次渲染指定绝对路径。Three.js 通过 Playwright 使用 SwiftShader。仅读取本地场景和版本锁中的 Three.js 模块。成片通过原生导演台审片页访问。

校验成片及其帧序列依赖的例子如下。

```powershell
node experiments/dual-engine-shot/run-shot.mjs --verify deliverables/orbit-run-9-82beb5ad/orbit-dual.json
```

## 证据和回退

每次完成后的目录含源场景、合成源码、依赖锁、PNG 序列、两份 MP4、关键帧和以下记录。

| 文件 | 内容 |
|---|---|
| `orbit-frames.json` | Three.js 制作方、帧区间、尺寸、帧文件哈希及来源依赖 |
| `orbit-baseline.json` 和 `orbit-dual.json` | 两版视频与各自依赖的 VisualArtifact v0.1 声明 |
| `decision.json` | 本镜头的候选、硬约束、选中方案及缺少帧序列时的回退检查 |
| `media-verification.json` | 完整解码、媒体属性、关键帧比对和抽帧 |
| `director-review.json` | 导演台真实审片窗的播放、定位和批注草稿检查 |

选择器首先要求一份通过媒体检查的单工具基线，然后核对三维序列是否满足冻结的帧区间和输出尺寸。输入无效时可在原审片窗切回基线。若合成失败，保留已验证基线、失败日志和历史批次。选型适用于本实验。质量分数留待实际评价，现阶段以可验证的硬约束和成功结果作为选择依据。

VisualArtifact v0.1 的本次实现覆盖不透明 PNG 序列和 H.264 MP4。校验器检查路径、文件存在、哈希、PNG 文件头与尺寸、序列连续性和主时间基准。合成选型与复查还会解码全部 150 张 PNG 并核对最低 alpha 为 255。对于 MP4，使用 FFprobe 核对实际帧数、帧率、时长、像素格式和 BT.709 元数据，导出和复检还会完整解码。PNG 色彩空间由固定的 Three.js sRGB 配置产生。

## 依赖来源

- Three.js 0.182.0 通过锁定的 npm 包安装，许可为 MIT。[r182 LICENSE](https://github.com/mrdoob/three.js/blob/r182/LICENSE)
- Remotion 4.0.543 通过锁定的 npm 包安装。本次用法是本机非商用评估和单镜头创作。[版本对应许可](https://github.com/remotion-dev/remotion/blob/v4.0.543/LICENSE.md)
- React、React DOM 及传递依赖写入锁文件，以安装包各自的 LICENSE 和声明为准。已用导演台自身的 Playwright 与现有 FFmpeg、FFprobe。实验源码为本次编写，未复制 Motion Harness 或 OpenDesign 的实现。

## 柔性动画配方与返工

导演台执行单 #10 采用相同的整数帧协议。进入项目后用 `context --run 10` 读取当前批次，批注返工时用 `getRunRevisionPlan` 读取要求版本和受影响场景。下面的命令从导演台根目录运行。

```powershell
node experiments/dual-engine-shot/flexible-motion/preview.mjs ribbon --settings ribbon.json
node experiments/dual-engine-shot/flexible-motion/render.mjs 10 --requirements 123:1 --settings ribbon.json
node experiments/dual-engine-shot/flexible-motion/review.mjs flexible-run-10-示例目录
```

`123:1` 表示批注编号和已读的要求版本，交付目录使用渲染命令实际返回的名称。`ribbon.json` 可为 `{"amplitude":0.68}`，表示摆幅乘以 0.68。其它可选参数为 `speed` 和 `twist`。正式渲染继承上一版未修改的参数，预览可传入完整参数以核对同一版本。

预览为单场 540p／3 秒 MP4，附代表关键帧。正式返工仅在丝带参数改动且上一批兼容时复用其它场景的 PNG，并抽样验证当前渲染与复用帧一致。改动共享源码时用 `--scene-source` 全量产帧，也可用 `--full-render` 对同一组配方参数做全量复核。Remotion 始终重新合成全片。每个正式批次保留新目录、范围、要求版本和检查结果。
