# 本地人形骨骼 · v0.2

这是能力中心的本机 CLI 能力，不是 Skill。从导演台仓库更新后，可直接使用下方命令。复用工作台已有 Node.js、Three.js、Vite 和 Playwright；不需拉任何新 npm 包，不用云端模型或 API。默认角色是《洞里有颗星》的原创积木矿工「矿芽」，骨架、网格和积木材质都打包在同一个 VRM 文件内，不用下载。日常播放和渲染不需要 Blender。

需要从角色、动作到成片的完整模板，使用[3D 方块人动画](snow-animation/README.md)。这仍是同一 VRM 能力，不另设登记、不影响能力 11、12。

## 使用

导演台运行后，在项目根目录执行登记命令。

```sh
node scripts/register-capabilities.mjs humanoid-rig-local
```

在「能力中心」搜索“本地人形骨骼”。它标记为“仅登记·手动调用”，不会在后台自动启用。以下功能可在导演台服务未开启时执行。更新旧版本时，重新登记可刷新能力说明。

```sh
node scripts/humanoid-rig.mjs preview
node scripts/humanoid-rig.mjs inspect
node scripts/humanoid-rig.mjs verify
node scripts/humanoid-rig.mjs bake --out pickup-pose.json
```

预览命令输出只监听 127.0.0.1 的地址。打开后可播放、拖动时间轴或按“检查接触”。自动检查和输出需要 Playwright 可用的 Chromium（Windows 默认本机 Edge，其他系统默认现有 Playwright Chromium；可用环境变量 `DIRECTOR_RIG_BROWSER` 指定已有的浏览器可执行文件）。退出预览用 Ctrl+C。

- `--model 文件.vrm`：可用已有的、资源全部嵌入的 VRM 1.0 替换默认方块人；先 inspect 看骨骼清单。首次使用新的体型建议先校对位置再 verify。默认配方不能保证适配任意比例。
- `--action 文件.json`：复制本目录 `action.json`，可改取、放、抬杯位置和握杯偏移，以及胸部局部坐标下的肘部弯曲方向。矿芽使用 `action-kuangya.json`，其他模型默认使用 `action.json`；配方中的道具坐标仍为场景单位。默认角色 +Y 向上、+Z 向前，左肘提示方向偏下微向外。省略上胸或胸骨时用近一级的躯干骨作为方向参考，不把缺失节点当成一根空骨。
- verify 检查实际蒙皮骨架的脚踝和手腕、杯子相对手腕的偏差，以及肘的位置和跳变。阈值针对本例的静止站姿取放，不适合抬手等其他动作。
- bake 仅在检查通过后产出带模型哈希、24 fps 的姿态序列，包含标准人形骨局部四元数 XYZW、髋部本地位置和杯子世界位置。不会覆盖已有文件。它不是通用 VRMA/FBX，也不等于 67js 已接入 VRM。
- `rig.mjs` 提供可复用的 `bindHumanoid`、`solveTwoBone`、`setWorldRotation`，场景动作与蒙皮读取分开。道具轨迹是同步的关键帧，不是手指抓握或物理碰撞。

本版验证了默认方块人的站姿左手取放。不宣称已支持走跑、全身重心求解、所有模型或影片自动投产。

走路摆臂可调用[专用解法与连续帧检查](走路摆臂.md)，不改变原取放动作。

## 自检

`node tests/humanoid-rig-smoke.mjs` 可重跑模型读取、姿态烘焙、故意外翻时拒绝写出、拒绝覆盖、播放与时间轴的验证。

## 上游来源

- `vendor/three-vrm.module.min.js`：发布包内未修改的压缩 ES 模块，原样取自 [pixiv/three-vrm 3.5.5](https://github.com/pixiv/three-vrm)，MIT，许可与版权见 `vendor/THREE-VRM-LICENSE.txt`。
- `models/kuangya-miner.vrm`：默认角色。从《洞里有颗星》的 Blender 角色源文件转换到标准人形骨架，原始几何统一缩放 0.77 倍，不按旧角色的宽高比例拉伸；沿用原始部件与关节比例，动作目标跟随矿芽体型单独调整。保留圆角头盔、五官、背包和塑料光泽。头灯镜片自发光，不包含原片的照明、矿洞、镐子或采矿动作；新场景的照明由场景设置。需重建 VRM 时，在 Blender 4.3.2 中加载原角色文件后运行 [build_miner.py](models/build_miner.py)。
