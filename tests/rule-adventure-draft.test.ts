import {test,expect} from "bun:test";
import {readFileSync,mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {createApplication} from "../runtime/application";
import {resolveTextAssistSkills,type TextAssistCatalogEntry} from "../runtime/text-assist-skills";
import {generateFirstDraft,reviewText} from "../server/src/text-assist";
import {compileStoryEventTrack} from "../shared/story-event-track";
import {torqueDifference,gateBottom,LEVER} from "../examples/rule-adventure/mechanism";
import source from "../examples/rule-adventure/event-track.json";
import manifest from "../scripts/capabilities/rule-adventure-draft.json";
const root=resolve(import.meta.dir,"..");
test("规则冒险是独立可选的原生文稿技能；注册、加载、选择、诊断与改编保持原有边界",async()=>{
 const dir=testDir("rule-adventure-skill");
 writeFileSync(resolve(dir,"initialized.json"),"{}");
 const userSkillRoot=resolve(dir,"user-skills");
 mkdirSync(resolve(userSkillRoot,manifest.slug),{recursive:true});
 writeFileSync(resolve(userSkillRoot,manifest.slug,"SKILL.md"),"旧版、本机同名试验");
 let app=await createApplication(root,dir);
 const call=async(name:string,args:unknown={})=>(await app.call(name,args)).data as any;
 try{
  const {capabilities}=await call("listCapabilities",{query:manifest.slug});
  expect(capabilities).toHaveLength(1);
  const cap=capabilities[0] as TextAssistCatalogEntry & {id:number,status:string};
  expect(cap).toMatchObject({slug:manifest.slug,kind:"skill",status:"registered-manual"});
  expect(await resolveTextAssistSkills([],capabilities,userSkillRoot,root)).toEqual([]);
  const [skill]=(await resolveTextAssistSkills([manifest.slug],capabilities,userSkillRoot,root))!;
  expect(skill?.source).toBe("installed");
  expect(skill?.guidance).toContain("成功必须由先前展示的规则导致");
  expect(skill?.guidance).not.toContain("旧版");
  const contract=manifest.contracts[0]!;
  const goal={key:"adapt",subject:"文稿选段",effect:contract.effect,dimension:"2d",mode:"authored",output:"rewrite-proposal",inputs:["draft-selection"],outcome:contract.gives};
  expect((await call("findCapabilityPaths",{goal})).routes.some((r:any)=>r.plan.choices.some((c:any)=>c.slug===manifest.slug))).toBe(true);
  expect((await call("findCapabilityPaths",{goal:{...goal,inputs:[]}})).routes).toHaveLength(0);

  const promptCalls:string[]=[];
  const script=readFileSync(resolve(root,"examples/rule-adventure/manuscript.md"),"utf8");
  // Model boundary test with a controlled response, not a live model claim.
  const draft=await generateFirstDraft({title:"给春天开一扇门",goal:"原创无对白规则冒险",style:"storytelling"},new AbortController().signal,skill,async(prompt,schema)=>{
    promptCalls.push(prompt);return {result:schema.parse({script})};
  });
  expect(promptCalls[0]).toContain("writing_skill");
  expect(promptCalls[0]).toContain(manifest.slug);
  expect(draft.skill_reference).toMatchObject({slug:manifest.slug,source:"installed"});
  const selected="机器人试着推门，门并没有打开。";
  const request={mode:"diagnose" as const,selected,before:"幼苗在门后。",after:"机器人抬头。",style:"storytelling" as const,selection_skill_slugs:[manifest.slug]};
  const diagnosis=await reviewText(request,new AbortController().signal,[skill!],async(prompt,schema)=>{
    expect(prompt).toContain(manifest.slug);
    return{result:schema.parse({findings:[{dimension:"失败反馈",quote:"门并没有打开",suggestion:"让失败引导它寻找另一条途径。"}],rewrite:"不应该出现的改稿",changes:["不应该出现"]})};
  });
  expect(diagnosis).toMatchObject({source:"model",rewrite:null,changes:[],skill_references:[{slug:manifest.slug}]});
  expect(diagnosis.findings[0]?.quote).toBe("门并没有打开");
  const fallback=await reviewText({...request,mode:"rewrite"},new AbortController().signal,[skill!],async()=>({}));
  expect(fallback.source).toBe("local");
  expect(fallback.skill_references).toBeUndefined();
  expect(await generateFirstDraft({title:"测试",goal:"原创故事",style:"storytelling"},new AbortController().signal,skill,async()=>({}))).toMatchObject({script:null});
  await call("deleteCapability",{id:cap.id});
  app.reader.raw.close();app.raw.close();app=await createApplication(root,dir);
  expect((await call("listCapabilities",{query:manifest.slug})).capabilities).toEqual([]);
 }finally{app.reader.raw.close();app.raw.close()}
},30000);

test("真实样片剧情轨：同一配重、不足力矩保持关闭、超过临界才抬升、锁止才过门、电池到位才补光",()=>{
 const c=compileStoryEventTrack(source);
 expect(c.totalFrames).toBe(624);
 const p=(f:number)=>c.at(f).state;
 const score=(f:number)=>torqueDifference(Number(p(f)["weight-pos"]));
 expect(score(0)).toBeLessThan(0);
 expect(score(268)).toBeLessThan(0);
 expect(p(268)["gate-open"]).toBe(0);
 expect(gateBottom(0)).toBe(LEVER.ground);
 expect(score(c.eventFrame("lift"))).toBeGreaterThan(0);
 expect(p(380)["gate-open"]).toBeGreaterThan(0);
 expect(p(410)).toMatchObject({"gate-open":1,latched:"yes"});
 // robot head top at lowest normal gait is above 420px; open gate underside <= 405px.
 expect(gateBottom(1)).toBeLessThan(415);
 for(let f=0;f<c.totalFrames;f++){
   const s=p(f),x=Number(s["robot-x"])*1280;
   if(x>780&&x<960)expect(s.latched).toBe("yes");
   if(Number(s["plant-light"])>0)expect(s["battery-state"]).toBe("inserted");
   if(Number(s["gate-open"])>0)expect(score(f)).toBeGreaterThan(0);
 }
 expect(p(620)).toMatchObject({"battery-state":"inserted","plant-growth":1,"plant-light":1,action:"sit"});
 const base=p(380);p(621);p(50);expect(p(380)).toEqual(base);
 const impossible=structuredClone(source);
 impossible.events.find(e=>e.id==="cross")!.requires[0]!.equals="no";
 expect(()=>compileStoryEventTrack(impossible)).toThrow();
});
