# 设计系统库（ vendored 自 OpenDesign）

- 来源仓库：nexu-io/open-design（`design-systems/` 目录），本地克隆锚点见 `../research/open-design/`。
- 许可证：Apache-2.0（全文见同目录 `LICENSE`）。本目录为依许可证复制的契约文件，保留原始出处；各包多为由品牌公开材料衍生的风格参数（upstream-derived），品牌名称仅作风格来源标识，不构成商标授权，产出不得冒充对应品牌。
- 复制范围：每包的 `DESIGN.md`（散文契约）、`USAGE.md`、`design-tokens.json`、`tokens.css`、`tailwind-v4.css`、`manifest.json`。未复制 `preview/`、`source/`、`components.html` 等预览与素材文件（需要时回原仓库查看）。
- 共 158 套：上述 OpenDesign 152 套（与原仓库一一对应，未做内容修改），另加 6 套官方/底座包，各自来源与许可证见其 DESIGN.md 头部与随行 LICENSE：material-3（Google Material Design 3 官方基线，Apache-2.0，摘要契约由 Muse 按九节格式整理）、carbon（IBM Carbon 官方，Apache-2.0，token 由官方 DTCG 文件机器解析）、primer（GitHub Primer 官方，MIT，基础色板机器解析）、antd-official（Ant Design 官方种子 token，MIT）、radix-colors（Radix Colors 色彩底座，MIT，全量色阶解析）、open-props（Open Props 变量底座，MIT，核心 CSS 合并 + 变量索引）。
- `index.tsv`：由脚本从各包 DESIGN.md 抽取的索引（id、名称、类别、主色、主字体；个别包原文件未给主色/字体，字段留空），供导演台选择器与 AI 匹配调用使用。
