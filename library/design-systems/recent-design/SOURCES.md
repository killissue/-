# Recent.design「Design Agent Skills」全量下载清单

来源页面：https://recent.design/skills （用户给的 /sponsor 是该站广告页，技能列表在其导航 Resources → Skills）
下载日期：2026-11-23
页面共 25 条技能，全部下齐，共 22 个文件夹 / 31 个 SKILL.md，合计约 9.9 MB。
页面每条技能的外链指向 skills.sh 条目页，下表已还原到其 GitHub 源仓库与仓库内路径。

## Interface（13 条）

| 页面条目 | 本地文件夹 | 源仓库 | 仓库内路径 |
|---|---|---|---|
| anthropics/canvas-design | canvas-design/ | anthropics/skills | skills/canvas-design |
| pbakaus/quieter | impeccable/（同一技能，见注1） | pbakaus/impeccable | .claude/skills/impeccable |
| pbakaus/distill | impeccable/（同上） | pbakaus/impeccable | .claude/skills/impeccable |
| pbakaus/critique | impeccable/（同上） | pbakaus/impeccable | .claude/skills/impeccable |
| pbakaus/polish | impeccable/（同上） | pbakaus/impeccable | .claude/skills/impeccable |
| vercel-labs/web-design-guidelines | web-design-guidelines/ | vercel-labs/agent-skills | skills/web-design-guidelines |
| emilkowalski/prototype | prototype/ | emilkowalski/skills | skills/prototype |
| ibelick/ui-skills | ibelick-ui-skills/（整套 10 个，见注2） | ibelick/ui-skills | skills/* |
| emilkowalski/emil-design-eng | emil-design-eng/ | emilkowalski/skills | skills/emil-design-eng |
| jakubkrehel/make-interfaces-feel-better | make-interfaces-feel-better/ | jakubkrehel/make-interfaces-feel-better | skills/make-interfaces-feel-better |
| raphaelsalaja/userinterface-wiki | userinterface-wiki/ | raphaelsalaja/userinterface-wiki | skills/（SKILL.md 在该目录根部） |
| jakubkrehel/oklch-skill | oklch-skill/ | jakubkrehel/oklch-skill | skills/oklch-skill |
| arvindrk/extract-design-system | extract-design-system/ | arvindrk/extract-design-system | skills/extract-design-system |

## Research（1 条）

| 页面条目 | 本地文件夹 | 源仓库 | 仓库内路径 |
|---|---|---|---|
| mattpocock/grill-me | grill-me/ | mattpocock/skills | skills/productivity/grill-me |

## Development（8 条）

| 页面条目 | 本地文件夹 | 源仓库 | 仓库内路径 |
|---|---|---|---|
| anthropics/frontend-design | frontend-design/ | anthropics/skills | skills/frontend-design |
| shadcn/shadcn | shadcn/ | shadcn-ui/ui | skills/shadcn |
| vercel-labs/agent-browser | agent-browser/ | vercel-labs/agent-browser | skills/agent-browser |
| wshobson/typescript-advanced-types | typescript-advanced-types/ | wshobson/agents | plugins/javascript-typescript/skills/typescript-advanced-types |
| wshobson/tailwind-design-system | tailwind-design-system/ | wshobson/agents | plugins/frontend-mobile-development/skills/tailwind-design-system |
| vercel-labs/vercel-react-best-practices | react-best-practices/（夹名少 vercel- 前缀） | vercel-labs/agent-skills | skills/react-best-practices |
| vercel-labs/vercel-react-native-skills | react-native-skills/（同上） | vercel-labs/agent-skills | skills/react-native-skills |
| vercel-labs/vercel-composition-patterns | composition-patterns/（同上） | vercel-labs/agent-skills | skills/composition-patterns |

## Motion（3 条）

| 页面条目 | 本地文件夹 | 源仓库 | 仓库内路径 |
|---|---|---|---|
| emilkowalski/apple-design | apple-design/ | emilkowalski/skills | skills/apple-design |
| emilkowalski/animation-vocabulary | animation-vocabulary/ | emilkowalski/skills | skills/animation-vocabulary |
| emilkowalski/review-animations | review-animations/ | emilkowalski/skills | skills/review-animations |

## 注

1. **Impeccable 是"一个技能带 24 条动词命令"**：quieter / distill / critique / polish 在 skills.sh 上被拆成独立条目，但在源仓库里同属 impeccable 这一个技能（命令在技能内部），所以四条共用 impeccable/ 一份，已含全部命令与参考文档（63 个文件）。
2. **ibelick/ui-skills 是整套技能包**：入口技能 ui-skills-root 负责按需调度其余 9 个子技能（baseline-ui、improve-ui、fixing-accessibility 等），拆开会断链，故整套下载，10 个 SKILL.md 都在 ibelick-ui-skills/ 内。
3. skills.sh 页面把部分仓库显示为 "agent-skills"（如 anthropics/agent-skills），该名在 GitHub 上不存在，实际仓库为 anthropics/skills、pbakaus/impeccable，已按实际仓库下载。
4. 各技能的许可证以其 SKILL.md frontmatter 与源仓库 LICENSE 为准（多为 MIT / Apache-2.0），使用时请遵守原许可证。

## 导入导演台（2026-11-23）

- 导入为设计系统 `recent-design` 的 21 个 skill 单元，状态均为 candidate（未验证），原文件不改。
- 未导入：web-design-guidelines —— vercel-labs/agent-skills 根目录没有 LICENSE 文件，这个技能的 frontmatter 也没有声明许可；按规则许可不明不入库。
- 许可已逐个核对源仓库：MIT（emilkowalski/skills、jakubkrehel/*、arvindrk/extract-design-system、mattpocock/skills、wshobson/agents、shadcn-ui/ui、ibelick/ui-skills、raphaelsalaja/userinterface-wiki）；Apache-2.0（pbakaus/impeccable、vercel-labs/agent-browser，anthropics/skills 的两个技能目录内自带 LICENSE.txt）；vercel-labs/agent-skills 根目录无 LICENSE，三个技能以 frontmatter 声明的 MIT 为准。
