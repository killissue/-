# 硬边投光｜新闻主播动画

这是导演台本地动画能力，不是 Skill。沿用 Hardlight v0.3 的画法和逐帧引擎，主播为独立创作，不复用早先双人插画的角色路径、护目镜或手持设备。

- **林岚｜日间快讯**：墨绿短发、象牙白西装、珊瑚色耳钉。用纸页抬起和低幅转头带节奏。
- **周衡｜深度解读**：推剪短发、岩蓝西装、琥珀领巾。用点头和伸手强调段落。
- 两人各有头部、眼睛/眨眼、嘴形、服装和动作图层。对话预设包含圆唇、扁口、闭嘴、听者反应和停顿。嘴形按示例时间轴编排，不会自动识别新录音。

## 使用

1. 工作台「能力登记」里搜索 **硬边投光**，打开双主播动画预览；也可直接双击本目录下的 `index.html`。
2. 选择双人或单人，再拖动时间轴。关掉投光可核对不受光的角色形状；默认无声。选择「表情与对话 · 15 秒」后可导入配套音轨，预览以音频时间为准；音轨是独立文件，不随仓库分发。
3. 用「导出场景」得到 `hardlight/1` JSON；可编辑场景后重新导入。画面素材来自 `src/scene.js`；输出引擎在 `src/engine.js`，不改工作台的基础渲染器。

命令在仓库根目录运行。仓库已有 Playwright；渲染机需要 Chromium（可以通过 `CHROMIUM_PATH` 指定）和 FFmpeg。

```sh
node library/guides/design-assets/hardlight-news/render.mjs verify
node library/guides/design-assets/hardlight-news/render.mjs render deliverables/news-hosts.mp4 both
node library/guides/design-assets/hardlight-news/render.mjs render deliverables/linlan.mp4 linlan
node library/guides/design-assets/hardlight-news/render.mjs render deliverables/zhouheng.mp4 zhouheng
node library/guides/design-assets/hardlight-news/render.mjs render deliverables/dialogue-silent.mp4 dialogue
node library/guides/design-assets/hardlight-news/render.mjs render deliverables/custom.mp4 ./scene.json
```

脚本拒绝覆盖已有文件。没有 Chromium 或 FFmpeg 时，HTML 预览和 PNG 单帧导出仍可以在系统浏览器运行。公开制作任务时需要另录／导入配音与自动字幕；此包没有这些功能。

## 场景约定

`type: group` 包住随同移动的物件，`shape` 为可编辑 SVG path，`light` 为可独立开关的光层。接收者的 `mask` 限定受光区域；跨层光可通过 `bind.from` / `bind.to` 指向图层的命名 `anchors`。用 `getLightBinding(frame,id)` 或 `getAnchor(frame,layer,anchor)` 对照实际坐标，不给每个镜头重新写死光束位置。

生产验收：先用正式机位看 2–3 秒；再核对实际解码帧数、角色和道具可辨性、关光前后遮罩边缘与灯口是否越界。

## 全屏新闻制作

使用前读 [新闻播报制作标准](制作标准.md)。角色、示例动作、透明前景出口和 9:16 默认摆位属于同一能力包；它不是另一个 Skill。

```sh
node library/guides/design-assets/hardlight-news/render.mjs foreground linlan.mov linlan
node library/guides/design-assets/hardlight-news/compose-news.mjs base.mp4 linlan.mov final.mp4 caption-right.mov
```

默认人物导出为 8 秒／30 帧每秒的动作示例。正式制作时传入专用前景场景 JSON（只包含人物层）以锁定项目长度和动作。底片、角色与可选的右侧字幕轨须帧数和帧率相同；字幕轨是透明 MOV，文字需已在其画面内排版。没有字幕轨时省略该参数；用 `-` 跳过字幕再传自定义布局。输出保留底片音轨，不装配音依赖。
