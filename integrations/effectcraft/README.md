# EffectCraft V1 可选合成适配器

保留原 EffectCraft 能力与官方引擎：<https://github.com/storytold/effectcraft/releases/tag/v0.27.0>。官方 **alpha v0.27.0** 在独立 Linux x86_64 云端实测，用户本机未实测。大二进制不入库。适配器使用已有 Node / Zod，未增加运行依赖；FFmpeg/ffprobe **仅作独立成片验收**，真正渲染与编码由官方 CLI 完成。

## 可选下载与本机探针

从官方 Release 选择与系统和架构相符的包，核对发布方 SHA256 后自行安装或解包。本版不会下载、安装或自动改 PATH。

Linux x86_64 官方 tar.gz 已实测 SHA256：`dc9374a70cc151a4a00ceea2dbfa0e90181c6fa89d74d111890794a62c0cb285`（116699556 bytes）。Windows 官方 portable zip/MSI 已存在但**未在用户 Windows 电脑实测**。环境变量 `FORMA_EFFECTCRAFT_BIN` 指向解包后的 `effectcraft-cli`/ `effectcraft-cli.exe` 绝对路径；未配置时从绝对 PATH 项查找。仅接受报告为 `0.27.0` 的 CLI，其他版本需重新验证。媒体验收沿用 Forma `DIRECTOR_FFMPEG`/`DIRECTOR_FFPROBE` 或既有本机媒体工具查找机制。

```sh
node integrations/effectcraft/cli.mjs probe
node integrations/effectcraft/cli.mjs render --input integrations/effectcraft/examples/signal-relay.json --output work/effectcraft-example --lottie
```

probe 只调用工具版本接口，JSON 的 ready=false/ reason 表示缺依赖，**不宣称已渲染**。render 成功才有 `receipt.json`；输出目录必须尚不存在。显式路径来自用户/调用方参数，不是计划字段。运行中的文件放在输出父目录内的临时目录，结束删除临时目录；如最终发布异常，可能保留未完成产物，看不到 receipt 即不能采用。不覆盖既有文件。不写 Forma 资料库。

## 计划格式与约束

`effectcraft-composition-plan` 是 schema 为 `forma-effectcraft-composition/v1` 的 JSON。可参考 examples/signal-relay.json。只支持：

- width 为偶数 64–1920，height 偶数 64–1080，fps 为 24/25/30，frames 为 2–300，像素帧积 ≤250,000,000。
- background `#RRGGBB`；layers 1–40 个，**从后到前**排列，id 唯一。图层类型 shape（rect、rounded、ellipse，明确尺寸、填充与可选描边）、text（≤160 字符的纯文本、合法字体家族名称，不接受文件路径）。
- position、scale、opacity、rotation；可选 keyframes（各轨第一枚必须为 frame 0，帧号严格递增、在画幅时间范围内，合计最多 400 关键帧）。坐标为画幅像素、正 x 向右正 y 向下，scale 为百分比，opacity 为 0–100，rotation 度数。使用原生默认关键帧插值。尺寸、颜色、坐标和效果取值有界。
- 可选 gaussianBlur 0–32。没有任意命令字段、脚本、表达式、输入原生工程、外部资源路径、复杂特效链、3D、音频。
- 计划经严格 schema 验证后，只生成白名单原生 CLI 命令并使用固定内部文件名、独立子进程（非 shell）。不会运行用户提供的原生项目或脚本。

## 实际产物与能力类型

- compose-native：接受 `effectcraft-composition-plan`，产出 `effectcraft-project`（composition.ecproj 可继续编辑）+ `mp4`（composition.mp4）+ `png`（preview.png）。原生工程实际重新打开，视频 H.264 无音轨，FFprobe 实解码帧数/尺寸/帧率/时长并经 FFmpeg 完整验收，另保存计划与内部命令证据。
- compose-lottie：同输入，显式 `--lottie` 输出 `lottie`（composition.lottie.json）。实际导出零警告后原生回读另存并渲染一帧；保留 roundtrip.ecproj 与 roundtrip.png 证据。**不宣称第三方浏览器/播放器一致**。
- receipt.json 记录原生 CLI 版本、真实渲染后端、尺寸、帧数、完整解码、计划 SHA256 与各文件 SHA256。

## 已验证边界

云端 v0.27.0 原 CLI 独立样片：24 层 960×540、24fps、4 秒/96 帧，原生软件 H.264 渲染 5.47 秒；视频脉冲三节点像素误差 <1px；同一时刻原生 PNG 重渲一致；Lottie 导出和原生回读零告警。

当前适配入口实测 sample：640×360、24fps、72 帧/3秒、H.264 独立完整解码，移动输出工程可重新打开、可选 Lottie 原生回读渲染零警告。source evidence 附 receipt（不提交本机二进制、大视频、个人素材）。适配仍为手动注册可选工具，用户本机状态由 probe 判断；不是整片自动渲染器。
