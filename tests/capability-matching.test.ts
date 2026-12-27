import { expect, test } from "bun:test";
import { resolve } from "node:path";
import type { z } from "zod";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import { capabilityMatchInput, capabilityMatchResult, capabilityNeedSchema, matchCapabilityNeeds } from "../shared/capability-match";
import { Actions } from "../server/src/actions";
import forma from "../scripts/capabilities/forma-3d.json";
import matter from "../scripts/capabilities/matter-js.json";
import svg from "../scripts/capabilities/forma-svg.json";
import tone from "../scripts/capabilities/tone-js.json";
import vork from "../scripts/capabilities/vork.json";
import { capabilityContractsSchema } from "../shared/capability-match";

const root = resolve(import.meta.dir, "..");
type Need = z.input<typeof capabilityNeedSchema>;
type Match = z.output<typeof capabilityMatchResult>;
type Ticket = z.output<typeof Actions.getRunFocus.response>;
type Registry = z.output<typeof Actions.listCapabilities.response>;
const geometry = (subject: string): Need => ({ key:"geometry", subject, effect:"spatial-geometry",
  dimension:"3d", mode:"authored", outcome:"同一闭合道具从两个机位保持厚度", output:"glb", inputs:["forma-script"] });
const contact = (subject: string): Need => ({ key:"contact", subject, effect:"contact-motion", dimension:"3d", mode:"authored",
  outcome:"明确接触时刻并交接给音画层", output:"contact-events" });
const dust: Need = { key:"dust", subject:"撞到地面的木箱", effect:"dust-emission", dimension:"3d", mode:"authored",
  outcome:"接触点扬尘并逐渐衰减" };
const caption: Need = { key:"caption", subject:"画面上方的二维字幕", effect:"caption-overlay", dimension:"2d",
  mode:"authored", output:"svg", inputs:["caption-text"], outcome:"字幕独立叠在画面上方" };
const wood = [geometry("木箱"), contact("木箱"), dust];
const forge = [geometry("锤头、木柄、铁砧、铁料"), contact("锤头与铁料"),
  { key:"deform", subject:"红热铁料", effect:"persistent-deformation", dimension:"3d", mode:"authored",
    outcome:"锤起后保留压扁和延展后的轮廓" },
  { key:"sparks", subject:"锤击接触点", effect:"spark-emission", dimension:"3d", mode:"authored",
    outcome:"可选火星飞散", priority:"optional" }] satisfies Need[];
const cases = [
  { brief:"三维木箱落地扬尘", needs:wood },
  { brief:"三维木箱落地扬尘，上方保留二维字幕", needs:[...wood,caption] },
  { brief:"做一个锤子在铁砧上锻烧红的铁", needs:forge },
  { brief:"二维图标落地回弹，旁边显示“三维木箱”字样", needs:[
    { ...contact("二维图标"), dimension:"2d", mode:"simulation", inputs:["rigid-body-config"] }, caption,
  ] as Need[] },
  { brief:"已有木箱 GLB；将场景渲成 MP4", needs:[
    { key:"shot", subject:"已有木箱 GLB", effect:"spatial-shot", dimension:"3d", mode:"authored",
      output:"mp4", inputs:["glb"], outcome:"用现有模型出片，不重复建模" },
  ] as Need[] },
  { brief:"拆开电动剃须刀给我看里面的传动", needs:[
    geometry("外壳、刀网、动刀和驱动件"),
    { key:"shot", subject:"剃须刀爆炸拆解镜头", effect:"spatial-shot", dimension:"3d",
      mode:"authored", output:"mp4", outcome:"同一套部件依次分离，保留其装配关系" },
  ] as Need[] },
];

test("typed matcher gates dimensions, I/O, simulation and local restrictions without reading words", () => {
  const providers = [forma,matter,svg,tone,vork].map(item =>
    ({ ...item, status:item.status as "wired" | "registered-manual", contracts:capabilityContractsSchema.parse(item.contracts) }));
  const run = (needs: Need[], exclude: string[] = []) => matchCapabilityNeeds(capabilityMatchInput.parse({needs,exclude}), providers).results;
  expect(run(cases[1]!.needs).slice(0,3)).toEqual(run(wood));
  expect(run([caption])[0]!.candidates.map(item=>item.slug)).toEqual(["forma-svg"]);
  expect(run([{...contact("图标"),dimension:"2d",mode:"simulation",inputs:["rigid-body-config"]}])[0])
    .toMatchObject({gap:null,candidates:[{slug:"matter-js",readiness:"check-install"}]});
  expect(run([{...geometry("模型"),mode:"simulation"}])[0]!.gap).toBe("incompatible");
  expect(run([geometry("模型")],["forma-3d"])[0]!.gap).toBe("excluded");
  expect(run([{...geometry("模型"),output:"mp4"}])[0]!.gap).toBe("incompatible");
  expect(run(cases[4]!.needs)[0]).toMatchObject({gap:"needs-input",candidates:[{slug:"vork",missing_inputs:["vork-scene"]}]});
  expect(run(forge).slice(2).map(item=>[item.need.effect,item.gap])).toEqual([
    ["persistent-deformation","no-contract"],["spark-emission","no-contract"],
  ]);
});

test("six independent real execution tickets retain separately authored needs, frozen gaps and chosen versions", async () => {
  const app = await createApplication(root,testDir("capability-matching"),false);
  const restored = await createApplication(root,testDir("capability-matching-restore"),false);
  const call = async <T = {id:number}>(action:string,args:unknown) => (await app.call(action,args)).data as T;
  try {
    // Import actual registered definitions, including the upgrade case where rows existed before contracts.
    const { contracts: _old, ...oldForma } = forma;
    const form = await call("upsertCapability",{...oldForma,wired_evidence:{kind:"user",ref:"测试夹具：用户确认接通"}});
    for (const item of [matter,svg,vork,tone]) await call("upsertCapability",{...item,...(item.status==="wired"?{wired_evidence:{kind:"user",ref:"测试夹具：用户确认接通"}}:{})});
    const saved = [];
    for (const {brief,needs} of cases) {
      const project = await call("createProject",{name:brief,goal:brief,script:"开场，动作发生，然后收尾。"});
      await call("upsertScene",{project_id:project.id,slug:"shot",title:brief,intent:brief,dur_frames:60});
      const run = await call("createRun",{project_id:project.id,title:brief});
      const live = await call<Match>("matchCapabilityNeeds",{needs});
      const matches = live.results.flatMap(item => item.candidates[0] && item.gap === null ? [{need:item.need.key,
        slug:item.candidates[0].slug,route:item.candidates[0].contract.id,version:item.candidates[0].version,reason:"具备当前镜头要求的产物接口与维度"}] : []);
      const step = {key:"produce",title:brief,capability_plan:{scene_id:"shot",query:{needs},choices:matches}};
      await expect(call("planRunSteps",{run_id:run.id,steps:[{...step,capability_plan:{...step.capability_plan,scene_id:"wrong"}}]})).rejects.toThrow("冻结计划");
      if (matches.length) await expect(call("planRunSteps",{run_id:run.id,steps:[{...step,capability_plan:{...step.capability_plan,choices:[{...matches[0],version:"old"}]}}]})).rejects.toThrow("版本");
      await call("planRunSteps",{run_id:run.id,steps:[step]});
      const context=await call<Ticket>("getRunFocus",{run_id:run.id,scene_id:"shot"});
      const match = context.capability_matching!.goals[0]!;
      expect(match.results).toEqual(live.results);
      expect(match.choices.every(item=>item.usage === null)).toBe(true);
      const options = await call<z.output<typeof Actions.getRunStepCapabilities.response>>("getRunStepCapabilities",
        {run_id:run.id,key:"produce",scene_id:"shot"});
      expect(options.options.every(item=>!item.used)).toBe(true);
      expect(options.options.some(item=>item.slug==="matter-js")).toBe(brief.startsWith("二维图标"));
      saved.push({run,match});
    }
    expect(saved[1]!.match.results.slice(0,3)).toEqual(saved[0]!.match.results);
    expect(saved[2]!.match.results.find(item=>item.need.key==="deform")?.gap).toBe("no-contract");
    expect(saved[2]!.match.results.find(item=>item.need.key==="sparks")?.candidates).toEqual([]);
    expect(saved[5]!.match.results.map(item=>item.need.effect)).toEqual(["spatial-geometry","spatial-shot"]);
    // Adoption is explicit and cannot be recorded before the step starts.
    const overlay = saved[1]!.run;
    const adoption = {run_id:overlay.id,key:"produce",slug:"forma-svg",
      change:{kind:"use",evidence:"fixture: vector overlay evidence"}};
    await expect(call("recordRunStepCapability",adoption)).rejects.toThrow("尚未开始");
    await call("claimRun",{id:overlay.id,claimed_by:"fixture"});
    await call("startRun",{id:overlay.id});
    await call("updateRunStep",{run_id:overlay.id,key:"produce",status:"running",note:"测试登记口径"});
    await call("recordRunStepCapability",adoption);
    const adopted=(await call<Ticket>("getRunFocus",{run_id:overlay.id,scene_id:"shot"})).capability_matching!.goals[0]!.choices;
    expect(adopted.find(item=>item.slug==="forma-svg")?.usage?.evidence).toBe(adoption.change.evidence);
    expect(adopted.find(item=>item.slug==="forma-3d")?.usage).toBeNull();

    // Explicit [] disables automatic matching without touching already frozen history.
    await call("upsertCapability",{...oldForma,id:form.id,contracts:[],wired_evidence:{kind:"user",ref:"测试夹具：用户确认接通"}});
    expect((await call<Match>("matchCapabilityNeeds",{needs:[wood[0]]})).results[0]!.gap).toBe("no-contract");
    expect((await call<Ticket>("getRunFocus",{run_id:saved[0]!.run.id,scene_id:"shot"})).capability_matching!.goals[0])
      .toEqual(saved[0]!.match);
    expect((await call<Registry>("listCapabilities",{})).capabilities.find(item=>item.id===form.id)?.contracts).toEqual([]);
    await expect(call("matchCapabilityNeeds",{needs:[wood[0],wood[0]]})).rejects.toThrow("重复");
    const backup=await call<{json:string}>("exportAll",{include_logs:false});
    await restored.call("importAll",backup);
    expect((await restored.call("getRunFocus",{run_id:saved[2]!.run.id,scene_id:"shot"})).data)
      .toMatchObject({capability_matching:{goals:[saved[2]!.match]}});
    expect(((await restored.call("listCapabilities",{})).data as Registry).capabilities.find(c=>c.slug==="forma-3d")?.contracts).toEqual([]);

  } finally {app.raw.close();restored.raw.close();}
});
