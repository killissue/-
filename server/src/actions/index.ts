// 导演台动作入口：合并所有动作组，做运行时重名检查，施加参数拒绝日志包装。
import { type ActionDefinition, type ActionsModule } from "../../../runtime/actions";
import { lciActions } from "../lci";
import { designActions } from "../design-space";
import { makeCollectionActions } from "../collections";
import { textReviewActions } from "../text-review";
import { audited, withParamRejectLog } from "./lib/audit";
import { preferenceActions } from "./preferences";
import { parseRunBatches, parseRunOutputs } from "./lib/run";
import { projectActions } from "./projects";
import { sceneActions } from "./scenes";
import { recipeActions } from "./recipes";
import { runActions } from "./runs";
import { batchActions } from "./batches";
import { annotationActions } from "./annotations";
import { projectAddressActions, reviewActions } from "./reviews";
import { capabilityActions } from "./capabilities";
import { receiptActions } from "./receipts";
import { comparisonActions } from "./comparisons";
import { lessonActions } from "./lessons";
import { inboxActions } from "./index-inbox";
import { presetsIndexActions } from "./presets-index";
import { dataActions } from "./data";
import { reviewCaseActions } from "./review-cases";
import { designUnitActions } from "./design-units";

const groups: Record<string, ActionsModule> = {
  lci: lciActions,
  design: designActions,
  textReview: textReviewActions,
  collection: makeCollectionActions(parseRunBatches, parseRunOutputs, audited),
  inbox: inboxActions,
  preferences: preferenceActions,
  presetsIndex: presetsIndexActions,
  projects: projectActions,
  scenes: sceneActions,
  recipes: recipeActions,
  runs: runActions,
  batches: batchActions,
  annotations: annotationActions,
  receipts: receiptActions,
  projectAddresses: projectAddressActions,
  capabilities: capabilityActions,
  reviews: reviewActions,
  comparisons: comparisonActions,
  lessons: lessonActions,
  data: dataActions,
  reviewCases: reviewCaseActions,
  designUnits: designUnitActions,
};

// 运行时重名检查：任意两组出现同名动作即启动失败
const seen = new Map<string, string>();
for (const [group, mod] of Object.entries(groups)) {
  for (const name of Object.keys(mod)) {
    if (seen.has(name)) {
      throw new Error(`动作重名：${name}（${seen.get(name)} 与 ${group}）`);
    }
    seen.set(name, group);
  }
}

const actionsImpl = {
  ...lciActions,
  ...designActions,
  ...textReviewActions,
  ...makeCollectionActions(parseRunBatches, parseRunOutputs, audited),
  ...inboxActions,
  ...preferenceActions,
  ...presetsIndexActions,
  ...projectActions,
  ...sceneActions,
  ...recipeActions,
  ...runActions,
  ...batchActions,
  ...annotationActions,
  ...receiptActions,
  ...projectAddressActions,
  ...capabilityActions,
  ...reviewActions,
  ...comparisonActions,
  ...lessonActions,

  // ----- 全量导出 / 导入 -----

  ...dataActions,

  // ----- 审查池案件（V0.1） -----

  ...reviewCaseActions,

  // ----- 设计单元（设计系统综合体第 2 期） -----

  ...designUnitActions,
} satisfies ActionsModule;

// 统一包装：每个动作包上参数层拒绝日志。
const wrappedActions: Record<string, ActionDefinition> = {};
for (const [name, def] of Object.entries(actionsImpl)) {
  wrappedActions[name] = withParamRejectLog(
    name,
    def as unknown as ActionDefinition,
  ) as ActionDefinition;
}

export const Actions = wrappedActions as typeof actionsImpl;
