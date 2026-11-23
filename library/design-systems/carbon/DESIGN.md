# Design System — IBM Carbon（官方）

> Category: IBM 官方
> 来源：IBM Carbon Design System 官方仓库 carbon-design-system/carbon（@carbon/themes、@carbon/colors、@carbon/type）。本文件是按 OpenDesign 九节格式整理的摘要契约；数值由官方 DTCG token 文件（@carbon/colors tokens/colors.tokens.json）与主题源码（@carbon/themes white/g100）机器解析生成，见同目录 design-tokens.json。许可证 Apache-2.0（见同目录 LICENSE）。IBM 与 Carbon 标志不在可用范围。

## 1. Visual Theme & Atmosphere

- 企业级、数据密集型产品界面：克制、精确、以内容与任务为中心。四套官方主题：White（浅）、Gray 10、Gray 90、Gray 100（深），结构同构、数值成对。
- 一切视觉值走 token（主题 token → 组件 token），不在组件里写死颜色。

## 2. Color

- 色板：每色相 10 阶（10–100），核心值见 design-tokens.json 的 palette（244 项，官方 DTCG 原值）。
- White 主题关键值：background #ffffff、layer01 #f4f4f4、textPrimary #161616、interactive（主交互蓝）#0f62fe（blue 60）、supportError #da1e28（red 60）、supportSuccess green 60、supportWarning yellow 30 系。
- Gray 100 主题关键值：background #161616、textPrimary #f4f4f4、主交互仍为 blue 60。
- Hover 类 token（13 项）由官方以 rgba/明度调整函数计算，本包未收录其数值，执行时按官方函数推导，不得凭感觉近似。

## 3. Typography

- 字体栈：'IBM Plex Sans', system-ui, -apple-system, sans-serif（官方 fontFamily.ts 原值）；代码 'IBM Plex Mono'。
- 字阶分 productive（产品界面，紧凑）与 expressive（营销/编辑）两套，含 body、heading、display 级，以 @carbon/type 的 styles.ts 为准。

## 4. Spacing & Grid

- 8px 基线间距体系（spacing token 01–13）；2x Grid：断点 sm 320 / md 672 / lg 1056 / xlg 1312 / max 1584，栏数与边距随断点变化。

## 5. Layout & Composition

- 以 layer 层级（layer01/02/03 背景阶）组织表面深度；内容区与 UI 区背景分工明确，同一视图内强调色唯一主角。

## 6. Components

- 组件规格以官方组件 token 与 carbondesignsystem.com 组件页为准：状态（hover/active/focus/disabled）成套定义，focus 有明确的双线/外框规范。

## 7. Motion & Interaction

- 动效分 productive（快、克制）与 expressive（稍舒展）两档时长与缓动 token；状态反馈优先，装饰动效最少化。

## 8. Voice & Brand

- 文案直接、用词统一（官方 UX writing 指南）；错误信息指出问题与下一步。

## 9. Anti-patterns

- 不绕过主题 token 写死 hex；不混用不同主题的 layer 值；不用未成对的自创灰阶；不使用 IBM/Carbon 标志作自有品牌标识。
