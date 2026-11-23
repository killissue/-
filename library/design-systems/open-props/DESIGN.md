# Design System — Open Props（变量底座）

> Category: Token 底座
> 来源：Open Props 官方仓库 argyleink/open-props（src/props.*.css）。本文件是按 OpenDesign 九节格式整理的摘要契约；tokens.css 为 40 个核心 props 文件合并（不含 *-hsl 与 oklch 变体，原仓库另有），design-tokens.json 为其中 696 个 CSS 变量的解析索引。许可证 MIT（见同目录 LICENSE）。
> 定位说明：这不是完整设计系统，而是**变量底座**——一组设计好的 CSS 自定义属性（颜色、尺寸、字体、阴影、边框、缓动、动画、渐变），供任意系统取用。

## 1. Visual Theme & Atmosphere

- 无预设品牌气质：提供「配料」而非「成品风格」。颜色基于 Open Color 色阶扩展（含 gray/blue/indigo 等全色相 0–9 阶）。

## 2. Color

- 每色相 10 阶（0–9），如 indigo-6 #4c6ef5（代表值，非官方主色概念——本库无主色）；另有 gray 专属阶与 brand-colors、渐变（--gradient-1..30）。

## 3. Typography

- 字体变量成套：--font-sans/serif/mono 系统栈、--font-size-00..8 流体字阶、--font-weight-1..9、--line-height、--letter-spacing。

## 4. Spacing & Grid

- --size-1..15 与流体 --size-fluid-1..8、相对单位 --size-relative-*；圆角 --radius-1..5 与 blob 形态。

## 5. Layout & Composition

- 不提供布局系统；仅提供尺寸与比例（--size-content-*、aspects）变量。

## 6. Components

- 不提供组件；提供组件原料：阴影 --shadow-1..6 与内阴影、边框 --border-size-*、动画 --animation-* 与缓动 --ease-*（含弹性/阶梯曲线全套）。

## 7. Motion & Interaction

- 本库强项：缓动变量（--ease-1..5、--ease-in/out/in-out 全曲线、--ease-elastic-*、--ease-squish-*、--ease-step-*）与预置关键帧动画（fade/spin/ping/bounce/shake 等），取用时直接引用变量名。

## 8. Voice & Brand

- 不提供。

## 9. Anti-patterns

- 把代表色当品牌主色写死（应按项目另定种子色）；与 *-hsl/oklch 变体混引同名变量造成覆盖顺序混乱。
