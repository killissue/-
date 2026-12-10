# 纸片动画 · 围巾跟随（可选试用）

配套验证沿用「冬日集市街口」底板和「推车师傅」原版动作卡、脚底与投影锚点。两版共用原画与贴图；A 固定在肩上，B 只替换外尾的顶点烘焙结果。不改变旧资源，不引入新的运行时依赖。此包不负责角色走路，也不是通用软体／蒙皮引擎。

## 接入

```js
import { bakePaperScarf, auditRibbon } from "./paper-scarf.mjs";
const rigid = bakePaperScarf(bodyXInCardPixels, { fps: 24, deform: false });
const frames = bakePaperScarf(bodyXInCardPixels, { fps: 24 }); // 制作阶段计算一次
const evidence = auditRibbon(frames, rigid[0]);
// 渲染：直接取 frames[n].edges；把相同静态贴图按条带 UV 绘到底纸上。
```

- 输入每帧的相对水平位移，用原卡像素单位；例如舞台位移 156.6 px、角色缩放 0.87，对应输入 180 卡像素。预留停稳段。仅支持能整除 120 的整数帧率；不要误把毫秒或归一化坐标当成像素。
- 根部和下一节固定。先绘投影，再绘肩后外尾，再绘原人物卡，最后绘前领与结。前领不是模拟的一部分。贴图根据顶点条带做 UV 绑定，纸纹不能随屏幕漂移。
- 复用到别的身材或翻面时先重定根部、肩后方向及遮挡；当前参数只验证正面的市场角色与测试所用的水平位移，不保证跑动、翻身、强风或通用碰撞。审计失败或缺遮挡证据用原 A，不强行出片。
- 独立检查：`node --test paper-scarf.test.mjs`。
