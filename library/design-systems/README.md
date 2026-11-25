# 设计系统选用索引

先只选一个需要统一的维度：颜色、排版、间距或动效。原有项目已选系统时，先复用现有角色定义和参数；只有缺的维度才另查。不要为了一个色阶把另一套品牌风格整体叠进来。

| 问题 | 起点 | 怎么用 |
| --- | --- | --- |
| 主体、背景和提示信号抢焦点 | [Radix Colors](radix-colors/DESIGN.md) | 给背景、文字、强调分别定色彩角色，从同一色阶找候选；回到实际帧复查亮暗主次 |
| 排版、间距或曲线取值不一致 | [Open Props](open-props/DESIGN.md) | 只取一致的字号、间距或缓动变量；固定内容，比较替换前后 |
| 数据界面或交互结构没有基准 | [Carbon](carbon/DESIGN.md) 或 [Material 3](material-3/DESIGN.md) | 按载体选一套作结构参考；只取当前用得到的层级或间距规则，不复制品牌视觉 |
| 不知道动效问题该怎么验 | [core 动效审查标准](core/units/standards/review.motion-quality/unit.json) | 标出起势、峰值和停稳；回看关键帧，把「看见的差异」和「是否更好」分开记 |
| 需要第二套动效审查思路 | [recent-design 动效审查技能](recent-design/units/skills/review-animations/unit.json) | 它仍是候选，先拿同一段成片对照验证，不能视为已通过的标准 |

确实需要与项目绑定时，到项目的设计系统页选择系统或钉选单元，新建执行单再冻结对应版本。原目录不变，完整检索用 [设计系统索引](index.tsv)。

## 来源与许可

- 来源仓库：nexu-io/open-design（`design-systems/` 目录），本地克隆锚点见 `../research/open-design/`。
- 许可证：Apache-2.0（全文见同目录 `LICENSE`）。本目录为依许可证复制的契约文件，保留原始出处；各包多为由品牌公开材料衍生的风格参数（upstream-derived），品牌名称仅作风格来源标识，不构成商标授权，产出不得冒充对应品牌。
- 复制范围：每包的 `DESIGN.md`（散文契约）、`USAGE.md`、`design-tokens.json`、`tokens.css`、`tailwind-v4.css`、`manifest.json`。未复制 `preview/`、`source/`、`components.html` 等预览与素材文件（需要时回原仓库查看）。
- 共 158 套：上述 OpenDesign 152 套（与原仓库一一对应，未做内容修改），另加 6 套官方/底座包，各自来源与许可证见其 DESIGN.md 头部与随行 LICENSE：material-3（Google Material Design 3 官方基线，Apache-2.0，摘要契约由 Muse 按九节格式整理）、carbon（IBM Carbon 官方，Apache-2.0，token 由官方 DTCG 文件机器解析）、primer（GitHub Primer 官方，MIT，基础色板机器解析）、antd-official（Ant Design 官方种子 token，MIT）、radix-colors（Radix Colors 色彩底座，MIT，全量色阶解析）、open-props（Open Props 变量底座，MIT，核心 CSS 合并 + 变量索引）。
- `index.tsv`：由脚本从各包 DESIGN.md 抽取的索引（id、名称、类别、主色、主字体；个别包原文件未给主色/字体，字段留空），供导演台选择器与 AI 匹配调用使用。
