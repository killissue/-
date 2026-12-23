# Finn 光色 / 节奏及独立 QHD 渲染
来源：用户提供的 kutzergast.zip 及 finn-light.zip（保留原作者署名；原包未附独立许可）。原档案不改写。模块适配保持 Finn 的轻量公式，不作为全局风格，不自动执行导出。

## 无额外依赖的独立模块
```js
import { FinnLight, FinnRhythm } from './finn.mjs';
const {travel,pulse}=FinnRhythm.beat(localSeconds,120);
const scale=FinnRhythm.zoom(shotProgress);
FinnLight.rim(ctx,300,160,52,-2.6,-0.7,3,'#E2F4FF');
FinnLight.glow(ctx,300,160,60,'#71D5FF55');
```
- rim(ctx,x,y,r,startAngle,endAngle,width,color): Canvas 2D context、中心、正半径、弧度、正线宽、Canvas 颜色；只画受光侧。
- glow(ctx,x,y,r,color): 正半径，颜色 #RRGGBB 或 #RRGGBBAA，径向亮度从该色到透明。
- beat(seconds,bpm=120): 秒数与正 BPM；travel 是节奏缓动后的秒数，pulse 范围 (0,1]。不是音频实测分析。zoom(progress) 的进度夹至 [0,1]，返回缩放倍数；不依赖旧包 S()，参数不强制作用到字幕。
- 同一帧重复取样一致，保存/恢复 Canvas 样式和变换；不自动做遮挡、PBR 或输出视频。

## QHD 工程（可选）
1. 在 Forma 根目录运行 `node integrations/finn/cli.mjs doctor`。检查两个源包真实 SHA-256、Node >=22.12、实际 Chrome/Chromium 启动器及 FFmpeg/ffprobe；未准备项目时，不会认为依赖已安装。archive_ready 是源包可用于创建，ready 是已准备工程和运行环境；可选 edge1080 的 Python/Opencv 状态单列，不阻塞 QHD。
2. `node integrations/finn/cli.mjs prepare /path/to/new-shot`（可附 `--install`，只在新工程执行锁定依赖的 npm ci --ignore-scripts）。绝不覆盖或在资料库里运行工程。已缺包时根据报告从同一 Git 提交恢复正版 ZIP；在确认 HEAD 中包含这些文件且本地文件确实缺失时，可用 git restore --source=HEAD -- library/guides/design-assets/kutzergast/kutzergast.zip library/guides/design-assets/kutzergast/finn-light.zip（不要覆盖仍需保留的本地修改）；不要把目录/guide 当作已可用渲染器。
3. 在新工程执行 `npm ci --ignore-scripts`（如未安装），再从 Forma 根运行 `node integrations/finn/cli.mjs doctor /path/to/new-shot`。使用真实浏览器可执行文件设置 CHROME。只有隔离测试环境确实无法启用沙箱时才显式设置 FINN_ISOLATED_NO_SANDBOX=1；不要用它运行不可信的网页或脚本。
4. 在工程内改自己的 episode.js，QHD 渲染器已显式加载独立 Finn 模块并给旧式 episode.js 提供 FinnLight/FinnRhythm 兼容对象，不必再粘贴 zip 里的旧版全局代码。
5. `node render-qhd.cjs check custom`，`node render-qhd.cjs frames custom 0.5`（真正 2560×1440 静帧），`node render-qhd.cjs proof custom --from 0 --to 2 --audio none --name trial`（960×540 试演）。最终 `node render-qhd.cjs render custom --from 0 --to 2 --audio beats.wav --name qhd`，音轨须匹配完整 custom 项目时长；输出 2560×1440/30 fps，帧数、音轨时长检查。
6. 1080p 专用 edge.py 保留为可选文件，需要 Python numpy/opencv-python/FFmpeg；QHD 不用它。预检仅说明依赖和源包，实际出片成功才算运行验证。

原版 reference guide：library/guides/design-assets/kutzergast/guide.md。不要将本模块的调用或当前本机成功渲染说成工作台自动生成画面。
