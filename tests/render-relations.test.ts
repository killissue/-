import {expect,test} from "bun:test";
import {mkdtempSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {createHash} from "node:crypto";
import {createApplication} from "../runtime/application";
import {scriptRelationGraphSchema} from "../shared/script-relation-graph";
import {freezeRenderRelations,requireRenderReceipt} from "../server/src/actions/lib/render-relations";
import type {Ctx} from "../runtime/actions";

const nodes=["girl","bench","seat","lamp","floor"].map(id=>({id,label:id,kind:"object"}));
const scope={scene_id:"one",start_frame:0,end_frame:12};
const front={id:"front",kind:"occludes",from:"girl",to:"seat",scope};
const part={id:"seat-part",kind:"part_of",from:"seat",to:"bench"};
const grip={id:"hold",kind:"bound_to",from:"lamp",to:"girl",scope,anchors:{child:"handle",parent:"grip"}};
const rest={id:"rest",kind:"bound_to",from:"lamp",to:"floor",scope:{...scope,start_frame:12,end_frame:24},
  anchors:{child:"foot",parent:"contact",max_handoff_px:2}};
const base={script_version:1,graph_revision:1,nodes,edges:[front,part,grip,rest]};

test("scopes reject cycles and competing holders while allowing adjacent handoff",()=>{
  expect(scriptRelationGraphSchema.safeParse(base).success).toBe(true);
  for(const e of [{...front,id:"reverse",from:"seat",to:"girl"},
    {...part,id:"reverse",from:"bench",to:"seat"},
    {...rest,id:"too-early",scope:{...scope,start_frame:11}}])
    expect(scriptRelationGraphSchema.safeParse({...base,edges:[...base.edges,e]}).success).toBe(false);
  const graph=scriptRelationGraphSchema.parse(base);
  expect(()=>freezeRenderRelations(graph,2,24,[{id:"one",dur:24}])).toThrow("过期");
  expect(()=>freezeRenderRelations(graph,1,24,[{id:"one",dur:23}])).toThrow("有效场景");
});

test("getRunFocus delivers the frozen version for exactly one scene",async()=>{
  const root=resolve(import.meta.dir,".."),dir=mkdtempSync(join(tmpdir(),"relation-focus-"));
  const app=await createApplication(root,join(dir,"data"),false,{libraryDir:join(root,"library")});
  const call=async(name:string,args:unknown)=>(await app.call(name,args)).data as any;
  try{
    const {id:project_id}=await call("createProject",{name:"relation focus",script:"hold the lamp",goal:"verify source"});
    for(const slug of ["one","two"])await call("upsertScene",{project_id,slug,title:slug,dur_frames:24,intent:slug,style:"",camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
    const d=await call("getDesignSpace",{project_id});
    const save=(edges:typeof base.edges,rev:number)=>call("applyDesignSpace",{project_id,expected_revision:rev,actor:"ai",
      operation:{kind:"script_relation_graph",graph:{nodes,edges,script_version:d.script_version}}});
    const saved=await save(base.edges,d.revision);
    const {id:run_id}=await call("createRun",{project_id});
    const focus=()=>call("getRunFocus",{run_id,scene_id:"one"});
    const frozen=(await focus()).render_relations;
    expect(frozen.relations.map((e:any)=>e.id)).toEqual(["front","hold","rest"]);
    expect(frozen.parts[0].id).toBe("seat-part");
    expect((await call("getRunFocus",{run_id,scene_id:"two"})).render_relations).toBeUndefined();
    await save([front],saved.revision);
    expect((await focus()).render_relations).toEqual(frozen);
    const next=(await focus()).more.find((e:any)=>e.action==="getScriptRelationGraph");
    expect((await call(next.action,next.args)).status).toBe("stale");
  }finally{app.reader.raw.close();app.raw.close();}
});

test("frozen receipt requires overlapping frames, valid handoff and matching file",async()=>{
  const data=freezeRenderRelations(scriptRelationGraphSchema.parse(base),1,24,[{id:"one",dur:24}])!;
  const dir=mkdtempSync(join(tmpdir(),"relation-proof-")), ctx={paths:{deliverables:dir}} as Ctx;
  const raw=JSON.stringify({render_relations:data}), run=2;
  const video="deliverables/clip.mp4", receipt="deliverables/clip.render-receipt.json";
  const write=(name:string,contents:string)=>writeFileSync(join(dir,name.split("/").at(-1)!),contents);
  const proof={schema:"director-render-receipt/v1",run_id:run,video_sha256:createHash("sha256").update("clip").digest("hex"),
    scenes:[{id:"one",digest:data.one!.digest,checks:data.one!.relations.map(e=>({id:e.id,tested_frames:12,overlap_frames:2,failed_frames:0,max_error_px:0,handoff_px:1}))}]};
  const verify=()=>requireRenderReceipt(ctx,raw,run,[video,receipt]);
  write(video,"clip");
  await expect(requireRenderReceipt(ctx,raw,run,[video])).rejects.toThrow("回执");
  const bad=structuredClone(proof);bad.scenes[0]!.checks[0]!.overlap_frames=0;
  write(receipt,JSON.stringify(bad));await expect(verify()).rejects.toThrow("/front");
  bad.scenes[0]!.checks[0]!.overlap_frames=2;bad.scenes[0]!.checks[2]!.handoff_px=9;
  write(receipt,JSON.stringify(bad));await expect(verify()).rejects.toThrow("/rest");
  write(receipt,JSON.stringify(proof));expect(await verify()).toBe(true);
  write(video,"other");await expect(verify()).rejects.toThrow("不是这份成片");
});
