import { shotRevisionActions } from "./shot-revisions";
import {creativeChainActions} from "./creative-chain";
import {keywordBridgeActions} from "./keyword-bridge";
import {deliveryActions} from "./lib/delivery";
import {creativeTrialActions} from "./creative-trials";
import { collaborationActions } from "./collaboration";
import { projectImaginationActions } from "./project-imagination";
import { creativePathActions } from "./creative-path-brief";
import { creativeDraftActions } from "./creative-draft-operation";
import { directorReferenceActions } from "./director-reference";
import { storyboardActions } from "./storyboard";
import { storyStageActions } from "./story-stage";
import { relationDebugActions } from "./relation-debug-loop";
import {scriptRelationGraphActions} from "../design-space";
// Forma 动作入口：合并所有动作组，做运行时重名检查，施加参数拒绝日志包装。
import { type ActionDefinition, type ActionsModule } from "../../../runtime/actions";
import { lciActions } from "../lci";
import { designActions } from "../design-space";
import { makeCollectionActions } from "../collections";
import { textReviewActions } from "../text-review";
import { audited, withParamRejectLog } from "./lib/audit";
import { libraryFavoriteActions } from "./library-favorites";
import { sceneTransitionActions } from "./scene-transitions";
import { preferenceActions } from "./preferences";
import { parseRunBatches, parseRunOutputs } from "./lib/run";
import { projectActions } from "./projects";
import { sceneActions, sceneGuideActions } from "./scenes";
import { sceneResourceActions } from "./scene-resources";
import { reviewVideoEditActions } from "./review-video-edit";
import { colorSchemeActions, palettePresetActions } from "./color-schemes";
import { runActions } from "./runs";
import { batchActions } from "./batches";
import { annotationActions } from "./annotations";
import { projectAddressActions, reviewActions } from "./reviews";
import { capabilityActions } from "./capabilities";
import { receiptActions } from "./receipts";
import { comparisonActions } from "./comparisons";
import { lessonActions } from "./lessons";
import { humanTaskActions, inboxActions } from "./index-inbox";
import { presetsIndexActions } from "./presets-index";
import { dataActions } from "./data";
import { reviewCaseActions } from "./review-cases";
import { designUnitActions } from "./design-units";
import { intentActions } from "./intent";
import { annotationTagActions } from "./annotation-tags";
import { designLibraryActions, designResourceManagementActions } from "./design-library";
import { runModeActions } from "./run-mode";
import { designAuthoringActions, unitVersionActions } from "./design-authoring";
import { designStackActions } from "./design-stack";
import { debugLoopActions, selfCheckActions, standardOverrideActions } from "./debug-loop";
import { continuityActions } from "./continuity";
import { filmTypeActions } from "./film-types";
import { capabilityIntakeActions } from "./capability-intake";
import { runFocusActions } from "./run-focus";
import { skillReleaseActions } from "./skill-release";
import { designAdminActions } from "./design-admin";
import { workflowCapabilityActions } from "./workflow-capabilities";
import { reusableUnitActions } from "./reusable-units";
import { shotControlActions } from "./shot-controls";
import { styleReverseActions } from "./style-reverse";

// 收藏动作组只实例化一次，分组清单与合并展开共用同一份对象。
const collectionActions = makeCollectionActions(parseRunBatches, parseRunOutputs, audited);

// 分组清单：用于重名检查和 tests/action-contract.test.ts 的一致性检查（分组动作数之和必须等于 Actions 动作数）。
export const actionGroups: Record<string, ActionsModule> = {
  lci: lciActions,
  design: designActions,
  textReview: textReviewActions,
  collection: collectionActions,
  inbox: inboxActions,
  preferences: preferenceActions,
  presetsIndex: presetsIndexActions,
  projects: projectActions,
  scenes: sceneActions,
  sceneResources: sceneResourceActions,
  reviewVideoEdit: reviewVideoEditActions,
  scriptRelationGraph: scriptRelationGraphActions,
  colorSchemes: colorSchemeActions,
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
  intent: intentActions,
  annotationTags: annotationTagActions,
  designLibrary: designLibraryActions,
  designResourceManagement: designResourceManagementActions,
  runMode: runModeActions,
  designAuthoring: designAuthoringActions,
  designStack: designStackActions,
  debugLoop: debugLoopActions,
  relationDebug: relationDebugActions,
  storyboard: storyboardActions,
  capabilityIntake: capabilityIntakeActions,
  unitVersions: unitVersionActions,
  designAdmin: designAdminActions,
  standardOverrides: standardOverrideActions,
  continuity: continuityActions,
  filmTypes: filmTypeActions,
  runFocus: runFocusActions,
  skillRelease: skillReleaseActions,
  workflowCapabilities: workflowCapabilityActions,
  humanTasks: humanTaskActions,
  libraryFavorites: libraryFavoriteActions,
  sceneTransitions: sceneTransitionActions,
  styleReverse: styleReverseActions,
  shotControls: shotControlActions,
  shotRevisions: shotRevisionActions,
  sceneGuides: sceneGuideActions,
  reusableUnits: reusableUnitActions,
  palettePresets: palettePresetActions,
  selfCheck: selfCheckActions,
  storyStage: storyStageActions,
  directorReference: directorReferenceActions,
  creativeDraft: creativeDraftActions,
  creativePath:creativePathActions,
  imagination:projectImaginationActions,
  collaboration:collaborationActions,
  creativeTrials:creativeTrialActions,
  delivery:deliveryActions,
  keywordBridge:keywordBridgeActions,
  creativeChain:creativeChainActions,
};

// 运行时重名检查：任意两组出现同名动作即启动失败
const seen = new Map<string, string>();
for (const [group, mod] of Object.entries(actionGroups)) {
  for (const name of Object.keys(mod)) {
    if (seen.has(name)) {
      throw new Error(`动作重名：${name}（${seen.get(name)} 与 ${group}）`);
    }
    seen.set(name, group);
  }
}

const { matchCapabilityNeeds, findCapabilityPaths, ...existingWorkflowCapabilities } = workflowCapabilityActions;

const {listSketches,...existingDesignActions}=designActions;
const { recordRunTechnicalProbe, reviewRunShotJudgment, ...existingRunActions } = runActions;

const actionsImpl = {
  ...lciActions,
  ...existingDesignActions,
  ...textReviewActions,
  ...collectionActions,
  ...inboxActions,
  ...preferenceActions,
  ...presetsIndexActions,
  ...projectActions,
  ...sceneActions,
  ...colorSchemeActions,
  ...existingRunActions,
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

  // ----- 意图契约与受控修改（意图内核 P0） -----

  ...intentActions,

  // ----- 批注分类标签（审查池 V0.2） -----

  ...annotationTagActions,

  // ----- 设计资料库管理 -----

  ...designLibraryActions,

  // ----- 执行模式（双模式第一阶段） -----

  ...runModeActions,

  // ----- 设计系统与单元维护（综合体第 3 期） -----

  ...designAuthoringActions,

  // ----- 项目设计系统栈（综合体第 4 期） -----

  ...designStackActions,

  // ----- 双模式第二、三阶段：调试闭环与极速闭环 -----

  ...debugLoopActions,

  // ----- 双模式第四阶段：能力沉淀；单元历史版本与回退 -----

  ...capabilityIntakeActions,
  ...unitVersionActions,

  // ----- 设计系统管理界面（综合体第 5 期） -----

  ...designAdminActions,

  // ----- 判断标准推翻记录 -----

  ...standardOverrideActions,

  // ----- 规划阶段的连贯与节奏检查 -----

  ...continuityActions,

  // ----- 项目类型与按类型推荐 -----

  ...filmTypeActions,
  ...runFocusActions,
  ...skillReleaseActions,
  ...existingWorkflowCapabilities,
  ...humanTaskActions,
  ...libraryFavoriteActions,
  ...sceneTransitionActions,
  ...sceneGuideActions,
  ...reusableUnitActions,
  ...palettePresetActions,
  ...sceneResourceActions,
  ...reviewVideoEditActions,
  ...selfCheckActions,
  ...scriptRelationGraphActions,
  ...relationDebugActions,
  ...storyboardActions,
  ...designResourceManagementActions,
  ...storyStageActions,
  ...directorReferenceActions,
  ...creativeDraftActions,
  ...creativePathActions,
  matchCapabilityNeeds,
  recordRunTechnicalProbe,
  reviewRunShotJudgment,
  ...projectImaginationActions,
  ...collaborationActions,
  ...creativeTrialActions,
  listSketches,
  ...deliveryActions,
  ...keywordBridgeActions,
  ...creativeChainActions,
  ...styleReverseActions,
  ...shotControlActions,
  ...shotRevisionActions,
  findCapabilityPaths,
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
