# 功能能力与技术路线（能力中心）

用户 2026-12-27 确认：设计资料说明风格，写稿 Skill 说明表达方法，技术路线说明可执行实现。技术路线作为组合型能力登记在原能力中心，不建第二张能力表，不复制引擎源码。

| 分类 | kind | 作用 |
| --- | --- | --- |
| Skill | skill / skill-pack / builtin-skill | 创作/写稿/方法论指导；适用阶段由原机制确定 |
| 功能能力 | 原有 cli、graphics-library 等 | 原子工具或功能；接口、输入、输出、验收 |
| 技术路线 | technical-route | 引用已有实现的组合路线，按不同功能的类型契约参与寻路 |

## 已登记

- forma-route-storybook-3d：真实三维空间的角色动画、真实外观预览、固定纸墨居民基准回放。不是卡住某个画风，也不是二维贴片。
- forma-route-paper-bake-2d：二维纸卡烘焙、缓存审计及二维纸偶动画。已有真实输入的纸卡烘焙可以作为合成路线的上游。历史原包完整上传后还要比对缺失辅助函数，不能宣称兼容恢复就是原全包。

主功能使用同一语义目标 ext:character-animation，以 dimension=3d/2d 与明确输入端口分流。其他功能另列独立契约（如预览、烘焙、审计与固定基准复现），不会因为名称相像误匹配。已有 findCapabilityPaths 与 matchCapabilityNeeds 直接读这些契约；缺真实输入、环境或必要上游时明确提示，选择不等于执行。

可能适用风格通过可选的 contract.style_hints 登记，引用原语义风格树大类、样式单元和设计资料稳定 ID，注明实测或潜在适用。它只提供 AI 推荐依据，不充当硬匹配条件，不由技术路线决定故事或画风。已有契约无此可选字段时行为不变。

## 实际登记和状态

新旧正常工作台启动通过既有 bundled-capability 安装器补入对应记录；已经存在的同 slug 记录不会被静默覆盖，主动删除后不会自动恢复。需要主动登记时可在本机工作台启动后执行：

    node scripts/register-capabilities.mjs forma-route-storybook-3d forma-route-paper-bake-2d

这些路线均为 registered-manual：已实测本体，但 AI 仍需按入口实际调用本地环境。探针只核对已知源码文件存在；不自动下载素材，不判定全部环境已安装，不写虚构证据。

前端在原能力分类中增加「技术路线」，「功能能力」排除 Skill/组合路线；路线卡显示功能契约及可能风格类型。旧能力记录和故障、历史执行单、用户自定义记录保留。

### 参考图驱动二维动画（可选）
- forma-route-reference-toon-2d：参考设定/同机位姿势序列驱动有限帧表演，局部口型、眨眼、回弹与帧级声音。独立输入端口 reference-drawing-set + pose-shot-plan，与纸卡、三维真实空间分流。按镜头选择，不替代或锁定已有路线。
- [实际适配入口与创作依据](../integrations/reference-toon/README.md)。经现有能力中心一次性登记、不自动安装；显式 probe 核验 MIT 上游固定提交，render 形成真实 MP4、源数据和解码证据。角色设定、表情与姿势沿用原设计资料机制，不另设资产库。
