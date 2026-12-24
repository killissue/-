# 画布 AI 创作回执：按需展开

原动作、界面和默认完整回执不变。以下显式参数用于 AI 或大批量操作，不强制任何创作流程，也不删除历史信息。

## 建项→扩散→推荐（只在需要扩散时）

```json
{"action":"createProject","args":{"goal":"智能水杯产品宣传 玻璃质感 动效编排","diffusion_hints":true,"view":"compact"}}
```

- 建项仍生成空白 v1，不自动决定风格或调用模型。短回执保留资源阶段指引和最相关的风格候选，并默认将候选词表限制为最多 8 个、受字节预算约束的词；每词保留一个来源。
- `keyword_has_more=true` 表示当前存在显式词表检索能展开的额外候选；`keyword_read_more` 是可直接调用的请求。若需要常规词表，显式 `keyword_hints:{compact:false}`；不需要词表则 `keyword_hints:false`。其他已有支持词表的动作（领单/创建执行单）也可传 `keyword_hints:{compact:true}`。再次请求同一模式时可继续用 `known_revision` 避免重复词表。
- 申请扩散提示时，`diffusion_hint.revision=0` 是新项目的初始扩散修订号；无需先读取空快照即可提交一次明确决定，服务端仍严格校验预期修订号。

例如上一条返回 `id=17`，选择玻璃风格后：

```json
{"action":"updateProjectDiffusion","args":{"project_id":17,"expected_revision":0,"view":"compact","fields":{"style":{"status":"filled","value":"玻璃质感产品演示","ref":"styles/glass-studio"}}}}
```

- 紧凑更新回执的 `changes.fields` 是**真实变化**的已保存格（包括完整输入值），相同值不重发；目标变化导致重置时，`removed_fields` 列出清除的旧格，约束/问题/片型变更只在必要时回传。
- `summary` 只含状态、实际计数和当前修订；`style_summary` 包含最多三个真实候选、选中的 ref 和是否可进一步展开。完整快照与风格家族地图省略，不等于数据缺失。按 `read_full` 原样调用会取回完整数据。
- 只读紧凑视图 `getProjectDiffusion {project_id:17,view:"compact"}` 附短文字预览及截断标记；原始值一直保存在完整快照中。
- 需要推荐时按紧凑回执中的 `read_more` 调用 `recommendForProject {project_id:17,view:"compact"}`。不需要推荐时跳过；完整推荐可自行指定/使用默认模式。

## 项目查找与分页

```json
{"action":"listProjects","args":{"fields":"summary"}}
```

- 旧的 `listProjects {}` 仍返回原有完整 `projects`，供人操作及现有客户端继续使用。
- **仅显式 summary 模式**使用 `project_summaries`，`projects=[]` 不是「无项目」。摘要保留 ID、名称、目标节选、帧率、片型、项目状态、最近文稿版本及近期时间；截断名称/目标有独立标记。详情用 `getProject {id,include_history_body:false}`。
- `limit`（1–50，摘要默认 8）是每页上限；`offset` 为起点。以字节预算为先，摘要实际条数可能少于请求上限。始终按 `page.next_offset` 翻页，`has_more=false` 即结束；不会跳过被借位到后续页的记录。
- 完整模式也支持显式分页 `listProjects {fields:"full",limit:10,offset:0}`。

## 真实动作回归

`tests/canvas-compact-receipts.test.ts` 使用临时账本和真实服务动作，以 JSON 序列化 UTF-8 字节数对照，不含 HTTP 信封或模型 token 估计。35 个带较长目标的项目：完整列表 91,345 B，首个摘要页 2,739 B，实际分页无遗漏。智能水杯案例：常规建项、读取空扩散、更新、推荐 7,255 B；显式紧凑建项、直接更新、紧凑推荐 2,848 B（约减少 61%，一次读取省去）。大文本或额外显式数据会影响实际大小，不能把这一样本当成所有请求都低于 3 KB 的承诺。
