# 导演台工程说明

本目录是唯一持续维护的导演台，入口和文档目录见 [README](README.md)。本文件只放要点；每一条的展开说明见 [AI 工作规则详解](docs/AI工作规则详解.md)。新规则先写进 [候选规则](docs/AGENTS候选规则.md)，用户确认后再并入本文件。

## 接手

- `node scripts/director.mjs index` 找项目或执行单；续做、换工程、压缩上下文后先读 `context --run <编号>`（`--scene`、`--full` 按需）。有新批注先读 `inbox --run <编号>`。接手后核对真实进程、文件和依赖，详见 [接手说明](docs/context-handoff.md)。
- 规划、选工具、排错前用 `lessons --query` 查经验，采用时在小目标写经验编号和理由，见 [经验检索](docs/经验资源库检索.md)。设计资料用 `resources --query`，见 [资料库](library/00-资料包说明.md)。
- 收藏、动作参考、音乐节拍、特效调参的读法见详解「素材与参考」。

## 写入与执行进度

- 所有业务写入走动作接口，`data/app.db` 是真源。`actions --name <动作名>` 查输入输出，`call <动作名> --args-file <路径>` 提交复杂参数。
- `planRunSteps` 拆小目标；开始、换工具、完成、等待、失败都用 `updateRunStep` 回写，完成时附结果和证据。执行命令可用 `node scripts/execute-goal.mjs <规格文件>`。
- 规划时只有已知任务类型、本机执行环境、计时口径和候选版本，才按需查 `recommendRunTools`；只参考足量实测。未知条件、没有数据或服务异常时照原流程，不能为了查评价扩大上下文或阻塞。
- 任务包在建单时冻结；规划变化看漂移比较，外部文件和进程另行检查。

## 开工前读任务包

- 有 `brief` 先读：`structure` 可按项目调整，`avoid` 默认不用，`checklist` 交付前逐项核对，其中底线不能省略。
- 有 `designStack` 以它为准，只用 `selected_units` 冻结的版本；互斥停用不要擅自改回；正被复核的单元先看案件。接手旧执行单可用 `checkRunDesignStack`。
- 命中 `styles/*` 时按风格做画面和声音：`essence` 不能改，`character` 的改动先问用户；故事和顺序以项目为准。
- 有项目类型时参考 `recommendForProject`；特效分寸为「克制」就不用光晕、粒子、三维填画面。看一眼 `checkProjectContinuity` 的衔接、节奏和 AI 痕迹提示，不改要在执行单里说明。

## 改动的规矩

- 改可复用元素前先找意图契约（`listIntentContracts`），没有就 `draftIntentContract` 起草并请用户确认；改不变量要起草新版本。
- 修改前 `planChange`，改完先 `compareChange` 对照再 `recordChangeResult`。"保持""通过"必须有实际运行或渲染证据，否则如实写未验证或跳过。`resolveChangeRequest`、`revertChange` 只在用户决定后调用。

## 执行模式

- 接手时用 `getRunMode`、`getRunExecutionPlan` 看模式、可用单元和不可省略的底线检查；工作模式不用被拦下的单元。
- 安全暂停点用 `recordRunCheckpoint` 记检查点，换模式用 `switchRunMode`。每次尝试用 `recordRunAttempt` 记成败，`escalate` 为真时停止自动重试，按 `suggestion` 处理，不要重开执行单。

## 判断标准与审查

- 底线不能推翻，「不编造事实和数字」也是底线。惯性标准（AI 痕迹）默认要避免，确有理由保留时用 `recordStandardOverride` 写明理由。
- 双池用 `activateRunPool`、`recordRunPoolResult`；无批次只报预测风险，有批次按产物和定位记录。已有产物但不指定批次会先提示，显式 `planning_only: true` 才继续只做预测。
- 失败、同类问题再次出现、用户标优秀或要求归因时 `openReviewCase` 立案；执行层没排除前不能判单元缺陷；`resolveReviewCase` 只在用户决定后调用。规则见 [审查池归因机制](docs/审查池系统归因与能力进化机制.md)。

## 设计系统与单元

- 上游设计系统只读，要改用 `forkDesignSystem` 派生。调试成果用 `proposeCapability` 提建议，由用户决定入库；直接吸纳用 `intakeUnit`，必须写明许可和来源。新单元一律未验证。
- 升为已验证要附用户已验收的批次（`setUnitStatus`，证据可从 `getDesignUnitUsage` 找）；改单元用 `updateUnit` 并提高版本，回退用 `rollbackUnit` 需用户同意。

## 审片、草图与文案

- 交付可解码的 MP4 / WebM，核对时长、帧率和帧数，每次交付用新文件和新批次。回应批注时带当前要求版本；结单后的新修改另开执行单。
- 草图任务用 `getSketchRenderRequest` 读冻结草图，遵守每帧标注和保留项。文案用 `saveVersion` / `restoreVersion` 并带 `expected_version_id`。细则见详解「审片、草图与文案」。

## 界面与偏好

- 保持「工作台 / 项目 / 设置」三个一级入口，以执行与审片为主界面。偏好用 `getPreferences` / `updatePreferences` 管理。
- 用户视觉偏好：用边衬线、阴影和叠放塑造空间感，避免平铺；主要元素的主色拉开色相或明暗。

## 运行与验证

- 维护前 `node scripts/director.mjs backup`；改应用后跑 `npm run typecheck`、`npm test`、`npm run build` 和界面冒烟 `node tests/ui-smoke.mjs`，写操作用 `work/` 下的隔离数据库验收。用户本机用 `开发验证.cmd` 验证并提交。
- 已发布的迁移不再修改，新增迁移要登记到 `tests/fixtures/migration-hashes.json`。新表要进全量备份时，在 `server/src/actions/lib/backup-tables.ts` 登记一处即可。接口有意变化时把动作名写进 `tests/fixtures/action-contract-additions.json`，经用户同意后运行 `更新接口快照.cmd`。
- 不替用户安装软件，缺什么先问。本文件和详解里提到的动作、脚本、文件由 `tests/agents-docs.test.ts` 核对必须真实存在。
