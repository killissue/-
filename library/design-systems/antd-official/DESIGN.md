# Design System — Ant Design（官方 token）

> Category: Ant Design 官方
> 来源：Ant Design 官方仓库 ant-design/ant-design（components/theme）。本文件是按 OpenDesign 九节格式整理的摘要契约；种子 token 为官方 seed.ts 原值（见同目录 design-tokens.json），许可证 MIT（见同目录 LICENSE）。Ant Design 标志不在可用范围。与库内 OpenDesign 衍生的「Ant」风格包区分：本包是官方 token 原版。

## 1. Visual Theme & Atmosphere

- 企业级中后台产品：高效、确定、克制装饰。主题体系与 M3 同构——种子 token（Seed）经算法推导地图 token（Map）与别名 token（Alias），换种子即换全套主题。

## 2. Color

- 种子色（官方原值）：colorPrimary #1677ff、colorSuccess #52c41a、colorWarning #faad14、colorError #ff4d4f、colorInfo #1677ff。
- 官方预设色板 13 色（blue/dust red/volcano/orange/gold/yellow/lime/green/cyan/geekblue/purple/magenta/grey），每色 10 阶，由官方色板算法生成。
- 默认算法推导例：colorPrimaryBg #e6f4ff、colorPrimaryBorder #91caff、colorPrimaryHover #4096ff、colorPrimaryActive #0958d9；文本 colorText rgba(0,0,0,0.88)、次级 0.65；容器背景 #ffffff、布局背景 #f5f5f5、边框 #d9d9d9。另有 dark 与 compact 两套官方算法。

## 3. Typography

- 字体栈（官方原值）：-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif；代码字体 'SFMono-Regular', Consolas, 'Liberation Mono', Menlo, Courier, monospace。
- 基准字号 fontSize 14，字阶按 12/14/16/20/24/30/38/46/56/68 梯度（fontSizeSM–fontSizeHeading1 等）由种子推导。

## 4. Spacing & Grid

- 间距以 4 为基数推导（margin/padding 系列 token）；24 栅格布局。

## 5. Layout & Composition

- 以别名 token 组织表面：布局背景、容器背景、填充层级（fill 系列带透明度）分工；组件只消费别名 token，不直引种子。

## 6. Components

- 种子控制项：borderRadius 6、controlHeight 32、lineType solid（官方原值）。组件 token 在种子与别名之上再覆盖，定制顺序：种子 → 算法 → 别名 → 组件 token，不得跳级写死。

## 7. Motion & Interaction

- 官方动效 token（motionDurationFast/Mid/Slow 与缓动曲线系列）统一驱动组件状态过渡；时长以 token 为准，不逐组件自定。

## 8. Voice & Brand

- 文案简洁确定，按钮用动词短语；反馈信息（成功/警告/错误）与状态色严格对应。

## 9. Anti-patterns

- 不绕过 token 体系给组件写死颜色/圆角；不把衍生风格包的数值冒充官方 token；不使用 Ant Design 标志作自有品牌标识。
