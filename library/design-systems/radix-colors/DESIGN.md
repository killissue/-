# Design System — Radix Colors（色彩底座）

> Category: Token 底座
> 来源：Radix UI 官方仓库 radix-ui/colors（src/light.ts、dark.ts）。本文件是按 OpenDesign 九节格式整理的摘要契约；design-tokens.json 为全量解析（light/dark 各 124 组，含 alpha 透明阶）。许可证 MIT（见同目录 LICENSE）。
> 定位说明：这不是完整设计系统，而是**色彩底座**——只提供色阶，不提供字体/间距/组件规范。与其他包组合使用（如 M3/Carbon 定结构，Radix 供色）。

## 1. Visual Theme & Atmosphere

- 为 UI 而设计的色阶体系：每个色相 12 阶，每阶有固定用途，light/dark 成对设计，dark 不是 light 的反相。

## 2. Color

- 12 阶用途（官方定义）：1 应用背景、2 微妙背景、3 组件背景、4 组件 hover、5 组件 active/选中、6 微妙边框、7 组件边框、8 强边框/hover 边框、9 纯色背景（最高饱和，品牌色落点）、10 纯色 hover、11 低对比文本、12 高对比文本。
- 9 阶为代表色（如 blue9 #0090ff、gray12 #202020 为 12 阶文本色）；每色另有 A1–A12 透明阶（alpha），用于叠加场景。
- 用法纪律：按阶取用，不跨阶乱配；文本只用 11/12，边框只用 6/7/8。

## 3. Typography

- 不提供（底座无字体规范，继承所组合系统的字体）。

## 4. Spacing & Grid

- 不提供。

## 5. Layout & Composition

- 不提供；只约束颜色角色与阶位。

## 6. Components

- 不提供组件；3–8 阶即为组件各状态与边框的官方落点。

## 7. Motion & Interaction

- 不提供。

## 8. Voice & Brand

- 不提供。

## 9. Anti-patterns

- 把 9 阶当文本色（对比不足）；light/dark 混用同名阶；自创中间阶数值。
