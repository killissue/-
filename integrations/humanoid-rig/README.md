# 本地人形骨骼 · v0.3

这是能力中心的本机 CLI 能力，不是 Skill。从导演台仓库更新后，可直接使用下方命令。复用工作台已有 Node.js、Three.js、Vite 和 Playwright；不需拉任何新 npm 包，不用云端模型或 API。默认角色是内置的《雨还没停》风格原创像素方块人，不用下载。三个资源（骨架、网格和像素纹理）都在同一个 VRM 文件内。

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
- `--action 文件.json`：复制本目录 `action.json`，可改取、放、抬杯位置和握杯偏移，以及胸部局部坐标下的肘部弯曲方向。默认角色 +Y 向上、+Z 向前，左肘提示方向偏下微向外。省略上胸或胸骨时用近一级的躯干骨作为方向参考，不把缺失节点当成一根空骨。
- 默认 v2 把「杯子在哪里」和「谁决定杯子的位置」分开：伸手前由桌面支撑，握住后由左手三维姿态和固定的手部局部握点决定，放回后转回桌面支撑。引导轨迹只用于求手的位置，不直接拖着杯子走。动作状态不会随相机切换。
- v2 的 `liftYawDeg`（−30 到 30）让手腕抬起时转动，杯子随手转动并在放回前复正。旧 v1 配方和旧版姿态输出仍兼容。
- verify 检查 501 个姿态的脚锚、手腕、肘部，以及 v2 的支撑相位、桌面高度、握持和交接连续性。位置检查容差 2 mm；交接旋转容差 0.01 弧度。阈值是本动作的验收标准，不是任意姿势的通用标准。
- bake 仅在检查通过后产出带模型哈希、24 fps 的姿态序列，包含标准人形骨局部四元数 XYZW、髋部本地位置和杯子世界位置。v2 还记杯子世界旋转、当前支撑者、换手时刻、桌面高度和脚锚。不会覆盖已有文件。它不是通用 VRMA/FBX，也不等于 67js 已接入 VRM。
- `rig.mjs` 提供可复用的 `bindHumanoid`、`solveTwoBone`、`setWorldRotation`，场景动作与蒙皮读取分开。握持是锚点约束，不是手指碰撞或力学模拟。角色和桌子的前后遮挡由三维渲染深度决定；调试肘标始终显示，不应用来判断原画遮挡。

本版验证了默认方块人的站姿左手取放。不宣称已支持走跑、全身重心求解、网格碰撞、通用动作编排、所有模型或影片自动投产。

## 自检

`node tests/humanoid-rig-smoke.mjs` 可重跑模型读取、姿态烘焙、故意外翻时拒绝写出、拒绝覆盖、播放与时间轴的验证。

## 上游来源

- `vendor/three-vrm.module.min.js`：发布包内未修改的压缩 ES 模块，原样取自 [pixiv/three-vrm 3.5.5](https://github.com/pixiv/three-vrm)，MIT，许可与版权见 `vendor/THREE-VRM-LICENSE.txt`。
- `models/rainlight-block.vrm`：导演台自行制作的方块网格、骨架与像素纹理，内置 VRM Public License 1.0 元数据。不使用游戏原版皮肤或 pixiv 示例网格。可用 Python 3 运行同目录 `build_block.py` 重建，无第三方 Python 依赖。
