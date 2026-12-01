# 本地人形骨骼 · v0.1

这是能力中心的本机 CLI 能力，不是 Skill。从导演台仓库更新后，可直接使用下方命令。复用工作台已有 Node.js、Three.js、Vite 和 Playwright；不需拉任何新 npm 包，不用云端模型或 API。仓库只随附加载器源码与许可；不内置上游示例模型。使用自己的本地 VRM 不需要联网。

## 使用

导演台运行后，可双击 `登记骨骼能力.cmd`，或在项目根目录执行：

```sh
node scripts/register-capabilities.mjs humanoid-rig-local
```

在「能力中心」搜索“本地人形骨骼”。它标记为“仅登记·手动调用”，不会在后台自动启用。以下功能可在导演台服务未开启时执行。要运行默认示例，请先执行一次 `node scripts/humanoid-rig.mjs install-demo`，它只下载并校验示例人物。已下载离线能力包时，可改用 `node scripts/humanoid-rig.mjs install-demo --model 路径/Twist-Sample.vrm` 导入原样例，无需联网。两条路径都校验 SHA-256、不覆盖现有文件。已有其他 VRM 可直接加 `--model`，无需装示例。

```sh
node scripts/humanoid-rig.mjs preview
node scripts/humanoid-rig.mjs inspect
node scripts/humanoid-rig.mjs verify
node scripts/humanoid-rig.mjs bake --out pickup-pose.json
```

Windows 也可以双击 `启动骨骼预览.cmd`。预览命令输出只监听 127.0.0.1 的地址。打开后可播放、拖动时间轴或按“检查接触”。自动检查和输出需要 Playwright 可用的 Chromium（Windows 默认本机 Edge，其他系统默认现有 Playwright Chromium；可用环境变量 `DIRECTOR_RIG_BROWSER` 指定已有的浏览器可执行文件）。退出预览用 Ctrl+C。

- `--model 文件.vrm`：可用已有的、资源全部嵌入的 VRM 1.0 替换示例；先 inspect 看骨骼清单。首次使用新的体型建议先校对位置再 verify。示例配方不能保证适配任意比例。
- `--action 文件.json`：复制本目录 `action.json`，可改取、放、抬杯位置和握杯偏移，以及胸部局部坐标下的肘部弯曲方向。默认角色 +Y 向上、+Z 向前，左肘提示方向偏下微向外。省略上胸或胸骨时用近一级的躯干骨作为方向参考，不把缺失节点当成一根空骨。
- verify 检查实际蒙皮骨架的脚踝和手腕、杯子相对手腕的偏差，以及肘的位置和跳变。阈值针对本例的静止站姿取放，不适合抬手等其他动作。
- bake 仅在检查通过后产出带模型哈希、24 fps 的姿态序列，包含标准人形骨局部四元数 XYZW、髋部本地位置和杯子世界位置。不会覆盖已有文件。它不是通用 VRMA/FBX，也不等于 67js 已接入 VRM。
- `rig.mjs` 提供可复用的 `bindHumanoid`、`solveTwoBone`、`setWorldRotation`，场景动作与蒙皮读取分开。道具轨迹是同步的关键帧，不是手指抓握或物理碰撞。

本首版仅验证一个蒙皮模型的站姿左手取放。不宣称已支持走跑、全身重心求解、所有模型或影片自动投产。

## 自检

`node tests/humanoid-rig-smoke.mjs` 可重跑模型读取、姿态烘焙、故意外翻时拒绝写出、拒绝覆盖、播放与时间轴的验证。

## 上游来源

- `vendor/three-vrm.module.min.js`：发布包内未修改的压缩 ES 模块，原样取自 [pixiv/three-vrm 3.5.5](https://github.com/pixiv/three-vrm)，MIT，许可与版权见 `vendor/THREE-VRM-LICENSE.txt`。
- `examples/Twist-Sample.vrm`：[VRM Consortium 的 Twist 示例模型](https://github.com/vrm-c/vrm-specification/tree/master/samples/VRM1_Constraint_Twist_Sample)，模型数据 © 2022 pixiv Inc.，沿用其嵌入的 [VRM Public License 1.0](https://vrm.dev/en/licenses/1.0/) 和许可设置，不属于导演台原创设计资源。SHA-256: `12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2`。无需此角色时可删除该示例并用自己的模型文件。
