# Matter.js 0.20.0
可选本地安装：npm install --prefix work/matter-runtime --ignore-scripts matter-js@0.20.0；将 FORMA_MATTER_NODE_MODULES 指向该目录绝对路径下 node_modules（或已安装在项目依赖）。
node integrations/matter-js/cli.mjs probe
node integrations/matter-js/cli.mjs render --input integrations/matter-js/sample.json --output work/matter-demo
真实固定 60Hz 二维矩形刚体和固定点距离约束。输出运动轨与碰撞起点；不直接渲染，不保证任意场景无穿模，不支持三维。约束误差以物理坐标单位记录，需任务指定容差。输出为逐帧 JSON，尚未接入各种渲染器的专用导入接口。仅接受有限 JSON，不执行自定义代码。
