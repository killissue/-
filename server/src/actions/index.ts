import {semanticCategoryActions} from "./semantic-categories";
import {assembleActions} from "./assemble";
import publishedOrder from "./published-order.json";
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
import { resourcePackActions } from "./resource-packs";
import { mediaProviderActions } from "./media-provider";
import { productSpecActions } from "./product-spec";
import { graphicCompositionActions } from "./graphic-composition";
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

// 每个服务端动作组只注册一次。维护层不影响权限、执行顺序或创作选择。
export const layerLabels = {
  interaction:"用户交互", decision:"创作决策", production:"制作执行",
  design:"设计系统", resources:"能力与资源", infrastructure:"基础设施",
} as const;

const registry = {
  lci: {layer:"infrastructure", actions:lciActions},
  design: {layer:"production", actions:designActions},
  textReview: {layer:"interaction", actions:textReviewActions},
  collection: {layer:"interaction", actions:collectionActions},
  inbox: {layer:"interaction", actions:inboxActions},
  preferences: {layer:"interaction", actions:preferenceActions},
  presetsIndex: {layer:"resources", actions:presetsIndexActions},
  projects: {layer:"interaction", actions:projectActions},
  scenes: {layer:"production", actions:sceneActions},
  sceneResources: {layer:"production", actions:sceneResourceActions},
  reviewVideoEdit: {layer:"production", actions:reviewVideoEditActions},
  scriptRelationGraph: {layer:"decision", actions:scriptRelationGraphActions},
  colorSchemes: {layer:"design", actions:colorSchemeActions},
  runs: {layer:"production", actions:runActions},
  batches: {layer:"production", actions:batchActions},
  annotations: {layer:"interaction", actions:annotationActions},
  receipts: {layer:"infrastructure", actions:receiptActions},
  projectAddresses: {layer:"infrastructure", actions:projectAddressActions},
  capabilities: {layer:"resources", actions:capabilityActions},
  reviews: {layer:"interaction", actions:reviewActions},
  comparisons: {layer:"decision", actions:comparisonActions},
  lessons: {layer:"decision", actions:lessonActions},
  data: {layer:"infrastructure", actions:dataActions},
  reviewCases: {layer:"decision", actions:reviewCaseActions},
  designUnits: {layer:"design", actions:designUnitActions},
  intent: {layer:"interaction", actions:intentActions},
  annotationTags: {layer:"interaction", actions:annotationTagActions},
  designLibrary: {layer:"resources", actions:designLibraryActions},
  designResourceManagement: {layer:"resources", actions:designResourceManagementActions},
  resourcePacks: {layer:"resources", actions:resourcePackActions},
  mediaProvider: {layer:"infrastructure", actions:mediaProviderActions},
  runMode: {layer:"production", actions:runModeActions},
  designAuthoring: {layer:"design", actions:designAuthoringActions},
  designStack: {layer:"design", actions:designStackActions},
  debugLoop: {layer:"infrastructure", actions:debugLoopActions},
  relationDebug: {layer:"infrastructure", actions:relationDebugActions},
  storyboard: {layer:"production", actions:storyboardActions},
  capabilityIntake: {layer:"resources", actions:capabilityIntakeActions},
  unitVersions: {layer:"design", actions:unitVersionActions},
  designAdmin: {layer:"design", actions:designAdminActions},
  standardOverrides: {layer:"design", actions:standardOverrideActions},
  continuity: {layer:"design", actions:continuityActions},
  filmTypes: {layer:"design", actions:filmTypeActions},
  runFocus: {layer:"production", actions:runFocusActions},
  skillRelease: {layer:"resources", actions:skillReleaseActions},
  workflowCapabilities: {layer:"resources", actions:workflowCapabilityActions},
  humanTasks: {layer:"interaction", actions:humanTaskActions},
  libraryFavorites: {layer:"interaction", actions:libraryFavoriteActions},
  sceneTransitions: {layer:"production", actions:sceneTransitionActions},
  styleReverse: {layer:"decision", actions:styleReverseActions},
  shotControls: {layer:"production", actions:shotControlActions},
  shotRevisions: {layer:"production", actions:shotRevisionActions},
  sceneGuides: {layer:"production", actions:sceneGuideActions},
  reusableUnits: {layer:"design", actions:reusableUnitActions},
  palettePresets: {layer:"design", actions:palettePresetActions},
  selfCheck: {layer:"infrastructure", actions:selfCheckActions},
  storyStage: {layer:"production", actions:storyStageActions},
  directorReference: {layer:"decision", actions:directorReferenceActions},
  creativeDraft: {layer:"production", actions:creativeDraftActions},
  creativePath: {layer:"decision", actions:creativePathActions},
  imagination: {layer:"decision", actions:projectImaginationActions},
  collaboration: {layer:"interaction", actions:collaborationActions},
  creativeTrials: {layer:"decision", actions:creativeTrialActions},
  delivery: {layer:"interaction", actions:deliveryActions},
  keywordBridge: {layer:"decision", actions:keywordBridgeActions},
  creativeChain: {layer:"decision", actions:creativeChainActions},
  productSpec: {layer:"production", actions:productSpecActions},
  graphicComposition: {layer:"design", actions:graphicCompositionActions},
  semanticCategories: {layer:"decision", actions:semanticCategoryActions},
} satisfies Record<string,{layer:keyof typeof layerLabels;actions:ActionsModule}>;

type Group = keyof typeof registry;
type Module = (typeof registry)[Group]["actions"];
type Combined<M> = (M extends unknown ? (module:M)=>void : never) extends (module:infer I)=>void ? I : never;
const {actionGroups,actionLayers,implementations}=assembleActions(registry,publishedOrder);
export {actionGroups,actionLayers};

// 统一包装：每个动作包上参数层拒绝日志。
const wrappedActions: Record<string, ActionDefinition> = {};
for (const [name, def] of Object.entries(implementations)) {
  wrappedActions[name] = withParamRejectLog(
    name,
    def,
  ) as ActionDefinition;
}

export const Actions = wrappedActions as Combined<Module>;
