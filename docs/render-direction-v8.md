# Forma · 剧情影棚 V8：渲染能力产品化

V8 把已合入的 V6/V7 能力接到正式剧情影棚、资源库、预览、导出和能力检索。旧场景默认不启用这些字段，画面与无声导出保持原路径。不规定 AI 必须走某套创作流程。

## 工作台入口

剧情影棚时间轴上方始终显示渲染方向是否启用、当前预览档位和声音层数。`quality: auto` 时显示实际运行的草稿/均衡/精细，并提示最终导出固定走精细档。细参仍折叠在「渲染品质与环境声」里。

空间影响场、粒子转化或 V7 后期启用后，路径追踪入口会停用，并说明这些效果只支持原生光栅。环境声从资料库添加，搜索与收藏置顶与模型库一致；某一层音源缺失、资源包未安装或指纹失效时，界面指出该层编号。

AI 继续用 `getStoryStage`（`director:true` / `preview` / `sample_seconds`）、`patchStoryStage` 和 `operateCreativeDraft` 的 `patch_stage`。读取影棚时附带操作说明，不新增强制步骤。

## 能力检索

| slug | 用途 |
| --- | --- |
| `forma-spatial-stage` | 空间影响场、独立影响轨、对象响应、文本/几何/GLB 粒子转化与蒙皮表面跟随 |
| `forma-render-direction` | 渲染方向、自动预览画质、环境声联动、固定精细档光栅导出 |

两项都可与纸墨人物（含苔青）、既有镜头和骨骼自由组合。路径追踪仍是短时试片通道。

## 试片

可运行示例见 [examples/v8-render-trial](../examples/v8-render-trial/README.md)。输出目录默认 `work/v8-render-trial`。

## 验证

```sh
npm run typecheck
npm run architecture:check
npm test
npm run build
node tests/ui-smoke.mjs
node_modules/.bin/bun test tests/v8-render-productization.test.ts tests/render-direction.test.ts tests/story-stage-export.test.ts
node examples/v8-render-trial/render.mjs work/v8-render-trial
```

本轮实测：`typecheck`、`architecture:check` 通过；全量 `npm test` 873 通过、9 项可选运行时跳过、0 失败；`npm run build` 与 `node tests/ui-smoke.mjs` 通过。试片 `work/v8-render-trial/moss-valley-letter.mp4` 为 960×540、12 fps、48 帧、H.264 + AAC，项目为新建独立工程，未重渲染旧作。`action-contract.json` 已重刷，`action-contract-additions.json` 恢复零豁免。
