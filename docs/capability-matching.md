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

- 对已存在且 slug／版本／来源吻合的旧记录，默认读取同版本内置契约；本地自定义契约优先，显式 `contracts: []` 禁用该记录的结构化匹配。版本或来源变化时，不继承旧版自定义契约。
- 新环境按实际已有工具登记。浏览器 SVG 路线可用 `node scripts/register-capabilities.mjs forma-svg` 登记一次；这是登记，不安装依赖。不存在于登记表的外部工具不会默认出现。
- 输出 GLB 的上游与需要 GLB 的下游可以配合，但不能把 GLB 当 Vork 场景。候选的 `missing_inputs` 明确指出仍需编写场景等准备工作。
- 缺少已登记可复用工具时，保留缺口而非自动换用二维或近义效果。比如接触事件可共享，火星不是灰尘，刚体不产生永久形变。
- 设计资料、已挂载 Skill、历史经验继续从原入口取用，独立作为创作参考；首版不把它们伪装成可执行契约，也不按历史使用次数自动选风格。没有新增自动语义回退。

## 把上一步的产物交给下一步

可在现有能力的 `contracts` 中使用稳定的 `ext:…` 类别（如 `ext:liquid-bake`），不必改代码枚举。需求和契约按同一类别 ID 匹配，而不是扫描「焦糖」等描述文本。类别是能力的结果，材质和工具名仍然不等于结果。未能界定时用 `custom` 留缺口，它不能注册成万能契约。

例：同一个镜头目标下，前一项 `bake` 写 `output: "fluid-mesh-cache"`；后一项 `shot` 写 `inputs_from: [{"need":"bake","format":"fluid-mesh-cache"}]`，要求它的候选明确接收该格式。规划记录顺序，拒绝未知、倒序、类型不合或重复上游。候选显示 `waiting-upstream`；不能把未来文件说成已存在。首版串联限同一制作小目标内，不做全项目自动编排。

## 允许预览，必需结果未交证据不能结单

- 新保存的结构化计划自动将 `priority: "required"` 的结果纳入验收。AI 从用户明确要求与作品必需条件决定优先级。optional 仍可探索，不拦结单（若成为必需结果的输入，则需要同批上游证据）。旧执行单不补加门槛。
- 分批预览仍可发送；新单的人工验收和结单均检查最新批次。不能用旧批次证据或把可播放 MP4 当液体缓存。`getRunBrief.capability_acceptance` 列出已登记数及缺项；文件在验收、结单时复核。没有合适的已登记能力仍允许自建；看同样的产物证据，不把自建伪记成现有技能调用。
- 每份证据通过 `addRunBatch.capability_evidence` 提交 `{goal_key,need,ref,note,inputs?,render_receipt?}`，ref 和回执文件均须在当批 outputs 中。材质证据由视觉静帧/视频和人可读说明组成，不自动判断美观。需要时人类验收批次的机制保持不变。
- 便携烘焙清单：`{"format":"forma.mesh-cache@1","scene_id":"shot","fps":24,"start_frame":0,"frames":[{"file":"0000.glb","sha256":"…"}]}`。逐镜头、同一目录，覆盖该镜头在冻结计划中的全部帧；内嵌 GLB 顶点数据与每帧 SHA-256 必须一致。短镜头试点上限 600 帧、192 MiB 验证数据。
- 消费端可用 `scripts/lib/mesh-cache-reader.mjs` 的 `renderMeshCache` 读取并验证逐帧字节，调用真实 draw/编码回调；然后登记带缓存清单、帧摘要和视频摘要的回执。服务核对的是缓存格式、完整性及已声明渲染的输入/输出绑定；不是流体物理真实性、审美或对任意渲染器的自动监控。此版没有安装液体求解器。
- 使用标准 `deliver-video.mjs` 提交带证据的批次；用 `execute-goal.mjs` 时可在 `delivery.options.batch` 中填 `capability_evidence` 和附加非视频证据 outputs。

## 验证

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
