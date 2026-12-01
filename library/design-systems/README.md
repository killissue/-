# 设计系统选用索引

先只选一个需要统一的维度：颜色、排版、间距或动效。原有项目已选系统时，先复用现有角色定义和参数；只有缺的维度才另查。不要为了一个色阶把另一套品牌风格整体叠进来。

| 问题 | 起点 | 怎么用 |
| --- | --- | --- |
| 主体、背景和提示信号抢焦点 | [Radix Colors](radix-colors/DESIGN.md) | 给背景、文字、强调分别定色彩角色，从同一色阶找候选；回到实际帧复查亮暗主次 |
| 排版、间距或曲线取值不一致 | [Open Props](open-props/DESIGN.md) | 只取一致的字号、间距或缓动变量；固定内容，比较替换前后 |
| 数据界面或交互结构没有基准 | [Carbon](carbon/DESIGN.md) 或 [Material 3](material-3/DESIGN.md) | 按载体选一套作结构参考；只取当前用得到的层级或间距规则，不复制品牌视觉 |
| 不知道动效问题该怎么验 | [core 动效审查标准](core/units/standards/review.motion-quality/unit.json) | 标出起势、峰值和停稳；回看关键帧，把「看见的差异」和「是否更好」分开记 |

确实需要与项目绑定时，到项目的设计系统页选择系统或钉选单元，新建执行单再冻结对应版本。原目录不变，完整检索用 [设计系统索引](index.tsv)。

## 来源与维护

- 核心规则和自整理的设计单元通过各自的 `system.json` 和 `unit.json` 管理。「视频特效构建」是离线视频改编版，保留原始署名和许可。
- [只读索引](index.tsv)仅含 6 套保留项：Material Design 3、Carbon、Primer、Ant Design 官方 Token、Radix Colors、Open Props。来源见各包及 [registry.json](registry.json)。
- 旧版随项目分发的 OpenDesign 原样镜像与 Recent.design 上游 Skill 快照已移除。已有项目和执行记录不迁移、不清空；需要重新生成任务包时，若仍选着已移除的系统，请在设计系统栈移除该项、必要时重选。
