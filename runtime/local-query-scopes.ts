import { derivedQueryScopes, type DerivedQueryScope } from "../shared/local-query-scopes";

const human = new Set([
  "createRun", "queueSketchRender", "planRunSteps", "claimRun", "handoffRun", "startRun", "completeRun", "failRun",
  "deleteRun", "deleteProject", "addRunBatch", "acceptRunBatch", "updateAnnotationRequirement",
  "setAnnotationStatus", "draftIntentContract", "confirmIntentContract", "adjustIntentContract",
  "planChange", "recordChangeResult", "resolveChangeRequest", "revertChange", "proposeCapability", "resolveCapabilityProposal",
]);
const capability = new Set(["deleteRun", "deleteProject", "upsertCapability", "deleteCapability", "seedPresets"]);
const resources = new Set(["deleteRun", "deleteProject"]);

export function changedDerivedScopes(action: string, explicit: ReadonlySet<string>): DerivedQueryScope[] {
  if (action === "importAll") return [...derivedQueryScopes];
  return derivedQueryScopes.filter(scope => explicit.has(scope) || (
    scope === "human-tasks" ? human.has(action) :
      scope === "capability-usage" ? capability.has(action) : resources.has(action)
  ));
}
