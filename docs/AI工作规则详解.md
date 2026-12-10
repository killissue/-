# AI 工作规则详解

[AGENTS.md](../AGENTS.md) 只放要点，这里是每条规则的展开说明（2026-11-23 由原 AGENTS.md 整理而来，内容未删减）。两边说法不一致时以 AGENTS.md 为准，并修正本文件。


## 接手与检索（含素材与参考）

- 在本目录执行 `node scripts/director.mjs index` 确定项目或执行单。续做、切换工程和压缩上下文后先读 `context --run <执行单编号>`。按需用 `--scene <场景ID>` 查冻结场景，用 `--full` 查目标树、操作和待办。
- 查全项目批注信箱时按 [AGENTS.md](../AGENTS.md) 的查看规则操作。追踪已定位的单个执行单时，可用 `node scripts/director.mjs inbox --run <执行单编号>` 增量读取，按 `has_more` 继续翻页。需要重新查看该单的待处理项时用 `--all`。
- `context` 恢复已写入的工作状态。继续前核对真实进程、文件与依赖；未记录的用户决定以会话为准。同一执行单优先接手现有目标和批注。详见 [接手说明](context-handoff.md)。
- 接手、规划、工具选型、方案变化与排错时用 `node scripts/director.mjs lessons --query "具体问题"` 查全部经验。按状态、来源和匹配依据判断，必要时用 `lessons --id <编号>` 补读。采用时在小目标写经验编号和理由。已验证和失败经验按场景触发词进入新任务包，候选供主动检索。详见 [经验检索](经验资源库检索.md)。
- 工具选择由任务和用户要求驱动，适用的专用插件或 API 优先。实际运行后再回写证据和能力状态。设计资料用 `resources --query` 搜索，基础人物为 `public-sign-figure`。分别见 [资料库](../library/00-资料包说明.md) 和 [架构参考库](../handover/architecture/INDEX.md)。
- 用户要求复用收藏的成片、静帧或图形组时，按名称、标签或用途用 `listCollections` 检索，拿到 ID 后可用 `getCollection` 读取参数和来源。保留收藏与原交付的独立性，使用哪份素材由当前任务决定。
- 需要拆解收藏视频的动作时，用 `probeCollectionMotion` 核对时长，按区间和百分比观察框调用 `analyzeCollectionMotion`。再读 `getCollectionMotion` 或已挂接段落的 `getDesignCandidateContext`。把像素变化作为动作参考，在审片验证候选时间点及实际表现。详见 [收藏动作参考](连续设计空间.md#收藏动作参考)。
- 要使用段落的音乐节拍时，先从 `getDesignCandidateContext` 读用户选定的点和用途，需核对候选再用 `getMusicAnalysis`。拟案与成片检查可在双池按任务召回编排和动效审查问题，结合已确认的视觉经验与实际画面帧。详见 [音乐节拍](连续设计空间.md#音乐节拍)。
- 本机特效调参只在有相应配方的镜头出现。制作返工时从 `getDesignCandidateContext` 查 `effect_tuning` 及来源批次。使用 three.quarks 做有粒子需求的 Three.js 镜头，react-postprocessing 用于 R3F 镜头，试调通过 Tweakpane 确认后写入设计修订。详见 [特效调参](连续设计空间.md#特效调参)。

## 意图契约与受控修改

- 动手修改一个可复用元素（组件、镜头、交互）之前，先用 `listIntentContracts` 找它的意图契约。没有契约时用 `draftIntentContract` 起草：写明目的、不变量（本次必须保持的关系）、可调项，以及语义索引（源码文件、可调参数、场景地址）。起草后请用户确认。
- `getIntentContract` 返回的 `index_state` 显示有文件过期时，先核对源码，再决定是否用 `adjustIntentContract` 更新索引。只调整可调项的值也用这个动作，不需要用户确认。修改不变量必须用 `supersedes_id` 起草新版本，并经用户确认。
- 修改前用 `planChange` 登记要改的项、要保持的关系和允许修改的文件；修改后用 `recordChangeResult` 逐项回报。判为"保持"或"通过"时必须附上实际运行或渲染证据，没有实际执行就如实写 `unverified` 或 `skipped`。越界修改、未验证项交用户处理，`resolveChangeRequest` 只能在用户决定后调用。

## 审查池案件

- 批次验收失败、同类问题第二次出现、用户标记优秀效果，或用户要求归因时，用 `openReviewCase` 立案，证据填批注 id、审查池结论或观察。用 `recordReviewFinding` 写入执行审计、候选归因和对照实验，写入时带上最新的 `expected_updated_at`。规则见 [审查池归因机制](审查池系统归因与能力进化机制.md)。
- 执行层没有排除之前，不得把技能、工具或设计库判为"已验证"缺陷。失败的实验也要记录。
- `resolveReviewCase` 只能在用户明确确认、驳回或结案后调用，不能自行结案。
- 定位到具体单元后，用 `proposeUnitRevision` 提出修订提案。提案会绑定单元当前的版本和内容哈希，确认前单元一旦变化，提案就失效，需要重新评估后再提出。`getDesignUnit` 的 `review_warnings` 会列出引用该单元、且还没结案的案件；使用这类单元前要先看一下。
- 问题类和优势类批注可以用 `setAnnotationTags` 打上问题指纹或特征标签；`listAnnotationTags` 统计同一指纹出现在多少条批注、多少张执行单里，同一指纹第二次跨执行单出现时考虑立案。

## 业务写入与执行进度

- 用 `node scripts/director.mjs actions --name <动作名>` 查严格输入与响应。用 `call <动作名> --args-file <路径>` 提交复杂参数。所有业务写入走动作接口，`data/app.db` 是真源。CLI 会拒绝未知、重复或冲突参数。
- `planRunSteps` 拆出树状小目标，每个叶目标填写实际使用的工具。开始、切换工具、完成、等待确认和失败分别用 `updateRunStep` 记录。完成立即写结果和证据，长操作更新当前进展。树状进度来自主动回写，操作日志用于追溯。用户验收在审片端完成。
- 执行命令可用 `node scripts/execute-goal.mjs <规格文件>`。规格含 `run_id`、`key`、`tool`、`note`、`result`、`cwd`、`command` 数组及可选 `evidence_file`、`evidence`。脚本核对退出结果和预期文件，支持长操作心跳。Remotion 导出使用新的批次文件，输出绝对路径须和 `evidence_file` 一致。
- 双池由 `activateRunPool` 和 `recordRunPoolResult` 接续原执行单，按需要调用想象池或审查池。无批次的审查报告预测风险，有批次时以该批次产物和实际定位记录观察。最新结果在 AI 执行进度和接手摘要显示。
- 项目任务包在建单时冻结。规划变化用漂移比较或核对当前项目，外部文件与进程现场需另行检查。验收项按实际执行回写，历史遗漏和版本未知保持原样。

## 审片、草图与文案

- 交付可解码的 MP4 / WebM，核对时长、帧率和帧数，并在真实审片窗验证播放、暂停、定位和逐帧。静帧和网页预览可并列作为参考。每次交付使用新文件和批次。
- 审片批注保留批次、媒体引用、全片帧和画面相对坐标。修改要求通过 `updateAnnotationRequirement` 携带 `expected_req_version`，跟进讨论用 `addAnnotationComment`。用 `addRunBatch` 回应时提交当前要求版本，例如 `responds_to:[5]` 与 `response_versions:{"5":2}`。要求变更后重新读取并实际处理。确认解决也要带当前版本。结单后新增修改需另开执行单。
- 草图画布独立于成片，默认无参考位置，可选项目帧或段落。收到草图输出任务后用 `context` 查 `sketch_requests`，用 `getSketchRenderRequest` 读冻结草图。遵守每帧标注和保留项。用 `node scripts/render-sketch.mjs <执行单编号> <目标key>` 可生成基础预演。草图输出使用自己的批次和批注，审片操作只作用于该执行单。
- 在「方案与规则」拟案前用 `getDesignCandidateContext` 查看可复用候选。用户确认后，有效设计契约随新任务包冻结。详见 [连续设计空间](连续设计空间.md)。
- 文案版本通过 `getProject`、`getProjectTextReview` 读取，`saveVersion` 或 `restoreVersion` 提交当前 `expected_version_id`。文字批注锚在已保存正文，定位不确定时保留引用供人工重新挂接。

### 动作短样检查

角色走、跑、落地或抓放道具时，在现有执行单的镜头规划里写清「谁在何时支撑谁」。全片渲染前，用最终机位和正式角色出一段覆盖一次完整动作的低清短样；不为纯文字、静态镜头加这道检查。

验收时先把触地、承重、离地（取放则是接触、跟随、松手）前后逐帧对照：支撑脚在地面同一点，腾空脚不穿地，肢段不拉伸、关节不反折，道具切换支撑时不跳位。再静音原速看一次，确认重心和步幅像人在走，不能用数值或解码通过代替观看。换机位不应改变世界里的接触关系。有逐帧数据时先做本地检查；AI 只读短样、关键帧和异常，不逐帧读全片。

检查结果记录在已有小目标，附短样和问题时码。失败只修该镜头并复看，通过后才继续全片；仍不能确认时标为未验收，不算通过。

## 界面与视觉偏好

- 保持「工作台 / 项目 / 设置」三个一级入口，以执行与审片为主界面。视觉规划、评价、对比、能力和布局设置优先通过工具窗口打开，保留播放位置。数据管理和日志归入设置。
- 审片预览四角依次提供左上素材批次、右上批注跟进、左下工作台设置、右下放大审片。保留可访问名称、触屏点击区和展开状态。用 `getPreferences`、`updatePreferences`、`resetPreferences` 管理偏好，恢复布局默认值只改对应界面参数。
- 用户视觉偏好为用边衬线、阴影和叠放塑造空间感，避免平铺。多个主要元素的主色应拉开色相或明暗层级。背景可以随人物情绪变化，需核对变化后焦点和文字的可读性。

## 运行与验证

- 维护前用 `node scripts/director.mjs backup`。服务默认地址为 `http://127.0.0.1:18735`，启动、构建和恢复见 [README](../README.md)。
- 修改应用后运行 `npm run typecheck`、`npm test` 和 `npm run build`。用工作区 `work/` 的隔离数据库验收写操作。审片回归用 `node tests/review-browser.mjs`，本机页面回归用 `node tests/browser.mjs`。
- 67js 入口和能力边界见 [本机接入](67js接入.md)。诊断入口和采集范围见 [LCI](LCI本地能力诊断.md)。历史配方、来源与证据保留原有链接。旧工程清理进度以 [收敛记录](项目收敛与清理.md) 和其清单为准。

## 判断标准

- 想象池、审查池的要素是 core 设计系统的判断标准单元（`library/design-systems/core/units/standards/*/unit.json`，kind `standard`），不要再在代码里写死要素。
- 新增或修改标准：写全 `body` 的类别、适用条件、证据、失败说明、例外政策；工程硬约束不允许例外。改动召回内容时提高单元版本，并同步 `tests/fixtures/design-pools-legacy.json`。
- 接口有意变化（已有动作的描述或请求/响应结构变了）时，把动作名写进 `tests/fixtures/action-contract-additions.json` 的 `changed`，经用户同意后再用 [PowerShell 脚本](../scripts/refresh-contract.ps1) 重建快照。

## 执行模式（调试 / 极速）

- 接手执行单时用 `getRunMode` 看当前模式与策略。预训练（debug）在检查点暂停给用户看，深入诊断，可用未验证资源并标注风险，保留完整记录。工作模式（production）低风险步骤自动推进，增量检查，默认只用已验证资源。两种模式都不能跳过底线标准和必要检查。
- 在规划、生成、构建、渲染、审查、提交前等安全暂停点用 `recordRunCheckpoint` 记录检查点（没有 running 的小目标、没有已登记未回报的受控修改），引用的设计单元写进 `unit_refs` 锁定版本。
- 已开始执行时，用 `switchRunMode` 切换需指定最新检查点，且其后状态没有变化。工作模式自动重试用完时，保留现场并建议用户切换到预训练，沿用同一执行单。

## 设计系统与单元维护

- 上游设计系统只读；要改就用 `forkDesignSystem` 派生一套，在派生系统里加同 id 单元覆盖。
- 把调试成果沉淀为单元用 `intakeUnit`：必须写明许可和来源，新单元一律是 candidate。不要因为一次运行成功就升级。
- 升为 verified 只能在用户验收了交付批次之后，用 `setUnitStatus` 并附上 run_id 和 batch_id；生产就绪标记要写齐适用条件、依赖版本、复现方式、最低验收和回退方式，并经用户同意。
- 修改单元用 `updateUnit` 并提高版本号；已验证单元改了内容会自动退回 candidate。

## 项目设计系统栈

- 任务包里有 `designStack` 段时，以它为准：`layers` 从低到高，靠后的优先；视觉基础按 `foundations` 顺序读，以最后一项为准；只用 `selected_units` 里冻结的单元版本。
- `conflicts` 里的互斥停用是自动处理的结果，不要擅自改用被停用的一方；需要换就请用户钉选或调整栈顺序。
- `review_pending` 里的单元正被审查池复核，使用前先看对应案件。
- 接手已有执行单时可用 `checkRunDesignStack` 核对冻结的栈；单元改过、废弃或正被复核时先告诉用户，再决定是否按新版本执行。

## 调试闭环与极速闭环

- 登记受控修改（`planChange`）时会自动保存允许修改文件的修改前快照。改完后、回报结果前先用 `compareChange` 对照：`other_controls_touched` 不为空说明改到了本次不该改的参数，`unreported_files` 是实际改了却没写进 `files_changed` 的文件，回报前要处理。
- 回退（`revertChange`）只在用户同意后调用；已通过的修改不能回退，要撤销就另登记一次受控修改。
- 开始执行前用 `getRunExecutionPlan` 看本模式能用哪些单元、哪些被拦下，以及不可省略的底线检查。工作模式不要使用被拦下的单元。
- 每个小目标执行成功或失败都用 `recordRunAttempt` 记一次。返回 `escalate: true` 时停止自动重试，按 `suggestion` 处理。工作模式下保留现场、记录检查点并建议用户切换到预训练。

## 能力沉淀与单元版本

- 调试中做出值得复用的组件、模板、特征规则、Skill 或参考案例时，用 `proposeCapability` 提建议：写清用途、适用边界、依赖、示例、已知缺陷，附本执行单的交付批次或已通过的受控修改作证据。只提建议，不要自己入库；入库和是否同时升为已验证由用户在界面上决定。
- 项目复盘、独立复测或明显改进提供新证据时，AI 可主动调用 `promoteReusableUnit` 升格当前版本已验收且生产就绪的单元。记录相对现有做法新增的能力，或效率、质量、交互体验的显著改善。日常任务直接选用合适的资源。内置 Skill 可在审稿时显式追加，其他内置资源随能力登记提供原始单元引用。
- 单元的每次修改都会把旧版本存为历史版本（`listUnitVersions`）。项目要固定用某个已验收的旧版本时，在设计系统栈的 `pins.versions` 里指定；回退单元用 `rollbackUnit`，需用户同意。
- 复用单元时以任务包 `designStack.selected_units` 冻结的版本为准；单元 `body.provenance` 记着它来自哪条建议、哪张执行单和哪些批次。
- 升级单元前可用 `getDesignUnitUsage` 查看哪些执行单冻结了它、哪些批次已验收，作为 `setUnitStatus` 的证据；修改单元前用 `getUnitManifest` 取原始清单和 `expected_hash`。

## 迁移文件

- 已发布的迁移（`drizzle/*.sql`）不要再修改；需要改表结构就新增一个编号更大的迁移，并把文件名和 SHA-256（按 LF 换行计算）追加到 `tests/fixtures/migration-hashes.json`。

## 惯性标准与推翻记录

- 审查池召回的「惯性门槛」要素（AI 痕迹审查组）是默认要避免的套路；确有理由保留时，用 `recordStandardOverride` 写明理由再保留，不要悄悄保留。
- 「不编造事实和数字」是工程硬约束：画面里的数字、客户、评价、引用必须来自用户提供的资料，不能推翻。

## 影片风格

- 任务包命中 `styles/*` 单元时，按它的 `STYLE.md` 和 `body` 做画面与声音；故事、内容和顺序仍以项目为准。
- `essence` 里的每一条都不能改；`adjustable` 可以按项目调整；`character` 里的改动要先问用户。

## 场景衔接

- 规划场景时给每个交接处写衔接：上一场的 `carry.out`（留下什么）或下一场的 `carry.in`（从什么长出来），并在需要停顿的场景写 `carry.hold_frames`。
- 生成任务包前看一眼 `checkProjectContinuity` 或任务包 `index.continuity`：交接处没有衔接、各场时长相差不到 4 倍、没有静止段落都会提示。只是提示，有理由可以不改，但要在执行单里说明。

## 项目类型

- 任务包 `project.film_type` 有值时，先用 `recommendForProject` 看这个类型的制作要点、特效分寸和建议核对的标准；特效分寸为「克制」时，不要用光晕、粒子、三维来填画面。
- 推荐只是参考：用户指定的风格和单元优先；用了声明不适合该类型的单元，要在执行单里说明理由。

## 创作简报

- 任务包里有 `brief` 时，开工前先读它：`structure` 是推荐结构，可以按项目调整；`avoid` 里列的做法默认不要用；`checklist` 是交付前逐项核对的清单，其中底线不能省略。

## 调试模式的新闻自检

制作符合整幅照片、单旁白、按冻结场景硬切的新闻片时，调试模式建单加 `self_check_profile: "news-v1"`。用 `getRunExecutionPlan` 读冻结条目和上一轮，用 `runSelfCheck` 实测目标 MP4；只修失败项，按回执复测。缺证据或达上限就停；不得口头填通过。详细适用条件和复测入口见[规则库](../library/self-check/README.md)。
