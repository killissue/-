import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import revision from "../scripts/capabilities/director-revision-check.json";
import typography from "../scripts/capabilities/director-video-typography.json";
import rewrite from "../scripts/capabilities/rewrite-video-draft.json";
import master from "../scripts/capabilities/the-master-prompt.json";

const root = resolve(import.meta.dir, "..");

test("four authored skill workflows retain typed discoverable contracts and reject incomplete inputs", async () => {
  const app = await createApplication(root, testDir("skill-workflows"), false);
  const call = async (name: string, args: unknown) => (await app.call(name, args)).data as any;
  try {
    for (const manifest of [revision, typography, rewrite, master]) {
      expect(manifest.status).toBe("registered-manual");
      const {capabilities} = await call("listCapabilities", {query: manifest.slug});
      const existing = capabilities.find((c:any) => c.slug === manifest.slug);
      await call("upsertCapability", existing ? {...manifest,id:existing.id} : manifest);
      const c = manifest.contracts[0]!;
      const goal = {key: "verify", subject: "技能工作流实测", effect: c.effect,
        dimension: c.dimension === "any" ? "2d" : c.dimension,
        mode: c.mode, output: c.produces[0], inputs:c.accepts, outcome:c.gives};
      const routes = (await call("findCapabilityPaths",{goal})).routes;
      const own = routes.find((r:any)=>r.plan.choices.some((x:any)=>x.slug===manifest.slug&&x.route===c.id));
      expect(own).toBeDefined();
      for (const missing of c.accepts) {
        const incomplete = (await call("findCapabilityPaths",{goal:{...goal,inputs:c.accepts.filter(x=>x!==missing)}})).routes;
        expect(incomplete.some((r:any)=>r.plan.choices.some((x:any)=>x.slug===manifest.slug&&x.route===c.id))).toBe(false);
      }
      expect((await call("listCapabilities",{query:manifest.slug})).capabilities.find((x:any)=>x.slug===manifest.slug).status).toBe("registered-manual");
    }
  } finally { app.reader.raw.close(); app.raw.close(); }
},30000);
