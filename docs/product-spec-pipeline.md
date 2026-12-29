# 产品工程可视化单一事实源（product-spec@1）

`shared/product-spec/` 是与工作台动作、前台布局无关的纯共享模块。同一份 `product-spec@1` 杯子规格同时驱动物理校验、`.forma` 参数脚本、概念规格卡和宣传片镜头字幕，避免图纸、模型和视频各写一套尺寸。

本阶段只提供共享契约与隔离 CLI，不新增工作台动作，也不改现有前台。

## 单一事实源

1. 用 Zod `.strict()` 读取 `kind: "cup"` 的规格，尺寸用 `mm`，容积用 `ml`。
2. `verifyProductSpec` 按截头圆锥内腔扣壁厚、底厚，并留出液面安全余量，得到 `computed_volume_ml`。
3. 同源标注显式分成两类：
   - `geometric-computed`：几何实算值，供图纸、规格卡和字幕使用。
   - `render-preview-note`：三维预览与工程蓝图只是渲染示意。
4. `generateCupForma`、`renderSpecSheetSvg`、`buildVideoPlan` 都只消费通过校验的规格和同一份 `verify` 结果。新生成的 `video-plan.json` 默认写入 `bpm: 120`，镜头时长按 4/4 小节对齐；读取未写 `bpm` 的旧计划时保持原样。

配色只引用 `shared/vector-design-unit/` 的语义 token 与可替换预设，不锁定装饰风格。

## 物理校验门禁

机读结果为 `{ passed, computed, checks[] }`。当前杯子门禁包括：

| 检查 | 规则 |
| --- | --- |
| 实算容积 | 与 `target_volume_ml` 偏差不超过 8% |
| 最小壁厚 / 底厚 | 均 `>= 2.0 mm` |
| 防倾倒 | `height_mm / bottom_diameter_mm <= 2.0`，且底径/口径 `>= 0.62` |
| 把手净空 | 净空高 `>= 25 mm`，净空宽 `>= 16 mm` |
| 杯盖配合 | 间隙 `0.15–1.5 mm`；负间隙视为穿模干涉 |

未通过校验时，CLI 只写 `receipt.json`，不生成模型和规格卡交付件。

## CLI 用法

```sh
bun scripts/eval-product-spec.mjs --input docs/examples/cup-product-spec.json --out-dir work/product-spec-cup --skip-3d
```

去掉 `--skip-3d` 后，脚本会在独立子进程中调用 `forma-3d@0.4.5`。本地 `work/tools/forma/npm-cache` 已有该版本时，会自动加上 `--offline` 复用缓存：

```sh
npm exec --yes --ignore-scripts --package=forma-3d@0.4.5 -- forma eval --strict --scene --out model.glb --render preview.png --draw blueprint.svg product.forma
```

交付包默认包含 `product.forma`、`spec-sheet.svg`、`video-plan.json`、`receipt.json`。若执行了三维求值，还会核对 `WT=ok` 与 `NM=0`，并写出 `model.glb`、`blueprint.svg`、`preview.png`。

样板规格见 [`docs/examples/cup-product-spec.json`](examples/cup-product-spec.json)。

## 合规边界

- `out-dir` 与输入路径必须落在当前工作目录内，拒绝路径穿越；已存在路径或最近父目录会再做 `realpath` 校验，阻断符号链接写穿。
- 文本字段禁止控制字符与换行，避免 `.forma` 注释被注入成新语句。
- **禁止**在 Forma 进程内 `import` `forma-3d`。该包装许可证为 GPL-3.0-or-later，只允许 CLI 子进程隔离调用，并加上 `--ignore-scripts`、60 秒超时和输出体积上限。
- 规格卡 SVG 走 `sanitizeSvg` / `inspectSvg`：文本转义、无脚本、满足对比度与字号下限。`blueprint.svg` 同样核查无 `<script>`、`on*` 事件或外部 URL 注入。
- 本管线输出的是概念工程规格与可视化方案，不是计量检定、食品接触检测或量产放行文件。
- 不新增 npm 依赖，不改动作契约快照。
