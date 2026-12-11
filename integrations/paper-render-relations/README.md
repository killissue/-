# 纸片渲染：读取冻结编导关系

这是独立 Pillow 适配器，不增加工作台运行依赖。

1. 从 `getRunFocus` 取 `render_relations`。以图谱对象 ID 映射实际 RGBA 图层，提供世界位置和具名本地锚点，部件归属只做对象标识。
2. 每个输出帧调用 `PaperRelations.draw(stage, frame, layers, viewport=...)`。先解锚点，再按当前帧关系合成；缺少图层或锚点就报错。锚点误差和转交位移以纸片舞台像素计。
3. 各镜头的 `evidence()` 作为 `director-render-receipt/v1` 的 `scenes`，加整数 `run_id` 与实际最终视频的 `video_sha256`。将一份 `*.render-receipt.json` 和对应成片登记到全片批次和 `completeRun.outputs`。回执不包含第三方任意视频的遮挡反推；其他渲染器需各自接入。
4. 版本 1 的绑定只做平面平移；旋转、缩放先由角色适配器解算到本地锚点。艺术质量仍需看片。

测试：`python integrations/paper-render-relations/test_relations.py`（需 Pillow）。

对旧渲染方案复测时，`observe` 按传入的最终顺序和位置合成、测量，不自动纠正，可作为失败基线。候选用 `draw` 执行冻结关系，两者生成相同结构的观测证据；单镜头回执只用于调试对照，不能代替多镜头正式回执。
