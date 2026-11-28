# 执行单上下文接手

已有执行单时先用 `context` 读取现场。编号未知时查 `index`。用户说有新批注时直接用 `inbox`。

```text
node scripts/director.mjs index
node scripts/director.mjs context --run <执行单编号>
node scripts/director.mjs context --run <执行单编号> --scene <场景ID>
node scripts/director.mjs context --run <执行单编号> --full
node scripts/director.mjs inbox --run <执行单编号>
```

| 调用 | 返回 |
| --- | --- |
| `context` | 当前责任方和小目标、所用工具、最近决定、最新批次、前 3 条未解决批注、草图输出请求和最近双池结果 |
| `context --scene` | 增加指定场景的冻结规划、帧率和首帧位置 |
| `context --full` | 展开冻结计划、目标树、近期操作、验收依据和未解决批注。按 `read_more` 补读项目、完整批注或经验 |
| `inbox` | 返回新增、改版、追加讨论或状态变化的批注。按执行单推进本地游标 |
| `inbox --all` | 从头读取当前未解决的要求。若 `has_more=true`，下一页去掉 `--all` |

两种 `context` 输出均不推进批注游标。默认摘要中的 `truncated` 或 `omitted_annotations` 表示有额外内容。对草图输出任务，用 `sketch_requests` 找小目标 key，再用 `getSketchRenderRequest` 取提交时的版本。详见 [连续设计空间](连续设计空间.md)。

## 接手时核对

- 进度总数只计叶目标。小目标保留最后状态、工具、结果和证据，并显示较早省略数。完整摘要全局展开最近 8 条操作，每个目标保留最近 500 条历史更新。
- `running` 代表最后一次回报。恢复时查看当前文件和实际进程，未持久化的用户决定以会话为准。
- `frozen_plan` 保存建单时的规划。漂移比较文案、画幅与帧率、场景、能力、检查、配方引用哈希和命中经验，排除生成时间与执行收据。外部文件另行核对。
- 核对批注的 `req_version`、`handled_req_version` 和 `stale_handling`。新批次回应须指向当前要求版本；历史批次缺版本时保持未知。摘要提供讨论与已解决批注的省略计数。
- 验收项的总数来自冻结计划，结果来自实际回写。去审片页看媒体和用户确认。用户审阅状态与 AI 完成状态各自保留。
- 需要字段定义时用 `node scripts/director.mjs actions --name <动作名>`。需要制作或排错依据时查 [经验资源库](经验资源库检索.md)。

[首次接手验证与历史证据](../deliverables/architecture-review-r5-v1/AI接手说明.md) · [当前系统架构](架构评估与优化.md)

## 在任务导图记录实际使用的 Skill 与能力

实际使用后，给 `updateRunStep` 增加 `usage`，例如 `[{"slug":"my-skill","kind":"skill"},{"slug":"my-renderer","kind":"capability"}]`。`slug` 来自能力登记；Skill 需要已标为 Skill／Skill 包或有 Skill 接口。命中关键词、预填工具和待开始状态都不算使用。系统保存当时的登记名称、版本与上报时间。`execute-goal.mjs` 的执行规格也接受同名字段，在成功并通过既有产物检查后随结果写入。没有上报的外部调用不会自动被识别。
