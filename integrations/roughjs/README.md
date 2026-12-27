# Rough.js · 现有 SVG 画布手绘外观
Forma 固定使用 Rough.js 4.6.6（MIT）轻量生成器，不启另一画布。原 native sketch 的 rect/ellipse/line/arrow 可以在元素属性中打开手绘外观；rough 的固定 seed、粗糙度、填充选择随文档保存。原图形、锁、运动、材质不搬迁；打开时手绘外观作为表现覆盖，关闭恢复原材质。自由笔、人物、文本、primitive3d 不适用。Pixi 旧路线拒绝该特性而非静默丢失，默认 SVG 照常导出。

直接调用：

    node integrations/roughjs/cli.mjs probe
    node integrations/roughjs/cli.mjs render --input integrations/roughjs/sample.json --output work/rough-path-new

Plan 为有限 SVG path 坐标与有限颜色/样式，不接受 HTML、脚本、远程路径。输出实际 SVG 与 evidence.json；旧数据仍可编辑。MIT 源项目 https://github.com/rough-stuff/rough 。
