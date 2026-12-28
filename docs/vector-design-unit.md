# 矢量设计单元（design-unit@1）

`shared/vector-design-unit/` 是与时间轴无关的纯模块，给静帧（新闻播报、封面、海报、社交卡片、文档）和 Forma 视频管线（`visual` / `production`）共用同一份结构。它不依赖 `server/`、SQLite 或执行单状态机。

仓库里已有的 [`shared/design-unit.ts`](../shared/design-unit.ts) 是设计系统目录清单（`director-unit/v1`）。本模块使用独立路径，避免和清单 schema 抢同一个名字。

阶段优化基线只补结构与可读，不锁定皮肤、主题或色板。本单元遵守同一口径：布局无色，token 可替换。

## 三层契约

### 1. 结构与排版（无色、无时间轴）

- 画幅预设：`16:9`（1280×720 视频/封面）、`3:4`（900×1200 播报卡）、`9:16`（720×1280 竖屏）、`1:1`（1080×1080 方图）。
- 安全边距均 `>= 48px`。
- 语义槽位输出为 `<g data-role="..." id="slot-...">`：`masthead`、`headline`、`summary`、`visual-slot`、`points`、`lower-third`、`source`。静帧工具和视频动画都可以按角色定位，不必复制资产。
- 动态换行、行/字预算和溢出检测写入 `overflowWarnings`。超长标题或要点会留下结构化诊断，不会静默裁切或假装排下。

### 2. 语义色与字体 token（可替换、可校验）

颜色只通过角色使用：`surface`、`surfaceMuted`、`ink`、`inkMuted`、`accent`、`accentInk`、`border`、`signal`。布局结构里不写死 hex。

字体阶梯带可读下限：720p / 1280px 参考画幅上次要文字 `>= 18px`，硬下限 `12px`，更大画幅按短边比例放大。

内置 WCAG 2.1 对比度检查：`ink`/`surface`、`inkMuted`/`surface`、`ink`/`surfaceMuted`、`accentInk`/`accent`，返回逐项通过/失败诊断。自定义 token 对象保留调用方给出的字号，由校验报告低于下限的排版；内置预设名才会按画幅缩放并抬到可读下限。

随附三套**可替换预设**，不是锁定主题：

| id | 用途说明 |
| --- | --- |
| `editorial-paper` | 浅色纸页阅读 |
| `tech-slate` | 深色石板界面 |
| `breaking-contrast` | 高对比快讯 |

换一套 token 即可重着色，槽位几何保持不变。

### 3. SVG 消毒、复杂度与规范化输出

`sanitizeSvg` / `inspectSvg` 使用标签与属性白名单，并拒绝：

- `<script>`、`on*` 事件属性、`<foreignObject>`
- `<!DOCTYPE` / `<!ENTITY`（XXE）与 CDATA
- `javascript:` / `data:text/html` / `file:` URI
- 外部 `http(s)`、协议相对、本地路径的 `<image>` / `<use>` / `href`

动态新闻文本一律经 XML 文本节点转义后再写入 SVG。复杂度上限包括字节数、节点数、path 数和重滤镜。输出必须带规范化 `viewBox="0 0 W H"`，且不得泄漏宿主路径或本机地址。

## 纯 API

```ts
import {
  createDesignUnit,
  renderDesignUnitSvg,
  validateDesignUnit,
  sanitizeSvg,
  swapDesignTokens,
} from "../shared/vector-design-unit/index.ts";
```

- `createDesignUnit`：按 `design-unit@1` 生成无时间轴结构。
- `renderDesignUnitSvg`：套上当前 token，输出经消毒的 SVG。
- `validateDesignUnit`：对比度、字号下限、溢出和 SVG 安全诊断。
- `sanitizeSvg`：独立消毒任意图形。
- `swapDesignTokens`：同一内容与画幅，只替换 token。

模块无网络访问。

## 第一个参考基准：新闻播报（news-briefing）

输入字段：`edition`、`category`、`headline`、`summary`、`points[]`、`visualMotif`（`bars` / `orbit` / `grid` / `pulse` / `split` 几何矢量）、`lowerThird`、`source`、`timestamp`。`visualMotif` 只绘制矢量图形，并可写在 `data-motif` 上，不会把内部标识印成观众可见文字。

同一份数据可渲染四种画幅，槽位角色保持一致，便于封面静帧和视频镜头复用。

示例输入见 [`docs/examples/news-briefing.json`](examples/news-briefing.json)。

```sh
bun scripts/render-design-unit.mjs --aspect 16:9 --preset editorial-paper --input docs/examples/news-briefing.json --out work/design-unit-news-briefing.svg
```

脚本会校验通过后再写规范化 `.svg`。不新增 npm 依赖。

## 和视频管线的关系

本单元只提供可定位的静态结构与 token。镜头运动、时间轴和成片登记仍走现有 `visual` / `production` 流程。需要动画时，按 `data-role` 绑定已有图层，而不是再导出一套皮肤锁定的素材。
