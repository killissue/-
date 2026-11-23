# Design System — GitHub Primer（官方）

> Category: GitHub 官方
> 来源：GitHub 官方 Primer Primitives 仓库 primer/primitives（src/tokens）。本文件是按 OpenDesign 九节格式整理的摘要契约；design-tokens.json 为官方基础色板（light/dark 各 95 项，DTCG json5 机器解析，含完整路径）。许可证 MIT（见同目录 LICENSE）。GitHub 标志不在可用范围。与库内 OpenDesign 衍生的「GitHub」风格包区分：本包是官方 token 原版。

## 1. Visual Theme & Atmosphere

- GitHub 产品界面体系：功能色以语义命名（fgColor、bgColor、borderColor 等功能 token 引用基础色板），不直接消费原始色阶。

## 2. Color

- 基础色板：每色相 10 阶（0–9），light/dark 双套，见 design-tokens.json（如 blue：#ddf4ff → … → #002155）。
- 强调蓝 blue.5 = #0969da（功能层 fgColor.accent / 链接色即引用它）；功能 token 在官方仓库 functional/color 下（fgColor、bgColor、borderColor、control、data-vis、syntax 等），本包只收基础色板，功能层按官方文件引用路径执行。

## 3. Typography

- 字体栈：-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif（系统栈，无品牌字体依赖）。

## 4. Spacing & Grid

- 间距与尺寸 token 在官方 base/size 与 functional/size 下（4px 基数体系），以官方文件为准。

## 5. Layout & Composition

- 以功能 token 分层：页面背景、表面、边框、文本四类角色明确，数据可视化另有专用色（data-vis 调色板）。

## 6. Components

- 组件由 Primer React/CSS 消费功能 token 实现；本包只提供 token 与契约，不含组件代码。

## 7. Motion & Interaction

- 动效克制、功能导向；以 Primer 官方组件规范为准。

## 8. Voice & Brand

- 文案简洁中性，开发者语境；状态与操作用词统一。

## 9. Anti-patterns

- 组件里绕过功能 token 直引基础色阶；混用 light/dark 色板；使用 GitHub 标志作自有品牌标识。
