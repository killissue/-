import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {createHash} from "node:crypto";
import {loadDesignRegistry} from "../server/src/design-registry";
import {auditPaperBeats} from "../integrations/paper-stage-story/beats.mjs";
test("paper-stage is a distinct recovered design route; storybook unchanged",()=>{
 const root=resolve(import.meta.dir,"..");
 const registry=loadDesignRegistry();expect(registry.issues).toEqual([]);
 expect(registry.systems.find(s=>s.id==="paper-stage")!.unit_ids).toEqual(expect.arrayContaining(["skills/print-layer-bake","recipes/paper-bake-baseline"]));
 expect(registry.systems.find(s=>s.id==="skeletal-motion")!.unit_ids).toContain("recipes/storybook-persona-baseline");
 const source=readFileSync(resolve(root,"integrations/paper-bake/legacy/print-fx.js"));
 expect(createHash("sha256").update(source).digest("hex")).toBe("e9eaae193f8159cf55801ddfd42d8ee38253f3dc2cc4d5144fb2fd7659b6ea9d");
 const plan=JSON.parse(readFileSync(resolve(root,"integrations/paper-bake/sample.json"),"utf8"));
 expect(auditPaperBeats(plan).status).toBe("plan-pass");expect(plan.frames).toBe(216);
});
