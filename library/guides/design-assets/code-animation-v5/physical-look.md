# V5 扩展：真正材质、介质和刚体
不另建 Blender 引擎。保留原 V5 软胶产品参考，并新增可按需导入的 `physical-look.py`：
- `principled` 使用 Blender Principled BSDF，传线性色、粗糙度、金属度、透射权重和 IOR。玻璃应具有厚度；真实折射使用适当渲染引擎。
- `atmosphere` 在一个有尺寸的体积域构造 Principled Volume，传密度、各向异性与颜色。真实光与介质相互作用，区别于 K26 的快速距离雾。注意光源遮挡、可见能量、噪点和渲染成本。
- `body` 连接 Blender 已有刚体求解；使用实际碰撞网格、质量、摩擦、恢复系数。碰撞/穿透的前后帧与支撑需要核对，不代表软体、流体或塑性形变都已解决。
- 角色用现有 public-sign-figure（程序骨架）或 humanoid-rig-local（VRM 蒙皮）。选择原则是镜头所需的动作/接触，不因“短叙事”强行装入所有系统。
- 本地验证脚本 `tests/narrative-physical-smoke.py`，运行 `blender -b -t 4 -P tests/narrative-physical-smoke.py -- /tmp/新目录`（Windows 改为本机新目录），分别检查刚体落地和参与介质画面。
