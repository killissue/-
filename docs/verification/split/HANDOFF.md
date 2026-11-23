# 拆分接手说明（给编码助手）

项目（开发版，2026-11-22 起）：`C:\Users\17796\Desktop\director-desk`

原位置 `C:\Users\17796\Documents\Codex\2026-11-15\x\outputs\director-desk` 保留为备份，含真实业务数据 `data/`，不再改动。开发版不带 `data/`，首次启动时自动导入 `handover/02-*.json`。两份都使用 18735 端口，不能同时运行。
完整方案：`docs/架构评审与拆分方案-2026-11-22.md`（第 3、5、6 节）

## 规则

1. **只搬不改**：从 `server/src/actions.ts` 原文切出代码，只补 `export` 和 import。动作名、描述、zod schema、handler 逻辑、动作在 `actionsImpl` 中的展开顺序都不变。
2. 每组写成 `export const xxxActions = { ... } satisfies ActionsModule;`，在 `actionsImpl` 原位置用 `...xxxActions` 展开。
3. 依赖方向：`actions/lib/*` 只依赖 `../../schema`、`shared/`、`runtime/actions`；动作组只依赖 `lib/`。禁止反向 import `../actions`。
4. 保留 `server/src/actions.ts` 作为对外入口，`runtime/`、`client/src/api.ts`、`tests/` 的导入路径不动。
5. 每完成一组都跑验证，全部通过后再做下一组；失败先回退该组。
6. 不改 `tests/fixtures/action-contract.json`（108 个动作的契约快照）。除非用户明确同意改接口。

## 验证（每组）

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\split-baseline.ps1 -Label after-<组名>
```

通过标准：typecheck / test / build 退出码都为 0；69 个测试全部通过（新增测试另计）；`action names and request/response contracts match the recorded snapshot` 为 pass。

## 进度

| 步骤 | 状态 |
| --- | --- |
| 0 基线：备份、契约快照、基线脚本 | ✅ 完成，69 pass，108 个动作 |
| 1 `lib/audit.ts`、`lib/parse.ts`、`preferences.ts`、`lessons.ts` | ✅ 已替换，由 after-step-2 一并验证通过 |
| 2 capabilities + recipes（3D 配方、配色） | ✅ 18:14 替换，`after-step-2-2026-11-22T18-17-16`：typecheck/test/build 全部 exit 0，69 pass / 0 fail，契约快照 pass；`actions.ts` 7262 行；前端包体积与基线一致。回滚点：`data/backups/source-after-step-1-2026-11-22T18-14.zip` |
| 3 receipts + comparisons | ✅ after-step-3，69 pass；commit 2742ad63（1–3 组合并提交） |
| 4 projects + scenes（lib/project、lib/scene、lib/lesson、lib/presets） | ✅ after-step-4，69 pass，3680 行；commit 6c8bfbd7 |
| 5 runs + batches（lib/task-pack） | ✅ after-step-5，69 pass，2311 行；commit b124e006 |
| 6 annotations + reviews（新增 projectAddressActions、tests/fixtures/action-order.json 顺序快照） | ✅ after-step-6，70 pass，1701 行；commit 1d7e9ab3 |
| 7 inbox + presets-index | ✅ after-step-7，70 pass，1173 行；commit a02d33bd |
| 8 data（导入导出、日志） | ✅ after-step-8，70 pass，106 行；commit 57674dac |
| 9 收尾：`actions.ts` 只做转发（3 行），`actions/index.ts` 合并 + 运行时重名检查 + withParamRejectLog | 🟡 19:45 完成代码（Kiro 额度用完后由 Quick 接手）。清理了生成器嵌进组文件的展开：annotations（receipt）、comparisons（lesson）、scenes（recipe）、presets-index（10 个），index.ts 补上 recipeActions、lessonActions。静态检查：86 个本地动作 + 22 个外部动作 = 108，顺序与 action-order.json 一致，组文件之间无互相引用。回滚点：`data/backups/source-before-final-fix-2026-11-22T19-45.zip`。**待双击 verify-split.cmd（验证通过会自动提交）** |
| 5 前端 `App.tsx` 拆分 | 待做，见方案第 4 节 |

## 待办（拆分中发现，未处理）

- `lib/project.ts` 与 `lib/scene.ts` 互相 import（循环依赖）。目前测试通过，但顶层常量互相引用时有初始化顺序风险，建议把共用部分下沉到新文件。
- 生成器 `work/split_gen.py` 及 Kiro 的 `work/gen_step*.py` 有展开行被吞的 bug，拆分已完成，可删除或移到 `scripts/dev/`（优化项 4）。
- `work/split-step*/` 暂存目录可删除。
- 优化清单 1–8 见对话记录，尚未开始。

## 第 2 组分析（行号按第 1 步之后的 actions.ts）

> 暂存版已生成：`work/split-step2/server/src/...`。`lib/parse.ts` 新增了 `asRecord`，因为 hash、recipe3d、color 都依赖它。静态检查结果：每个文件都没有缺失导入、没有未使用的导入；77 个本地动作一个不少；所有迁出的代码块与原文逐字一致，只多了 `export`。替换方法：在 after-step-1 验证通过后，把这 8 个文件复制到项目对应路径，再跑 `split-baseline.ps1 -Label after-step-2`。

动作：`listCapabilities` `upsertCapability` `deleteCapability`（约 6491–6635）；`listRecipes3d` `upsertRecipe3d` `deleteRecipe3d`（4556–4724）；`listColorSchemes` `importColorScheme` `createColorScheme` `deleteColorScheme`（4725–4833）。

需要先抽出的 lib：

| 文件 | 符号 | 注意 |
| --- | --- | --- |
| `lib/hash.ts` | `stableStringify`、`sha256Hex`、`recipeContentHash`、`hashRecipeJsonString`、`recipeRowHash`、`evidenceHashMatches`、`recipeTableDiff`、`recipeDiffSummary`、`packFingerprint` | 任务包和回执也用，整体搬 |
| `lib/capability.ts` | `ifaceSchema`、`capOut`、`capabilityOut`、`capabilityInput`、`parseInterfaces`、`capabilityNameBySlug` | `capabilityInput` 被预置能力常量用了 7 处 |
| `lib/recipe3d.ts` | `validateRecipe3d`、`parseRecipeJson`、`recipe3dCountsSchema`、`recipe3dOutSchema`、`recipe3dOut` | `parseRecipeJson`、`validateRecipe3d` 也被回执导入和导入导出用 |
| `lib/color.ts` | `COLOR_CORE_ROLES`、`parseRoleMap`、`validateColorScheme`、`colorSchemeOutSchema`、`insertColorScheme`、`resolveColorSchemeInput`、`colorSchemeImportRequest`、`colorSchemeOut` | `colorSchemeOut` 也被导入导出用 |

## 回滚

- 源码：`data/backups/source-before-split-2026-11-22T17-20-53.zip`
- 数据库：`data/backups/before-split-2026-11-22T17-20-53.db`
- 建议先 `git init` 并提交一次，之后每组单独提交。
