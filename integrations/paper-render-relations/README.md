# 纸片渲染：读取冻结编导关系

这是独立 Pillow 适配器，不增加工作台运行依赖。

1. 从 `getRunFocus` 取 `render_relations`。以图谱对象 ID 映射实际 RGBA 图层，提供世界位置和具名本地锚点，部件归属只做对象标识。
2. 每个输出帧调用 `PaperRelations.draw(stage, frame, layers, viewport=...)`。先解锚点，再按当前帧关系合成；缺少图层或锚点就报错。锚点误差和转交位移以纸片舞台像素计。
3. 各镜头的 `evidence()` 作为 `director-render-receipt/v1` 的 `scenes`，加整数 `run_id` 与实际最终视频的 `video_sha256`。将一份 `*.render-receipt.json` 和对应成片登记到全片批次和 `completeRun.outputs`。回执不包含第三方任意视频的遮挡反推；其他渲染器需各自接入。
4. 版本 1 的绑定只做平面平移；旋转、缩放先由角色适配器解算到本地锚点。艺术质量仍需看片。

测试：`python integrations/paper-render-relations/test_relations.py`（需 Pillow）。

对旧渲染方案复测时，`observe` 按传入的最终顺序和位置合成、测量，不自动纠正，可作为失败基线。候选用 `draw` 执行冻结关系，两者生成相同结构的观测证据；单镜头回执只用于调试对照，不能代替多镜头正式回执。

### 卡片效果 · 流体墨雾（默认关闭）

按需把 `FluidInk("mist", start_frame=0, width=480)` 传给 `draw(..., card_effects=[...])`，未传时不加载素材。只在该效果的冻结关系时段传入。图谱必须把 `mist.source` 绑定到卡片的实际边缘锚点，用 `occludes` 指定需要盖住墨雾的前景卡；不绑到屏幕固定坐标。卡片旋转时由调用方先计算该帧的边缘位置。这里的绑定仅平移墨雾层，不旋转流场。

- 离线成片逐帧读取内置的 24 fps、6 秒透明密度烘焙，颜色、强弱和显示宽度可调，无 WebGL 也能用，不依赖 WebM 解码。
- 要在浏览器生成实验密度，按需加载 `card-effects/fluid-ink.js`，调用 `createCardInkFluid(offscreenCanvas).inkFrame(frame)`。这是 480×270 的 8 位密度，不是含背景的画面；原点在 `origin`，用完调用 `dispose()`。WebGL2 浮点缓冲不可用时，不初始化该路径，使用离线卡片效果。烘焙较低分辨率，不保证与实时路径逐像素相同。
- 本版只收录墨雾，不替换切边、纸纹、镜头、遮挡或主渲染器，不增加启动依赖。测试：`python integrations/paper-render-relations/test_card_effects.py`。

### 局部遮挡 · 相机深度合成（按镜头启用）

- 编导图谱写对象、动作和锚点关系，不为人、凳、灯指定层号。渲染器每帧按同一机位输出空间对象的 RGBA 和同尺寸 Pillow `F` 深度图（较小值较近），两者共用像素坐标和裁边；用 `Layer(rgba, xy, anchors, depth=depth)` 交给现有 `PaperRelations.draw`。透明像素不参与遮挡；半透明像素按深度混合。缺少可见像素深度则报错，不猜层。
- 从几何生成深度时，可用 `depth_composite.projected_depth(size, triangles)`。输入是裁剪并投影后的顶点 `(本地图像 x, 本地图像 y, NDC z)`，不使用脚点或对象中心的深度代替整件物体。绑定的二维位移会同时移动颜色和深度；三维绑定/转动后的世界姿势仍由上游角色适配器求解，再用当前相机重投影。
- 有深度的空间图层逐像素排序，返回的整层顺序仅表示空间组相对底板、字幕的位置。完全等深时以对象 ID 稳定打破平局，严格遮挡断言会标记冲突。空间层之间的 `occludes` / `in_front` 关系只用来核查重叠区，不强行覆盖几何。若想要的是局部遮挡，不要加整个人都在凳前/后的断言。无深度的字幕、底板可整层置前或置后；不允许无深度层夹在空间组内部。旧平面镜头不传深度时完全走原有路径；离线空间合成需 NumPy（工作台启动不依赖它）。
- 烘焙成单张的底板没有物体深度。场景中要与角色互相遮挡的凳子、柜台等，须从底板分出几何/深度；不从 PNG 反猜。墨雾、光晕或已烘焙阴影想参与局部遮挡，也须有同一机位的深度，否则仍按原有整层方式合成。
- 回归：`python integrations/paper-render-relations/test_camera_depth.py`。

### 纸片动画：局部空间镜头与穿模自检

从能力 12 按镜头选用 `spatial_cards.py`，保留原纸纹、纸边和底板。把参与互动的物件拆成实际的纸面或多个纸面（例如台面、柜门、侧板），不把背景板重新建模。只支持正交投影；其他相机可继续通过既有深度接口接入。

1. 对照冻结图谱的对象 ID，提供 `PaperPlane(RGBA, origin, u, v, anchors)`。三个坐标以同一世界单位表示；`u/v` 是横、纵整张纸面的跨度，锚点也是世界坐标。书、手等先解算世界绑定，禁止在检查之后再把空间图层在屏幕上挪到握点。
2. 为实际占据空间的台面、柜体或椅背提供 `SolidBox(lo, hi)`。有空腔的物件拆成多个盒，不把空洞包成实体。声明 `SpatialPaperShot(relations, [(移动纸面ID, 障碍ID), ...])`，这些配对覆盖该镜头全程。碰到边界允许；采样点穿进盒内才失败。
3. 调用 `shot.draw(stage, frame, planes, project, solids=...)`。正常遮挡继续按相机深度处理，穿模独立在世界坐标里判定。默认在碰撞帧中止；调试复现旧问题可传 `reject=False`，报告仍判失败。缺配对几何直接报错。
4. `shot.collision_report()` 给出问题帧、碰撞对和样本数；未检查全镜不能通过，没启用配对记为不适用。它是独立调试证据，不改变工作台既有关系回执格式。

原有平面视频仍用 `PaperRelations.draw`。本检查针对声明的纸面与盒体，按输出帧采样；不推断 PNG 里的实体、不解决碰撞、也不保证发现两帧之间或小于一个纹理采样间距的穿插。建议动作顺序是「身体先绕开 → 手越过台沿 → 道具离开台面后再翻转」；不靠改整层顺序掩盖穿模。

回归：`python integrations/paper-render-relations/test_spatial_cards.py`。
