# Forma 工程说明

本目录是唯一持续维护的 Forma，入口和文档目录见 [README](README.md)。本文件只放要点；每一条的展开说明见 [AI 工作规则详解](docs/AI工作规则详解.md)。新规则先写进 [候选规则](docs/AGENTS候选规则.md)，用户确认后再并入本文件。

## 接手

- [工作台基础审查](.agents/skills/the-master-prompt/SKILL.md)随新任务自动启用。先核对冻结目标、最新要求与已验证的可复用成果，按 `master_review` 选择最小试样。复测时保留对照，交付时区分实测、推断和人工偏好。改工作台架构时也采用同样的比较方法，见[审查与验收](docs/工作台基础审查.md)。

- `node scripts/director.mjs index` 找项目或执行单。续做、换工程或压缩上下文后，先读 `context --run <编号>`（`--scene`、`--full` 按需）。接手后核对真实进程、文件和依赖，详见 [接手说明](docs/context-handoff.md)。
- 用户说“看信箱”或“有新批注”时，运行 `node scripts/director.mjs inbox --projects`，只读工作台汇总的各项目待处理批注。按信箱给出的项目、批注编号和要求版本定位原文。根据用户指定的要求开展修改，处理状态由工作台记录。
- 新项目用 `context --project <编号>` 先读原始需求。处于 `imagination` 时，先自由构思并用 `saveProjectImagination` 采用或跳过，再读取项目上下文。换方向用 `--stage imagination`，见[项目想象池](docs/context-handoff.md#项目想象池)。采用或跳过后，规划、选工具、排错前用 `lessons --query` 查经验，采用时在小目标写经验编号和理由，见 [经验检索](docs/经验资源库检索.md)。设计资料用 `resources --query`，见 [资料库](library/00-资料包说明.md)。
- 收藏、动作参考、音乐节拍、特效调参的读法见详解「素材与参考」。

## 写入与执行进度

- 所有业务写入走动作接口，`data/app.db` 是真源。`actions --name <动作名>` 查输入输出，`call <动作名> --args-file <路径>` 提交复杂参数。
- `planRunSteps` 拆小目标；开始、换工具、完成、等待、失败都用 `updateRunStep` 回写，完成时附结果和证据。执行命令可用 `node scripts/execute-goal.mjs <规格文件>`。
- 任务包在建单时冻结；规划变化看漂移比较，外部文件和进程另行检查。

## 开工前读任务包

- 用户定创作方向，AI 在建单前自补一句可试看的观众目标，并落实到相关场景的「意图」。不新增必填项，不覆盖用户明确要求。见[观众目标](docs/context-handoff.md#观众目标由-ai-补充)。

- 有 `performance_handoff` 时，用 `context --scene` 读冻结表演意图，先做关键短样；返工只定位改动的镜头，出场关系变化再核对下一镜。见[角色表演交接](docs/context-handoff.md#角色表演交接按场景启用)。
- 先读 `visual_direction` 和各场保留、排除项。先尊重明确要求和绑定，按需选同一片段试样，每次只改一项。比较信息、审美、情绪、空间和叙事，允许保留原样。有 `brief` 时按项目调整结构，区分片型提示和明确排除项，交付前核对底线。
- 有 `designStack` 以它为准，只用 `selected_units` 冻结的版本；互斥停用不要擅自改回；正被复核的单元先看案件。接手旧执行单可用 `checkRunDesignStack`。
- 命中 `styles/*` 时按风格做画面和声音：`essence` 不能改，`character` 的改动先问用户；故事和顺序以项目为准。
- 有项目类型时参考 `recommendForProject`；特效分寸只是片型参考。用 `checkProjectContinuity` 检查衔接与明确节奏要求，有用途的光效、材质和重复可以保留。

## 改动的规矩

- 改可复用元素前先找意图契约（`listIntentContracts`），没有就 `draftIntentContract` 起草并请用户确认；改不变量要起草新版本。
- 修改前 `planChange`，改完先 `compareChange` 对照再 `recordChangeResult`。"保持""通过"必须有实际运行或渲染证据，否则如实写未验证或跳过。`resolveChangeRequest`、`revertChange` 只在用户决定后调用。

## 执行模式

- 接手时用 `getRunMode`、`getRunExecutionPlan` 看模式、可用单元和不可省略的底线检查；工作模式不用被拦下的单元。
- 安全暂停点用 `recordRunCheckpoint` 记检查点，换模式用 `switchRunMode`。每次尝试用 `recordRunAttempt` 记成败，`escalate` 为真时停止自动重试，按 `suggestion` 处理，不要重开执行单。

## 判断标准与审查

- 底线不能推翻，「不编造事实和数字」也是底线。惯性标准只在命中相关证据时复核，确定保留时用 `recordStandardOverride` 写明理由。
- 双池用 `activateRunPool`、`recordRunPoolResult`；无批次只报预测风险，有批次按产物和定位记录。
- 失败、同类问题再次出现、用户标优秀或要求归因时 `openReviewCase` 立案；执行层没排除前不能判单元缺陷；`resolveReviewCase` 只在用户决定后调用。规则见 [审查池归因机制](docs/审查池系统归因与能力进化机制.md)。

## 设计系统与单元

- 每次为作品生成的新资源随交付登记到设计资料库。按可独立调用的用途收录原件、预览、来源版本及调用说明。新项目先按剧情或设计要求决定所需资源，合适的资料可从库中调用，有缺口时可新建并回收入库。
- 上游设计系统只读，要改用 `forkDesignSystem` 派生。调试成果用 `proposeCapability` 提建议，由用户决定入库；直接吸纳用 `intakeUnit`，必须写明许可和来源。新单元一律未验证。
- 升为已验证要附用户已验收的批次（`setUnitStatus`，证据可从 `getDesignUnitUsage` 找）；改单元用 `updateUnit` 并提高版本，回退用 `rollbackUnit` 需用户同意。
- 在复盘、复测或明显改进后，AI 可用 `promoteReusableUnit` 升格已验收且生产就绪的单元。写清新增能力、效率、质量或交互体验提升。

## 审片、草图与文案

- 按批注改视频前，用 `getRunFocus` 锁定该批注绑定的执行单、批次和原视频。结单后从这份原片另开修订单，记录要求版本和对照时刻，保持原片可复核。
- 成片批次登记通过解码检查的 MP4 / WebM。角色有着地或接触交接时，先按[动作短样检查](docs/AI工作规则详解.md#动作短样检查)验收再渲染全片。关键帧快照放在规划或验证记录中。用户明确要求交付静帧时，再登记相应图片。
- 从零写文案前，先读[初稿 Skill](docs/context-handoff.md#初稿-skill)；有默认项就用于 v1，不等到选段改写。
- 草图任务用 `getSketchRenderRequest` 读冻结草图，遵守每帧标注和保留项。文案用 `saveVersion` / `restoreVersion` 并带 `expected_version_id`。细则见详解「审片、草图与文案」。

## 界面与偏好

- 保持「工作台 / 项目 / 设置」三个一级入口，以执行与审片为主界面。偏好用 `getPreferences` / `updatePreferences` 管理。
- 用户视觉偏好：用边衬线、阴影和叠放塑造空间感，避免平铺；主要元素的主色拉开色相或明暗。

## 运行与验证

- 维护前 `node scripts/director.mjs backup`；改应用后跑 `npm run typecheck`、`npm test`、`npm run build` 和界面冒烟 `node tests/ui-smoke.mjs`，写操作用 `work/` 下的隔离数据库验收。用户本机可在 PowerShell 运行 [开发验证脚本](scripts/dev-step.ps1) 验证、提交并推送。
- 已发布的迁移不再修改，新增迁移要登记到 `tests/fixtures/migration-hashes.json`。新表要进全量备份时，在 `server/src/actions/lib/backup-tables.ts` 登记一处即可。接口有意变化时把动作名写进 `tests/fixtures/action-contract-additions.json`，经用户同意后在 PowerShell 运行 [接口快照更新脚本](scripts/refresh-contract.ps1)。
- 不替用户安装软件，缺什么先问。本文件和详解里提到的动作、脚本、文件由 `tests/agents-docs.test.ts` 核对必须真实存在。
