# V1 入口验收记录 · 2026-12-27

平台：隔离 Linux x86_64；官方 EffectCraft CLI 0.27.0，原生软件渲染后端；FFmpeg/ffprobe 只用于独立解码验收。

实际命令是 `node integrations/effectcraft/cli.mjs render --input integrations/effectcraft/examples/signal-relay.json --output work/capability-audit/effectcraft/v1-adapter-proof --lottie`，设置 FORMA_EFFECTCRAFT_BIN 为临时解包的官方 CLI。产物和摘要见同目录 `verification-receipt.json`（由适配器真正输出，媒体和二进制未入库）。

完整 640×360 / 24fps / 72帧 / 3秒 H.264 文件实际独立解码；从视频 RGB 画面取固定中央区域，测得金色脉冲像素中心：

|帧|x（像素）|y（像素）|
|---:|---:|---:|
|0|143.5|191.5|
|18|209.5|191.5|
|36|319.5|191.5|
|47|396.5|191.5|
|71|495.5|191.5|

三处明确接触点目标 x=144、320、496，分别绝对误差0.5px（RGB 像素中心定义）；证明产生真实运动，而非静态假输出。原生预览与由自身导出 Lottie 回读后的第36帧实际 PNG（RGB）平均绝对差 **0.008568/255**。导出/导入 warnings=[]。第三方 Lottie 播放器未验证。

测试：`FORMA_EFFECTCRAFT_BIN=<实际CLI> bun test tests/effectcraft-adapter.test.ts` 为 4 通过 / 0 失败 / 51 断言，包括真实渲染、回读、解码、哈希证据和负例；默认无 CLI 环境跳过实际原生执行用例，不伪造成功。
