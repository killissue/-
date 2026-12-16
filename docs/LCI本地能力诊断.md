# LCI 本地能力诊断

入口为「项目 → 能力与资料 → 贡献诊断」，审片底部的「能力库」窗口也提供同一视图。诊断使用本机数据。采集开关通过 Forma 偏好保存。

## 实现位置

| 现状和入口 | 实现 |
|---|---|
| 执行状态和交付 | `server/src/actions.ts` 的 `startRun`、`addRunBatch`、`acceptRunBatch` |
| 实际调用事件 | `drizzle/0022_lci_events.sql`、`shared/lci-event.mjs`、`recordLciEvents` |
| 本地统计和证据 | `server/src/lci.ts` 的 `getLciDiagnostics` |
| 采集端 | `scripts/67js.mjs` 的执行单调用、`scripts/execute-goal.mjs` 的 `diagnostic` 规格、`scripts/render-sketch.mjs` 的实际渲染及媒体核验 |
| 能力库面板 | `client/src/LciDiagnostics.tsx` |

工具结束事件引用实际生成并核对的产物，父项表示工具确实消费的输入。批次发布与人工验收以 Forma 已经保存的批次记录为准。已发布候选可以同时有多个。只有验收批次对应的成片及其已知上游产物计入验收采用。曾经验收的批次仍可追溯。

一次执行的身份由执行单和尝试编号组成。开始和结束分别存储，重复提交幂等。关闭采集后，已经写入的开始事件仍允许结尾落盘。临时提交失败时，适配器保留 `data/lci-pending/<尝试编号>.json`，通过 `node scripts/director.mjs call recordLciEvents --args-file <路径>` 重试。异常终止可能留下未结束的调用，界面明示该状态。事件随 SQLite 和全量 JSON 备份保存。

通用命令的 `diagnostic` 用 `{ "tool": "remotion", "version": "4.0.543", "task_type": "motion-composition", "environment": "win32-edge" }` 这种结构提供已核对的版本与分类。未知版本使用 `null`，底层参数和提示词不进入事件。

## 指标口径

- 成功率按完成的工具调用统计，原始观测值和 Beta(1,1) 平滑值分别展示。
- 能力登记将已结束的观测调用与记录了实际使用的小目标分开统计。同一个工具调用可能也记在一个小目标里。工作台打开与执行单关联的 3D 影棚后，实际开始渲染的预览由 67js 记录结果。
- 耗时按任务类别、版本、运行环境及计时口径分组。成功且有实测耗时的样本参与均值与 EWMA(0.2)。缺失的耗时或 Token 显示暂无数据。
- 协作以可追溯的产物输入关系计数。首版保留分项和证据入口，样本少时显示观察。调度器继续使用现有流程。
- 常规采集和统计均由本地代码完成。模型上下文按需查数据，无自动附带事件全文。

## 真实样例和复验

历史样例来自当时的 #9（Three.js 帧序列交给 Remotion）与 #14（67js 引擎计时）。导入脚本 `scripts/lci-load-samples.mjs` 需对应执行单和证据仍在目标数据库中。当前数据可以直接查询。

```powershell
node scripts/director.mjs call getLciDiagnostics --json '{}'
node scripts/director.mjs actions --name getLciDiagnostics
```

`node tests/lci-render-benchmark.mjs <含执行单14的SQLite备份>` 在独立数据库上针对同一配方交替切换采集，对各三次实际 67js 渲染记录端到端耗时，并核对开启时的六条事件。样本较少，浏览器启动和渲染轮询噪声会影响中位数，结果用于首版性能复核。
