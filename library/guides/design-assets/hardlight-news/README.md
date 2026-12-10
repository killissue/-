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

## 照片背景模式（0.4）

在林岚或周衡预览中展开「照片背景模式」，选择新闻相关照片，填标题、说明和来源；调焦点保住主体，再点「应用满幅照片」。照片是整张画布的底层，主播和文字在同一照片上；文字只加局部柔影，不生成独立图片区、横线或实色底板。

- 保存 PNG 或导出含照片的 `hardlight-photo/1` JSON，之后可以离线重新导入或走原来的 `render` 命令。单镜为 720×1280、8 秒，无声；多条新闻各自做镜头，配音和拼接仍走导演台原流程。
- 渲染前按照片不透明像素、主播最大占位和文字实际遮罩计算每帧净照片下限，低于 40% 即拒绝。40% 不是给照片另划一块区域。把正式截图缩到手机大小检查：主体没有被裁掉、文字可读、背景没有看起来被切成几块。
- JPG、PNG、WebP（≤2.8 MB）；嵌入 JSON 的照片随文件分发，分享前确认素材许可。来源栏可标「资料图」「示意图」，不把旧照片冒充新闻现场。

```sh
node library/guides/design-assets/hardlight-news/verify-photo.mjs
node library/guides/design-assets/hardlight-news/render.mjs render deliverables/photo-news.mp4 ./hardlight-scene.json
```

## 新闻发布检查

- **先看懂新闻。** 底片铺满画面，不留工作台角标。主播无框叠在左下，标题、字幕和来源向右避让；用手机大小检查第一眼看到的是新闻，人物不遮主体，文字可读。旧文字应从底片移除，不靠人物遮盖。
- **分清素材和时态。** 资料图、示意图和现场画面明确标记；已发生与计划中的消息分开表述。配音从外部导入，按实际旁白对齐字幕和切点；本能力不负责生成声音或自动对口型。
- **只修有问题的镜头。** 优先取同一项目帧对照前后，再检查实际帧率、帧数和音画同步。交付前完整解码；静帧通过不等于全片通过。
