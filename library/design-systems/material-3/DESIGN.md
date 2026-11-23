# Design System — Material Design 3（Google 官方）

> Category: Google 官方
> 来源：Google Material Design 3 官方规范（m3.material.io）与官方仓库 material-foundation/material-color-utilities、material-components/material-web。本文件是按 OpenDesign 九节格式整理的摘要契约，数值为 M3 基线方案（baseline）；许可证 Apache-2.0（见同目录 LICENSE，为配色库许可证文本；Material Web 同为 Apache-2.0）。品牌标识（Google/Material 标志）不在可用范围。

## 1. Visual Theme & Atmosphere

- Material You：以用户/品牌种子色驱动的动态配色（dynamic color），界面随种子色生成整套 tonal 色板与明暗方案。
- 基线种子色：#6750A4（紫）。未指定品牌色时用基线方案，不得自创近似值替代官方基线。
- 语气：功能优先、状态明确、对比如达标（配色由算法保证对比度，不靠肉眼调）。

## 2. Color

颜色以「角色（color roles）」引用，不直接写裸 hex 到组件上。基线浅色方案（light）：

- Primary #6750A4 / On Primary #FFFFFF / Primary Container #EADDFF / On Primary Container #21005D
- Secondary #625B71 / On Secondary #FFFFFF / Secondary Container #E8DEF8 / On Secondary Container #1D192B
- Tertiary #7D5260 / On Tertiary #FFFFFF / Tertiary Container #FFD8E4 / On Tertiary Container #31111D
- Error #B3261E / On Error #FFFFFF / Error Container #F9DEDC / On Error Container #410E0B
- Surface #FEF7FF / On Surface #1D1B20 / Surface Variant #E7E0EC / On Surface Variant #49454F
- Outline #79747E / Outline Variant #CAC4D0

基线深色方案（dark）：

- Primary #D0BCFF / On Primary #381E72 / Primary Container #4F378B / On Primary Container #EADDFF
- Secondary #CCC2DC / On Secondary #332D41 / Secondary Container #4A4458 / On Secondary Container #E8DEF8
- Tertiary #EFB8C8 / On Tertiary #633B48 / Tertiary Container #7D5260 / On Tertiary Container #FFD8E4
- Error #F2B8B5 / On Error #601410 / Error Container #8C1D18 / On Error Container #F9DEDC
- Surface #141218 / On Surface #E6E0E9 / Surface Variant #49454F / On Surface Variant #CAC4D0
- Outline #938F99 / Outline Variant #49454F

换种子色时整套数值由配色算法（HCT 色彩空间）重新生成，角色对应关系不变；生成值以 design-tokens.json 与算法输出为准。

## 3. Typography

- 基线字体：Roboto（品牌字体可替换，字阶不变）。
- 字阶（size/line-height，sp）：Display 57/64、45/52、36/44；Headline 32/40、28/36、24/32；Title 22/28、16/24、14/20；Body 16/24、14/20、12/16；Label 14/20、12/16、11/16。
- 每个角色另有 letter-spacing 与字重规定（Display/Headline 400、Title Large 400、Title Medium/Small 500、Label 500、Body 400），以官方字阶表为准。

## 4. Spacing & Grid

- 基线间距单位 4dp 的倍数体系；窗口按断点分档（compact <600dp、medium 600–839、expanded 840–1199、large 1200–1599、extra-large ≥1600），边距与栏数随档变化。

## 5. Layout & Composition

- 以 surface 层级组织内容，强调色只用于关键动作与状态；同一屏强调元素克制，避免多角色抢焦点。

## 6. Components

- 组件规格（按钮、卡片、对话框、导航栏/轨道、开关、滑杆、进度、芯片等）以官方组件页的尺寸、状态层（state layer）与色角映射为准；状态层透明度：hover 8%、focus/pressed 12%（以种子角色色叠加）。

## 7. Motion & Interaction

- 缓动用官方 emphasized 系列曲线，时长按距离/面积分档（短 50–200ms、中 250–400ms、长 450–700ms 量级）；动效服务于状态变化与空间连续性，不做装饰性漂移。

## 8. Voice & Brand

- 文案简洁、动词开头、不用品牌口号冒充功能说明；错误提示给原因与出路。

## 9. Anti-patterns

- 不绕过色角直接给组件写死 hex（换种子色即失效）；不用未达对比度的自配组合；不混用 M2 旧字阶/旧圆角；不使用 Google/Material 标志作自有品牌标识。
