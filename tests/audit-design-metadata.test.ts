import { expect, test } from "bun:test";
import { auditDesignMetadata } from "../scripts/audit-design-metadata";
import type { RegistryUnit } from "../server/src/design-registry";
import { unitManifestSchema } from "../shared/design-unit";

const unit = (system_id: string, id: string, extra: Record<string, unknown>, origin: RegistryUnit["origin"] = "manifest"): RegistryUnit => ({
  system_id, origin, dir: "", ref: "", content_hash: "",
  manifest: unitManifestSchema.parse({ schema: "director-unit/v1", kind: "guide", id: `guides/${id}`, name: id, version: "1.0.0", source: {}, ...extra }),
});

test("DKC-002 aggregate audit counts current declared units without inventing fields", () => {
  const units = [
    unit("core", "unedited", {}),
    unit("video-vfx", "declared", { constraint: "preferred", preferred_for: ["explainer"], parameters: [] }),
    unit("gsap", "deprecated", { status: "deprecated", constraint: "required" }),
    unit("core", "projected", { constraint: "preferred" }, "catalog"),
  ];
  const before = JSON.stringify(units);
  const result = auditDesignMetadata({ units, vendored: [], systems: [], issues: ["fixture problem"] });
  expect(result.total).toBe(2);
  expect(result.systems).toEqual({ core: 1, "video-vfx": 1 });
  expect(result.coverage).toEqual({ level: 0, constraint: 1, semantic: 0, parameters: 0, evidence: 0, preferred_for: 1 });
  expect(result.backlog).toEqual([
    { system: "core", id: "guides/unedited", version: "1.0.0", missing: ["level", "constraint", "semantic", "parameters", "evidence", "preferred_for"], declared_empty: [] },
    { system: "video-vfx", id: "guides/declared", version: "1.0.0", missing: ["level", "semantic", "evidence"], declared_empty: ["parameters"] },
  ]);
  expect(result.registry_issues).toEqual(["fixture problem"]);
  expect(JSON.stringify(units)).toBe(before);
});
