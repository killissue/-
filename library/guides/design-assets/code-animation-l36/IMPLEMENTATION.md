# 蓝图风格 · SVG 可选绘图原语

K29、L36、X17 的原提示词保持不动。原资料提供画面参考，未附 L36 文中所列 demo 引擎。本模块是新写的、可独立调用的实现，不宣称复刻原示范片。只处理示意零件和结构图；不作为真实产品或加工图纸，不提供实体碰撞、布尔运算、完整隐线算法，也不渲染立体写实材质。交叉实体、互相穿插时需改用专门求解器。

- 输入：自行定义各零件 vertices、有序面的顶点索引 faces，可选 explode 位移；box、cylinder、prism 生成常见示意几何；measurement.points 为模型坐标中的两端，unit 为调用者定义的单位，part_id 可绑定尺寸随零件移动。仅在模型尺寸可信时才将量尺作为真实数值。
- 输出：单帧独立 SVG。renderBlueprint(scene, seconds, {width,height,mode}) 按绝对秒采样，默认演示自绘、尺寸/部件标注、爆炸与复位。mode:"wire" 提供同模型非遮挡线框对照；mode:"draft" 仅显示朝向观察者的面，近面遮盖远面。不同帧率不直接复制帧编号；timing 可独立指定 drawStart/drawDuration、explodeStart/explodeDuration、returnStart/returnDuration、annotateStart/annotateDuration（秒）。
- 复用：只用需要的函数；零件、视角效果和叙事可由 AI 自己设计。此模块不改变整个工作台的风格默认项，不要求每片都走此时间顺序。
- 校验：examples.mjs 包含两个原生模型，方形/圆形零件、不同数量及爆炸方向。动画测试、画幅、尺寸、无帧率固定、异常输入和目录入口见 tests/blueprint-drafting.test.ts。当前 2D 面排序适合不交叉的示意棱柱，不等于精确 CAD 遮挡，预览时检查标签与部件投影。

原资源署名与说明保留于 prompt.md。新增原语、示例均来自 Forma 本轮独立实现；不包含引用电影、配乐、字体文件或原示范片。
