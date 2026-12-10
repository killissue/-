# 3D 方块人动画

完整的本地动画包，基于同目录上一级的 VRM 能力。不替换**骨骼动画（能力 11，公共小人）**或**纸片动画（能力 12，纸面与舞台）**。

## 包里有什么

- **角色**：默认使用原创积木矿工 [矿芽 VRM](../models/kuangya-miner.vrm)。骨架、网格和材质内嵌。
- **动作**：沿用 [双骨骼解算](../rig.mjs)。样例先站稳，再用左手接雪；雪花的下尖对掌面，角色和接触点不依赖镜头。
- **成片模板**：[雪景源码](film.mjs)包含木屋、树林、三段运镜、落雪和片尾；[声轨源码](audio.py)生成风声、音乐和接雪铃音。[配方](preset.json)可改标题、主灯颜色和角色。
- **验收**：601 个时间点验证站稳、手可达和接雪间距；可输出代表帧供人工看片。渲染只写新文件，并完整解码后才交付。

走路镜头用[走路摆臂](../走路摆臂.md)，内含逐帧弯向检查；接雪仍使用原动作。

## 使用

在导演台仓库根目录执行（使用仓库现有依赖）：

```sh
node integrations/humanoid-rig/snow-animation/run.mjs preview
node integrations/humanoid-rig/snow-animation/run.mjs verify --frames-dir block-qa
node integrations/humanoid-rig/snow-animation/run.mjs render --out snow-block.mp4
```

预览只监听本机且不含声音；支持播放、暂停和拖时间轴。要改标题和主灯，复制配方后传 `--preset 新文件.json`，不覆盖原样例。新配方选 `"character": "kuangya"` 使用矿芽；已有配方如果没有 `character`，会使用当前内置的矿芽。新动作先改 `film.mjs` 中的 `apply`，新镜头改 `cameraAt`；不要用改机位去修脚滑或手穿帮。

自动验收和导出需要已有 Chromium（Windows 默认 Edge，也可设 `DIRECTOR_RIG_BROWSER`）。导出还需 PATH 中的 FFmpeg；默认音轨需 Python 3、NumPy 和 SciPy，或用 `--audio 现有音频文件` 替换。中文片名建议安装思源宋体 / Noto Serif CJK SC。导出规格为 15 秒、720×1280、24 fps。

站姿接雪是已验证的可重跑范例，不包含通用走跑、自动碰撞、任意人物重定向或工作台内一键调用。署名与许可见[骨骼包说明](../README.md)；模型内含 VRM 许可元数据，three-vrm 的 MIT 许可随源码保留。
