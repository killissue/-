# 视频特效管线 — 图集、着色器、深度/HDR 与冲击后期

改编自 threejs-aaa-vfx-builder 的 vfx-shaders-and-textures.md 与 vfx-architecture.md 管线部分（MIT，Majid Manzarpour）。目标运行时 three ^0.184（`three/addons/*`），逐帧捕获渲染。

## 1. NaN 安全四条（所有自定义着色器强制）

HalfFloat 合成器＋泛光下，**一个 NaN/Inf 片元会沿高斯模糊链扩散、糊黑整屏**，且离线渲染里表现为偶发黑帧，极难排查：

1. 每个 `pow()` 都保护：GLSL ES 3.0 里 `x<0`（或 `x==0 且 y<=0`）时 `pow` 未定义，连 `pow(x, 2.0)` 在 Metal/ANGLE 上都不行。平方写 `x*x`，分数幂写 `pow(max(0.0001, x), y)`。
2. 每个 `normalize()` 防零向量：`normalize(v + vec3(1e-5))` 或先判 `length(v) > 1e-4`。
3. 每个除法分母加下限 `max(denom, 1e-4)`；`smoothstep(e0, e1, x)` 保证 `e0 < e1`。
4. HDR 输出峰值钳在 4.0–6.0，泛光晕保持锐利，不炸成白色矩形。

## 2. 程序化图集（烘焙一次，全片共用）

四张紧凑无缝纹理，启动时烘焙，零素材成本（合计 <1.5 MB 显存）：

| 纹理 | 分辨率 | 通道 | 用途 |
| --- | --- | --- | --- |
| 四通道噪声图集（RepeatWrapping） | 320×320 | R 域扭曲 FBM／G 4:1 笔触条纹／B 8:1 书法碎纹／A Voronoi 焦散脊 | 漩涡、缎带、穹顶、等离子溶解、裂纹、护盾 |
| 二维 curl 流图（RepeatWrapping） | 256×256 | RG 无散速度场／B curl 强度／A 细涡标量 | 双相平流出有机流体/烟火运动，无刚性滚动、无循环跳变 |
| 风格化烟团（ClampToEdge） | 256×256 | R 顶光阴影／G 粗 FBM／B 细侵蚀罩／A 柔轮廓 | 尘爆、爆炸、蒸汽、冲击波云 |
| 四角星光（ClampToEdge） | 128×128 | RGBA 白炽核＋凹四角针＋径向衰减 | 火花、余烬、霜粒、命中闪光，消灭方形点精灵穿帮 |

无缝保证：值噪声的晶格坐标在每个倍频程按周期取模（`((fx % px) + px) % px`，px/py 逐级翻倍），保证 U/V 全域无缝平铺——极坐标环、圆柱、穹顶上才不露接缝。

## 3. 核心 GLSL 构件

### A. 深度柔化＋接触发光边（DEPTH_FADE_GLSL）

采样不透明预通道深度图，一举两用：烟/光束贴地处柔化淡出；护盾/穹顶切入地面或角色处画发光接触边。

```glsl
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uCameraNear;
uniform float uCameraFar;
uniform float uHasDepth;

float linearizeSceneDepth(float z) {
  float ndc = z * 2.0 - 1.0;
  return (2.0 * uCameraNear * uCameraFar) /
         max(0.0001, uCameraFar + uCameraNear - ndc * (uCameraFar - uCameraNear));
}

float getSceneDepthDiff() {
  if (uHasDepth < 0.5) return 99.0; // 深度通道关闭时的优雅降级
  vec2 suv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
  float sceneZ = linearizeSceneDepth(texture2D(tDepth, suv).r);
  float fragZ  = linearizeSceneDepth(gl_FragCoord.z);
  return max(0.0, sceneZ - fragZ);
}

// 用法 1 — 烟/面片贴固体表面柔化：
// float softFade = smoothstep(0.0, 0.85, getSceneDepthDiff());
// alpha *= softFade;

// 用法 2 — 护盾/穹顶接触发光边：
// float depthDiff = getSceneDepthDiff();
// float contactRim = (1.0 - smoothstep(0.0, 0.55, depthDiff)) * step(0.5, uHasDepth);
// col += uHotColor * contactRim * 2.2;
```

### B. 双相 curl 流图平流（零循环跳变）

沿 curl 速度场平流噪声 UV，双半周期相位交叉淡化，畸变永不无限拉伸、永不在重置点跳变：

```glsl
vec2 flowVec = (texture2D(uFlow, flowUV).rg * 2.0 - 1.0) * uFlowStrength;
float fTime = uTime * 0.65;
float p0 = fract(fTime);
float p1 = fract(fTime + 0.5);
float blend = abs(p0 * 2.0 - 1.0);
vec4 advected = mix(
  texture2D(uNoise, baseUV + flowVec * p0),
  texture2D(uNoise, baseUV + flowVec * p1),
  blend
);
```

### C. 四阶色彩斜坡＋热溶解侵蚀

禁止单色发光。归一化能量 0→1 映射为：暗衬底→饱和主体→明亮内层→白炽 HDR 热核；溶解阈值处推一条锐利热边：

```glsl
float mask = smoothstep(uDissolve, uDissolve + 0.14, energySample);
float erodeEdge = smoothstep(uDissolve, uDissolve + 0.04, energySample) *
                  (1.0 - smoothstep(uDissolve + 0.04, uDissolve + 0.16, energySample));

vec3 col = mix(uColorOuter, uColorMid, smoothstep(0.15, 0.52, energySample));
col = mix(col, uColorInner, smoothstep(0.52, 0.82, energySample));
col = mix(col, uColorHot * uHdrBoost, smoothstep(0.82, 0.98, energySample));
col += uColorHot * erodeEdge * uHdrBoost * 0.9; // 溶解前沿的燃烧边
```

### D. SDF 法阵/瞄准环（零贴图）

单张朝相机或贴地四边形上用有符号距离场画锐利的圆、六角环、齿轮刻度、符文、波形、虚空日冕、90° 科技瞄准框：

```glsl
float sdPolygon(vec2 p, float r, float n) {
  float a = atan(p.y, p.x);
  float seg = 6.2831853 / n;
  return cos(floor(0.5 + a / seg) * seg - a) * length(p) - r;
}

// 任意 SDF 距离 d → 锐利抗锯齿发光线：
float glowLine(float d, float sharpness) {
  float x = d * sharpness;
  return exp(-(x * x));
}
```

注意用 `x*x` 而非 `pow(abs(d), 2.0)`——更快且免疫 pow NaN。

## 4. 统一光学后期 ImpactPostPass

全部全屏光学事件合并成**一个** ShaderPass，放在 OutputPass 之后；全部 uniform ≤0.001 时走休眠快路径，平静镜头近零成本：

| 模式 | 驱动 uniform | 用途 | 数学核心 |
| --- | --- | --- | --- |
| 径向冲击波折射 | uShockwaveProgress(0→1)、uShockwaveStrength、uTargetUV | 爆炸、砸地、音爆 | 扩张高斯环带偏移径向 UV＋短暂色边 |
| 局部热浪 | uHeatHaze、uTargetUV、uTime | 熔岩、喷口、火区 | 径向高斯罩调制上升正弦 UV 微漾 |
| 球面气泡折射 | uBubbleDistort、uBubbleRadius、uTargetUV | 力场、静滞穹顶、水/冰盾 | 正弦平方径向透镜剖面，边缘内收背景 UV |
| 引力透镜 | uBlackHoleMass、uBlackHoleRadius、uTargetUV | 黑洞、虚空内爆 | 史瓦西半径外反距离偏折＋纯黑视界＋亮光子环 |
| 冲击帧（1–3 帧） | uImpactFrame(0→1)、uImpactMode(0..4)、uImpactAngle | 大招命中、终结、转折点 | 高对比单色/双色调反转＋径向速度线＋模式母题（斩切/碎冰/电压故障/日冕/齿轮盘） |

锚点投影：每帧渲染前把世界锚点投影到 `uTargetUV`（`projTmp.copy(anchor).project(camera)` 后映射到 0..1）；锚点在相机背后（`projTmp.z > 1`）时钳制或淡出强度，防屏外爆炸翻转 UV。交付注意：冲击帧总时长 ≤3 帧、全片避免每秒 >3 次全屏闪烁（光敏安全），需要弱化时降为色洗。

## 5. 捕获接线（两遍深度＋HDR 合成）

单遍 `EffectComposer` 有两个致命伤：默认 8-bit 目标在泛光前钳死 HDR；透明网格读不到场景深度、与地面角色硬切。解法是场景分两组＋深度预通道：

- `opaqueGroup`：地形、建筑、角色、道具——写深度的全部。
- `vfxRootGroup`：透明特效、烟、穹顶、缎带、光束、粒子——读 `tDepth` 的全部。
- **关键规则**：渲深度预通道时 `vfxRootGroup.visible = false`，渲完恢复；否则采样 tDepth 的同时往 depthTarget 里写，触发 WebGL 反馈回路黑屏。

完整接线（含深度目标、HalfFloat MSAA 合成器、选择性泛光、ImpactPostPass 与逐帧捕获顺序）见 `assets/capture-pipeline.ts`。与游戏版的区别只有驱动方式：不用 RAF 实时循环，而是捕获器对每帧调用 `captureFrame(t)`——先让全部特效 `evaluateAt(t)`，再走预通道＋合成器。阴影用 `THREE.PCFShadowMap`（r184 起 PCFSoftShadowMap 已弃用）。

## 6. 质量分档（替代移动端分级）

> 本表仅适用于路线 A（three.js 舞台）。路线 B（含同舞台分层绘制形态）无深度预通道与 MSAA 概念，分档只看捕获分辨率与近似档，见 §7。

| 档 | DPR | 深度预通道 | MSAA | 泛光 | ImpactPostPass |
| --- | --- | --- | --- | --- | --- |
| 成片 | 1.0（按成片分辨率） | 开（uHasDepth=1） | 4 | 开（阈值 1.06） | 全开 |
| 预览 | 0.5 线性 | 关（uHasDepth=0） | 0 | 开（低分辨率） | 仅冲击波/色洗 |
| 应急直出 | 0.5 | 关 | 0 | 关（renderer 直渲） | 跳过（ffmpeg 色闪近似） |

## 7. 路线 B 的 ffmpeg 近似（Canvas 片/无 three.js 时）

没有 three.js 舞台时，特效分两类处理：**图形类**（法阵、缎带、火花）在 Canvas 里按同一五拍与色彩斜坡逐帧画（evaluateAt 纯函数与统一时钟天然契合）；**光学类**用 ffmpeg 近似——泛光用 `gblur` 分离高光后 screen 叠加，冲击帧用 1–3 帧反色/色调帧插入，冲击波无真实折射、可用径向缩放的短序列模拟。近似档必须在交付说明里注明，不得冒充管线版效果。

**同舞台变体（2026-12-01 实片验证）**：图形类与光学类也可全部在 Canvas 内完成、与人物同遍捕获——泛光＝径向渐变光晕＋shadowBlur 分层描边，冲击波＝四阶斜坡多层描边扩散环＋径向速度线，冲击帧＝2 帧全屏近白绿闪（绘于场景之上、字幕之下）。此变体省去 ffmpeg 二次合成与 alpha 对位，锚点可直接取骨骼 FK 像素位；实测注意：大半径圆环的 shadowBlur 在软件光栅（SwiftShader）下是主要帧速成本，扩散环宜用多层描边替代大 blur。
