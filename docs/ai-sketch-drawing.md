# Forma：AI 在原画布增量作画
- AI 与人工共享同一草图及 SVG 画布。AI 直接提交作画步骤，画布实时显示最新帧和本步变化。完成后直接恢复原编辑工具，无需另开预览、手动接手或逐步批准。
- AI 可以为现有草图增添元素或修改指定属性。原图、未指定的属性、设计绑定、关键帧、图层顺序仍在；锁定属性、锁定背景与冻结审片继续受到保护。人工未保存改动不作为服务端作画的底稿，不会被静默覆盖。
- 如需提前中止，只点「停止作画」；已提交的改动保留。在正常情况下不需要额外按钮。

## 试用
按现有方法构建并启动 Forma，然后打开目标项目的「设计空间 → 设计画布」。

运行样例：`node scripts/ai-draw.mjs 项目ID scripts/examples/ai-draw-lighthouse.json`。样例创建一份普通草图。对于已经指定的草图，由 AI 在规格 JSON 中写入已保存的 `sketch_id`，直接在该草图上执行。无需用户填写配置才能观看；规格由调用 AI/Agent 生成。

新增使用 `shapes`，修改已有元素使用 `updates:[{id,changes:{fill:"#ffcc99"}}]`，未指定字段不改。API 沿用 `applyDesignSpace`；每次调用带当前修订号、草图 ID、作画会话 ID，每个笔次有独立 ID（同一会话重发去重）。拒绝用重名新增替换整个元素。锁定、版本冲突、不合法的 SVG 元素参数均拒绝写入。

第一版用现有矢量元素，不包含自由笔刷；用 `node tests/ai-draw-browser.mjs` 可复跑隔离项目验收。可用 `DIRECTOR_DRAW_BROWSER` 指定 Chromium 路径；测试只写入临时数据库。

## 连续动画

在已有关键帧上，`shapes` 追加元素到图层顶部，`updates` 修改指定元素并保留图层位置。编辑两个关键帧之间的画面时，先沿用播放引擎在目标时间算出的画面，再将本笔改动保存为新关键帧。继承的元素绑定、图层和锁定规则与画布一致。片段内使用自身的关键帧，已有端点可编辑，片段外的空档和尾部预留区域需先在画布建立片段。

《近日点》演示 9 步构图和 6 个关键帧，其中包含插值画面的姿态微调与遥测闪烁。运行 `node scripts/ai-draw.mjs 项目ID scripts/examples/ai-draw-perihelion.json 600`，可在每步之间观察共享画布。

用 `bun test tests/ai-draw-continuity.test.ts` 验证插值、绑定、锁定和片段边界。构建前端后可用 `node tests/ai-draw-continuity-browser.mjs` 复跑浏览器验收，设置 `DIRECTOR_DRAW_PROOF` 可输出截图。
