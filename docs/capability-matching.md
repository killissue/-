# 能力界定、串联与验收

梳理作品要解决的问题，再用工具、技能和资料。**自然语言由创作 AI 拆解；Forma 按契约核对，不扫描提示词决定整镜维度。** 不需要本地模型、独立搜索服务或向量库。

共享动作落点、延续前镜头形态或按帧取样粒子时，参见[动效编排](动效编排.md)的三个扩展结果及输入格式。

## 开工与交接

1. 从 `director context --run <编号> --scene <场景ID>` 读取冻结意图、约束和挂载资料。以对象为单位拆结果，例如三维木箱模型、接触时序、扬尘，以及独立的二维字幕。用户没要求的装饰标为 optional。引用资料不等于执行指令。
2. `node scripts/director.mjs actions --name matchCapabilityNeeds` 查看需求枚举；把结构化需求用 `node scripts/director.mjs call matchCapabilityNeeds --args-file needs.json` 送入只读匹配。示例：

       {
         "needs": [
           {
             "key": "props",
             "subject": "锤头与铁砧",
             "effect": "spatial-geometry",
             "dimension": "3d",
             "mode": "authored",
             "outcome": "机位切换时保持真实厚度和遮挡",
             "output": "glb",
             "inputs": []
           },
           {
             "key": "deform",
             "subject": "热铁料",
             "effect": "persistent-deformation",
             "dimension": "3d",
             "mode": "authored",
             "outcome": "锤子抬起后保留压扁和延展轮廓"
           }
         ],
         "exclude": []
       }

3. 看缺口和限制再选路线。为实际已有输入填写格式，尚未制作的脚本不能写成已有。`no-contract` 没有登记覆盖，`incompatible` 维度、解算要求或产物不符，`excluded` 由本次排除，`needs-input` 有候选但还缺上游。即使候选登记为 wired，也须复核本机依赖、版本和具体条件。`exclude` 用当前执行约束中明确禁用的 slug。不要为了让结果非空而放宽明确的要求。
4. 把同一查询放进 `planRunSteps.steps[].capability_plan.query`。有多场景要填 `scene_id`；将 AI 实际选择的 `{need,slug,route,version,reason}` （route 取候选的 contract.id）放进 `choices`，不确定可留空。Forma 重查并冻结候选与缺口；后续登记变化不改旧单。现行动态工具和执行入口仍需核对。单场上下文和完整执行单可读回记录。
5. 选中不会调用或计使用。真正操作后用现有 LCI／执行收据保存调用及产物，通过 `recordRunStepCapability` 记录产物位置或收据证据。上下文的 `usage` 是执行记录，不等于核验成功或用户验收；验收仍走批次。临时自建能力在目标决定里如实注明，别为统计伪记现有工具。

## 能力登记

原 SQLite 表的可选 `contracts` 记录可以产出的结果、维度、方式、输入格式、输出格式、适用条件、不能解决的事与核对方法；支持备份和恢复。脚本登记项已有样例（Forma-3D、Vork、Matter.js、Tone.js、Rough.js、SVG）。Alpha 或未装工具不要标为本机可用；本次匹配不会联网、安装或启动外部工具。

- 对已存在且 slug／版本／来源吻合、没有契约覆盖的旧记录，读取同版本内置契约。原 #57 的 Forma Motion（3 条）和 SVG（1 条）**精确旧预置数组**自动读取追加后的契约：必须与旧预置摘要及新数组的未改前缀完全一致。其他本地自定义契约（含子集、改过字段和重排）、显式 `contracts: []` 和损坏数据均不被替换；版本或来源变化时，不继承旧版自定义契约。此升级不写数据库、不重建冻结执行单、不复活已删除登记；`listCapabilities` 展示同匹配器的有效契约，原始备份保留存储值。重复 slug 由用户解决，不能当作两个可用供应项。
- FFmpeg 剪辑合成：原预置契约没有固定工具版本；旧记录其余预置字段完全一致、来源是官方 ffmpeg.org 首页（可带 http(s) / www / 尾斜线）、版本为空或实际点分版本号，且数据库中没有显式契约覆盖时，仍可读取通用 MP4 拼接契约。查询不会改写其原始版本或来源，选用时保留登记版本，不证明该本机版本实装；本机检查只定位 FFmpeg / FFprobe 程序文件，仍需核验输入规格和完整解码。若有明确空覆盖、损坏、非官方来源、非预置身份或同名重复，列表可见 `contract_diagnostic`，寻路相关效果返回对应的 `NO_CONTRACT` 及 `via`；不自动覆盖，需确认实际工具后按记录 id 补充正确契约。
- 新环境按实际已有工具登记。浏览器 SVG 是内置可用的矢量路线，首次启动幂等登记一次，已删除或明确禁用的记录不会恢复。手动 Pillow / FFmpeg 位图路线 `node scripts/register-capabilities.mjs procedural-raster` 仅登记，不安装依赖；先核验本机 Python、Pillow、字体、FFmpeg 后再选择。不存在于登记表的外部工具不会默认出现。
- 输出 GLB 的上游与需要 GLB 的下游可以配合，但不能把 GLB 当 Vork 场景。候选的 `missing_inputs` 明确指出仍需编写场景等准备工作。
- 缺少已登记可复用工具时，保留缺口而非自动换用二维或近义效果。比如接触事件可共享，火星不是灰尘，刚体不产生永久形变。
- 设计资料、已挂载 Skill、历史经验继续从原入口取用，独立作为创作参考。现有文案改写、视频字体和复查 Skill 仅声明真实的手动指导或提案输出，不能用这些格式冒充渲染帧或已执行工具。未验证的外部 alpha／Manim 不虚填可用能力，不按历史使用次数自动选风格，没有新增自动语义回退。

## 把上一步的产物交给下一步

可在现有能力的 `contracts` 中使用稳定的 `ext:…` 类别（如 `ext:liquid-bake`），不必改代码枚举。需求和契约按同一类别 ID 匹配，而不是扫描「焦糖」等描述文本。类别是能力的结果，材质和工具名仍然不等于结果。未能界定时用 `custom` 留缺口，它不能注册成万能契约。

例：同一个镜头目标下，前一项 `bake` 写 `output: "fluid-mesh-cache"`；后一项 `shot` 写 `inputs_from: [{"need":"bake","format":"fluid-mesh-cache"}]`，要求它的候选明确接收该格式。规划记录顺序，拒绝未知、倒序、类型不合或重复上游。候选显示 `waiting-upstream`；不能把未来文件说成已存在。首版串联限同一制作小目标内，不做全项目自动编排。

## 允许预览，必需结果未交证据不能结单

- 新保存的结构化计划自动将 `priority: "required"` 的结果纳入验收。AI 从用户明确要求与作品必需条件决定优先级。optional 仍可探索，不拦结单（若成为必需结果的输入，则需要同批上游证据）。旧执行单不补加门槛。
- 分批预览仍可发送；新单的人工验收和结单均检查最新批次。普通交付仍要求同批证据。独立镜头合片例外：每镜最多 32 份必需证据（含上游），每批仍最多 32 份。最终原生组装凭据逐镜明确 `source_batch_id`、`ref`、`sha256`；只从选中的单镜批次读取证据，旧镜头 A 的证据不能为选中 B 背书。合片和选中源文件在结单时复核摘要；不能把可播放 MP4 当液体缓存。`getRunBrief.capability_acceptance` 列出已登记数及缺项；文件在验收、结单时复核。没有合适的已登记能力仍允许自建；看同样的产物证据，不把自建伪记成现有技能调用。
- 每份证据通过 `addRunBatch.capability_evidence` 提交 `{goal_key,need,ref,note,inputs?,render_receipt?}`，ref 和回执文件均须在当批 outputs 中。材质证据由视觉静帧/视频和人可读说明组成，不自动判断美观。需要时人类验收批次的机制保持不变。
- 便携烘焙清单：`{"format":"forma.mesh-cache@1","scene_id":"shot","fps":24,"start_frame":0,"frames":[{"file":"0000.glb","sha256":"…"}]}`。逐镜头、同一目录，覆盖该镜头在冻结计划中的全部帧；内嵌 GLB 顶点数据与每帧 SHA-256 必须一致。短镜头试点上限 600 帧、192 MiB 验证数据。
- 消费端可用 `scripts/lib/mesh-cache-reader.mjs` 的 `renderMeshCache` 读取并验证逐帧字节，调用真实 draw/编码回调；然后登记带缓存清单、帧摘要和视频摘要的回执。服务核对的是缓存格式、完整性及已声明渲染的输入/输出绑定；不是流体物理真实性、审美或对任意渲染器的自动监控。此版没有安装液体求解器。
- 使用标准 `deliver-video.mjs` 提交带证据的批次；用 `execute-goal.mjs` 时可在 `delivery.options.batch` 中填 `capability_evidence` 和附加非视频证据 outputs。

## 长片独立镜头组装

先用现有目标组划分章节，每镜独立分镜、匹配、渲染、证据与批次。没有额外的任务或界面。运行 `scripts/assemble-scenes.mjs` 的规格 `clips[scene_id]={ref,sha256,source_batch_id}` 指向本单单镜批次（仅覆盖对应镜头且只有一份视频产物 ref）。正式批次发布后 `getRunBrief.capability_acceptance` 按明确采用的镜头证据聚合；若选定批次仍有失败检查，拒绝正式结单。制作阶段 preview_recorded 仅统计各镜最近预览，不等于最终已采用的证据数。没有 source_batch_id 的既有组装保持原有同批语义。返工时保留原需求目标，新增实际返工执行小目标；新版视频重新以原需求 key 提交证据，原批次不变。此机制核验文件及选用关联，不把摘要当作自动审美或物理真实性证明。

对需要连续性审片的镜头调用 `getRunFocus({run_id,scene_id,review_neighbors:true})`，只额外返回该镜头和前后相邻冻结镜头、时段、意图及来源（实际选中或最近预览）。默认不注入。不把相邻风格差异自动判为缺陷；AI查看实际画面后以已有批注及检查记录定位问题和对照证据。

## 验证

`bun test tests/long-scene-evidence.test.ts tests/bundled-svg.test.ts` 覆盖长单 48 项证据、单镜边界、旧证据不可跨版本继承、文件变化拦截、可选邻镜上下文和 SVG 幂等登记。

用 `bun test tests/capability-matching.test.ts` 检查人工标注需求的匹配，以及从真实创作描述单独拆出需求后的执行单冻结、隔离和选择留痕。此回归不调用模型服务，也不把工作台匹配等同于影片制作。真实任务由当次创作 AI 进行第二阶段理解，用上述同一只读接口核对其拆解结果。

补充运行 `node tests/capability-evidence-e2e.mjs`，用真实 HTTP、SQLite 和 FFmpeg 验证从三帧 GLB 缓存读取到实际视频、缺口结单被拦和更换缓存失败。三帧是验证工作台逻辑的几何夹具，不是液体模拟。

### 复杂镜头：现有编导图谱 → 技术执行单 → 局部试拍

1. 用 `getRunFocus({ run_id, scene_id })` 读冻结分镜、`technical_planning.script_version` 及可选的 `render_relations`。编导图谱保留表达关系；执行单引用原镜头和冻结关系 ID，不重写其描述。没有图谱关系的普通镜头不要求填图谱或技术方案。
2. AI 按该镜头可见/可听的结果拆需求，用 `matchCapabilityNeeds` 查工具、条件和可用输入。仍由 AI 决定主路线；将 `technical_plan` 与该叶目标的 `capability_plan` 一并传给 `planRunSteps`。服务验证已声明的必要需求、冻结图谱关系覆盖、确切工具/契约版本及输入、上游和窗口，不推断分镜是否还漏了未声明的效果。例（镜头没有冻结图谱关系）：

```json
{
  "script_version": 1,
  "decisions": [
    {"need":"impact","route":"self-built","approach":"先生成落锤接触点；火星和音效读取同一个时间。"},
    {"need":"sparks","route":"self-built","approach":"从接触点发射粒子，先验证方向与衰减。"}
  ],
  "probe": {
    "start_frame": 24,
    "end_frame": 72,
    "needs": ["impact", "sparks"],
    "question": "火星是否在落锤时才出现？",
    "fallback": "缩短发射窗口，改用人工编排出射方向，再看同一帧段。"
  }
}
```

每个需求恰有一个决定：`registered` 必须对应唯一 `choices` 项，`self-built` 表示自建而不冒充已调用，`blocked` 记录无法执行的缺口，`omit` 仅限未被必要任务依赖的可选项。若 `getRunFocus` 有冻结的 `render_relations`，添加 `graph: { revision, digest, edges: [{id,needs}] }`，将每条 `relations` 关联必要需求。现有图谱管空间/绑定关系；落锤等时间事件继续走执行单原有的 `motion_contacts`/`motion_step_key` 交接，不将其假装成空间边。

3. 只对高风险点指定至多 3 秒的镜头**相对**帧段 `[start_frame,end_frame)`。可调用 `node scripts/director.mjs call recordRunTechnicalProbe --json '{"run_id":1,"key":"shot","ref":"deliverables/impact-test.mp4"}'`。服务严格解码验证帧数、帧率、零起点、时长，绑定本地视频哈希，同目标最多三次；文件按轮次另存。`getRunFocus.technical_planning.goals[].probe` 提供原件引用和声明帧段。它不进入正式交付批次，不会回应批注或验证审美；媒体验证也不证明该视频真的摄于声明范围内。已选择、提供方版本级使用回报、同批已绑定需求证据分别展示，不能互相冒充。`fallback` 只是下一路线建议，正式换路线需另建修订执行单保留旧计划与视频。
4. 正式结果仍走 `addRunBatch` 和原有验收；有必要缺口、缺少已规划的试拍、试拍文件被更改，或试拍原件直接冒充正式产物，不能完成技术验证。有效技术试拍不会改变正式批次的版本、前置依赖或审片游标。

### 审查池：先看 AI 原案，再查漏

不是必经新增流程，也没有新界面。普通镜头按原方式工作。复杂镜头在拆制作任务前，先由 AI 写一份短的制作判断（观众能看到什么、准备怎么做、哪些效果要检查）。不需要知道有哪些已登记工具。内容是可交给制作人员的方案摘要，不是模型私有推理。

- 用 `director.mjs call reviewRunShotJudgment --args-file ...`，传 `phase: "capture"`、`run_id`、`scene_id` 和 `proposal`。方案包含 `viewer_result`、`approach` 与 `effects`，效果项用 `key`、`kind`、`outcome`，按需给 `cause`、`region`、`preserve`、`check`。`kind: "permanent-contact"` 表示接触造成不可恢复的形变，其余效果填写 `other`。如果有意做夸张造型，可用 `treatment: "stylized"`，跳过这组写实提醒；已冻结的人手要求仍会提示。
- 原案只保存一次，不会被后续改写。审查池照常召回相关标准；即使零召回，也可以检查明确的冻结保留、排除和编导关系有没有列入，还有声明的局部永久变形是否遗漏起因、影响范围、应保留的状态或试拍方法。返回的 `sources` 可用原 ID 在 `covered_sources` 里标记已落实的项。
- 想留对照就用 `phase: "revise"`，传 `snapshot`、完整的更新方案与 `dispositions: [{id,decision,reason}]`。可以补上，也能说明理由后保留原案。不阻止制作，不换工具，不新加任何强制选型。用原 `getRunFocus`（`context --run ... --scene ...`）读 `shot_judgment` 比较前后。正式执行还是用原执行单。
- 所有开工前发现都是预测风险。规则不理解任意自然语言，不会从任意文字自动推断受力；若 AI 未声明形变类型且冻结规划没有要求，首版不猜有物理作用。标记一条要求为已覆盖也不代表视频真的做到。成片后仍通过原有审查池读取带帧证据的批次，不能把这份建议算成审片验收。

测试：`bun test tests/shot-judgment.test.ts` 验证未领取/未拆目标之前可以保留原案、查漏、修订或保留方案，以及普通工作流程不用调用此动作。

主体动作检查（按需）：AI 可为剧情动作镜头在原始判断里写 `motion_intent: "subject-action"`，并将动作效果标为 `kind: "subject-action"`。检查缺失的主体动作、局部/状态变化（region）、动作时序或触发关系（cause）及前中后实帧判据（check）。全图运镜、装饰粒子、字幕运动不是剧情动作的证据。对有意留白或纯运镜分别可标 `intentional-still`、`camera-only`，不强行增加动作，也不限定引擎或写实画风。该检查是开工前的预测性补漏，需要在真实产物的批次检查中由 AI 或人核实；不从参数或帧差自动推定表演质量。

### 跨镜头表演资产（可选）
沿用设计空间的版本与执行单，不增加界面入口。AI 先决定表演，再用 `applyDesignSpace` 的 `performance_plan` 操作保存：
- `assets`：稳定 ID、角色/道具/布景、自包含可编辑文件（交付目录的 JSON/SVG/GLB/BLEND/ZIP，单个最大64 MiB）、描述与命名状态通道。工作台把真实字节固定到内容寻址的本地快照，不会覆写旧资产。JSON 等格式的具体模型、依赖与插值由制作者负责；有外部纹理等依赖应打包，工作台不执行或自动解析任意文件。
- `shots`：镜头 slug、资产 ID、入口策略、镜头内动作关键点（完整状态，从第1帧到末帧）。`explicit` 必须说明首镜或跳切等原因；`inherit` 直接读取上一出现镜头的末态，不重复手抄。状态通道类型一致（数值、布尔、字符串或三维向量），不固定画风、引擎、骨架或运动曲线。
- 新建执行单验证文件摘要、文稿版本和各镜头帧范围，按真实分镜顺序解算初态、末态、来源镜头。通过 `getRunFocus` 的 `performance_assets` 只取当前镜头的冻结资产快照/状态；原生产项目与旧执行单保持版本。自动交付在制作前后检查选定镜头快照字节，不能证明渲染器实际采用了模型或动作，仍需实际画面/调用证据。含跨镜继承的局部返工进入原审查范围，提示关联镜头，不自动重渲。
- `{kind:"performance_plan",plan:null}` 可解除。空计划的旧项目完全沿用原流程。此为本地文件引用，备份设计状态不等同备份资产文件；迁移时须同时复制对应交付目录的内容寻址快照。工作台不是自动动画生成器。

### 先试关键动作、再扩展制作；跨镜头实证接续
- 对 AI 主动标记的高风险镜头，在现有 `technical_plan.probe` 中选择 3 秒以内的测试范围并设 `review_required: true`。先渲染真实局部视频，由 AI 或人观察后，通过 `recordRunTechnicalProbe` 提交 `review:{result:"pass"|"fail",observation:"具体观察"}`。工作台检查帧数、帧率、起点与文件签名，保留失败样本和改正版本；测试不计正式交付。当前失败/未试时只拦选中镜头的正式渲染与登记，其他独立镜头不因此被禁止（仍沿用一个活动小目标的调度）。`getRunBrief.risk_trials` 优先展示未通过的已声明试演。未声明该高风险检查时保持原工作流，工作台不猜测哪些镜头困难，也不代替创作判断。
- 逐镜渲染者可随 MP4/WebM 同批提交唯一 `*.performance.json`：schema 为 `forma-performance/v1`，run_id、scene_id、冻结 revision、video_sha256、frames、fps、actors（每个含 asset_id、asset_sha256、实际采样 initial 和 final）。该回执须由渲染端对本次动作采样，不从计划反抄。工作台核对实际文件、资产版本、完整通道及首末状态，自动记批次检查；发现不一致保留失败版，不允许手改检查。数值允许相对 1e-6 尺度误差；不以不同镜头的屏幕像素相等为标准。无回执只表示未实证，允许继续审片。
- `getRunFocus({review_neighbors:true})` 提供 `performance_continuity`，标明预览和最终组装实际选中批次，区分 planned、observed-match（回执状态一致）、mismatch、explicit-reset（有意跳切/重置）、unverified。最终组装仅检查实际指定的源批次，不借用历史正确版证明错误版；已提交的失配或变动回执不能结单。回执证明数据与视频绑定，不证明像素本身确实表达了演出，继续进行 AI/人工抽帧审片。
- 局部返工时，无关键点的继承镜头会原样传递起态，沿这些边提示后续镜头复核；遇到独立编排的终态停止传播，避免全片盲目重渲。工作台只建议复核，不生成新的表演或自动重拍。

### 针对性试拍，而不是统一的模板或固定引擎

AI 先从作品需求决定主路线，再选证据：真实空间结构可先观察灰模/线框、复杂材质先在同镜位做光色对照、文字/界面先做 320px 离散证据图、物理模拟先核对接触时刻及实际形变、循环作品先明确一个周期及帧时钟。对于同步节拍，先对账周期总帧数与拍点（例如 104 BPM 的 12 秒并非整数拍），严格时间关系由同一个场景时钟表达，不凭剪辑猜测。内容不同就选不同的验证方法；不要要求每镜都运行全部检查、固定帧率、采用统一光照或指定相同软件。

已有 `technical_plan.probe` 可选 `loop_check:true`，仅用于试拍范围本身正好是一个完整周期，原有 3 秒限制不变。登记试拍时直接从原件解码计算并绑定哈希，在 `getRunFocus.technical_planning` 给出真实接缝提示；审查人员仍按意图判断通过或失败。较长的正式循环可在现有 `frame-preview` 对整镜头执行只读量尺。量尺不能代替用户的视觉审片，也不会自动引入新执行门。

## 可选反向寻路（阶段 3）

AI 先确定同一对象的效果、维度、制作方式和真实现有输入；直接匹配缺上游时，可以调用 `findCapabilityPaths`。例如：

```json
{"goal":{"key":"impact","subject":"二维玻璃罩","effect":"ext:impact-sync","dimension":"2d","mode":"authored","outcome":"接触联动","output":"impact-track","inputs":["rigid-body-config"]},"exclude":[]}
```

如果本机登记了 Matter.js 和 Forma Motion 对应契约，返回的候选按拓扑排列：刚体配置 → 接触事件 → 冲击轨。每个候选包含现有 `capability_plan` 格式的 `query`、`choices`，可由 AI 审视后提交到 `planRunSteps`，并根据镜头归属填写 `scene_id`。未登记、输入缺失、排除、维度不符、循环、深度和搜索预算单独返回；缺口允许自制或补输入。只有同一对象内明确同型的输出能成为上游；不把 GLB 猜成 Vork 场景，也不把冲击轨当粒子路径。

最多 4 层、100 个候选状态、3 条候选，每项最多 6 个明确上游，仍受执行单 12 项需求边界约束。仅复用相同已声明产物，不能推定多输出工具已产生所有文件。没有历史成本数据时成本为 unknown。工具已登记、类型连通、入口文件存在和实际可运行是不同状态；对可信且版本吻合的部分入口提供轻量本机检查，其余保持 unknown。所有候选仍需 AI 检查语义、原件、环境并实际试跑，绝不会自动安装、执行、写使用记录或改变审美选择。


## 供给例：落罩扬尘、平面大标题与风吹标题

现有实现的两类扬尘输出不同，必须按实际输入选择。若只知道接触帧，已有冲击轨不等于粒子路径，仍需 AI 编写路径或补合法的落罩试演配置。

| 结果 | 实际入口 | 已有输入格式 | 输出格式 |
| --- | --- | --- | --- |
| `dust-emission`（二维、authored） | `forma-motion/dust-trajectories`：`shared/motion-score.ts` 的 `particleField` | `particle-path`（创作者编写的初始化与轨迹函数） | `particle-segments`，由调用者绘制 |
| `dust-emission`（二维、authored） | `forma-motion/shelter-dust-trial`：`scripts/live-preview.mjs` | `shelter-shot-config`，合法 `scene:"shelter"`、起止帧、`impact` 基准与候选 | `comparison-mp4`，仅该原镜头无声双栏试演 |
| `planar-graphics`（二维） | `forma-svg/planar-title` | `caption-text`（内容 + 创作者明确版式） | 可渲染的 `svg` |
| `ext:wind-title`（二维） | `forma-svg/wind-title-frame`：原生 `shared/sketch-wind.ts` / `sketch-scripts` | `wind-title-document`，合法且已有 wind 脚本的画布文档 | `sketch-frame`，可由下一步 `vector-sketch-frame` 输出 SVG |
| `ext:planar-preview`（二维） | `forma-svg/sketch-preview`：现有 SVG 草图输出执行单 | `sketch-render-request` | 无声 `mp4` / 首帧 `png`；仍需 Remotion 等环境 |

例如：

```json
{"goal":{"key":"dust","subject":"已内置落罩镜头","effect":"dust-emission","dimension":"2d","mode":"authored","outcome":"核验扬尘范围","output":"comparison-mp4","inputs":["shelter-shot-config"]}}
```

```json
{"goal":{"key":"title","subject":"平面大标题","effect":"planar-graphics","dimension":"2d","mode":"authored","outcome":"可编辑矢量标题","output":"svg","inputs":["caption-text"]}}
```

尚无上述合法输入时不要伪称已准备。三维粉尘、物理求解或任意新镜头不由此覆盖；SVG 伪厚度也不是三维模型。搜索有可用路线时仍可能显示其他被拒路线的缺口（`issues[].via`），不等于当前选中的路线也缺该输入。原型验证命令：`bun test tests/capability-supply.test.ts`；本机浏览器与 FFmpeg 已准备后，`bun tests/capability-supply-render-e2e.ts`（可追加一个新输出目录，实际使用原落罩镜头、原生 SVG 文字渲染、FFmpeg 解码并检查像素/文字边界）。验证文件只是技术证据，不是完整作品或物理真实性证明。

同时补齐已有硬边投光场景、照片模板、Aura 交互、FFmpeg 拼接等已知接口；其他手动登记本地配方（VRM、纸片 shader、卡点台、返工验收）按其真实边界提供契约，未登记的能力不会仅因 manifest 存在就参与寻路。手动登记可继续使用原 `register-capabilities.mjs`；不自动安装或调用外部工具。

## 指南检索和本地视频交付

两种需求复用 matchCapabilityNeeds 和 findCapabilityPaths。使用已有输入做匹配，需要从目标反查上游时再寻路。未采用的建议不填 usage，查到候选也不会修改项目。

|用途|effect|已有输入|目标输出|实际核验|
|---|---|---|---|---|
|网页指南|ext:web-guide-lookup|guide-query|guide-index|用 listGuides 搜关键词，核对 guides 内的标识、摘要。total 是全库总数。需要正文时另查文件|
|本地交付|ext:local-video-delivery|mp4|local-video-ref|核对成片、工作区交付目录、本机链接和文件内容。不给外网生成链接|

以下示例用于向 findCapabilityPaths 传入目标，目录中有可用的 FFmpeg 契约时可由 mp4-segments 反查拼接步骤。若已持有成片，将 inputs 改成 ["mp4"]。只在片段顺序、规格和成片验收要求明确后实际执行。

```json
{
  "goal": {
    "key": "deliver",
    "subject": "当前剪辑版本",
    "effect": "ext:local-video-delivery",
    "dimension": "any",
    "mode": "authored",
    "outcome": "提供可在本机读取的成片",
    "inputs": ["mp4-segments"],
    "output": "local-video-ref"
  }
}
```

本机检查返回 files-found 表示索引或目录存在。写入权限、实际成片和交付链接都需另验。missing 时核对配置和路径，避免创建错目录。空搜索结果可改词，缺少兼容契约时可自主选择其他方法。

muse-file-distribution 沿用旧标识，当前本地适配器版本为 local-1。回退到内置契约前检查来源、版本、类型和接通状态。显式空契约保持停用，自定义契约优先使用。用户自定义的分发服务不能只按历史标识转换。
