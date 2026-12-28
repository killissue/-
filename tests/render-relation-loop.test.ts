import { expect, test } from "bun:test";
import { execFile, execFileSync } from "node:child_process";
import { createServer } from "node:net";
import { promisify } from "node:util";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";


const root=resolve(import.meta.dir,"..");
const script=join(import.meta.dir,"fixtures/render-relation-loop.py");
const scope={scene_id:"station",start_frame:0,end_frame:12};
const nodes=["girl","seat","lamp","halo"].map(id=>({id,label:id,kind:"object"}));
const edges=[
  {id:"bench-depth",kind:"occludes",from:"girl",to:"seat",scope},
  {id:"hand-hold",kind:"bound_to",from:"lamp",to:"girl",scope,anchors:{child:"handle",parent:"grip",max_error_px:1}},
  {id:"light-follow",kind:"bound_to",from:"halo",to:"lamp",scope,anchors:{child:"center",parent:"wick",max_error_px:1}},
];

test.skipIf(process.env.DIRECTOR_RELATION_LOOP_E2E!=="1")("real paper render: wrong order and lamp blocked, progress retained, fixed evidence passes",async()=>{
  const tmp=mkdtempSync(join(tmpdir(),"director-relation-loop-"));
  const out=join(tmp,"deliverables");mkdirSync(out);
  let service:ReturnType<typeof launch>|undefined;
  let url="";
  function launch(port:number){
    return Bun.spawn([process.execPath,"runtime/server.ts"],{
      cwd:root,stdout:"ignore",stderr:"ignore",
      env:{...process.env,DIRECTOR_PORT:String(port),DIRECTOR_DATA_DIR:join(tmp,"data"),DIRECTOR_DELIVERABLES_DIR:out},
    });
  }
  async function start(){
    const probe=createServer();
    const port=await new Promise<number>((resolve,reject)=>{
      probe.once("error",reject);
      probe.listen(0,"127.0.0.1",()=>{
        const address=probe.address();
        probe.close(error=>error||!address||typeof address==="string"?reject(error??Error("No test port")):resolve(address.port));
      });
    });
    url="http://127.0.0.1:"+port;
    service=launch(port);
    for(let i=0;i<100;i++){
      if(service.exitCode!==null)throw Error("Director Desk test service exited: "+service.exitCode);
      if((await fetch(url+"/api/health",{signal:AbortSignal.timeout(500)}).catch(()=>null))?.ok)return;
      await Bun.sleep(100);
    }
    throw Error("Director Desk test service did not start");
  }
  async function stop(){
    if(!service)return;
    service.kill();await service.exited;service=undefined;
  }
  async function call(name:string,args:unknown){
    const token=existsSync(join(tmp,"data","control-token"))?readFileSync(join(tmp,"data","control-token"),"utf8").trim():"";
    const res=await fetch(url+"/actions",{method:"POST",headers:{"content-type":"application/json",...(token?{Authorization:`Bearer ${token}`}:{})},
      body:JSON.stringify({action:name,args}),signal:AbortSignal.timeout(10000)});
    const json=await res.json() as {ok:boolean;error?:string;data:any};
    if(!res.ok||!json.ok)throw Error(json.error??res.statusText);
    return json.data;
  }
  const cli=async(...args:string[])=>JSON.parse((await promisify(execFile)("node",["scripts/director.mjs",...args],{
    cwd:root,env:{...process.env,DIRECTOR_URL:url},timeout:10000,
  })).stdout);
  try {
    await start();
    expect((await cli("backup")).ok).toBe(true);
    const {id:project_id}=await call("createProject",{name:"雨站 · 渲染关系回归",script:"小禾提灯经过长椅",goal:"手、灯与光同步"});
    await call("setProjectFps",{project_id,fps:24});
    await call("upsertScene",{project_id,slug:"station",title:"雨站",dur_frames:12,intent:"女孩从椅子前经过",style:"纸片动画",
      camera:"",motion:"",material:"",sound:"",keep:"",avoid:"",layers:[],marks:[],cues:[]});
    const design=await call("getDesignSpace",{project_id});
    await call("applyDesignSpace",{project_id,expected_revision:design.revision,actor:"ai",
      operation:{kind:"script_relation_graph",graph:{nodes,edges,script_version:design.script_version}}});
    await call("upsertLesson",{rule:"纸片动画道具绑定：手柄对齐握点",why:"避免手灯错位",check_text:"依次核对手、灯柄、光晕",triggers:["纸片动画","道具绑定"],status:"verified"});
    const create=async()=>{
      const {id}=await call("createRun",{project_id});
      await call("claimRun",{id,claimed_by:"qa"});
      await call("startRun",{id});
      return id;
    };
    const inspect=(run_id:number,scene_id="station")=>call("reviewRenderRelationAttempt",{phase:"preflight",run_id,scene_id});
    await call("updatePreferences",{patch:{default_run_intent:"work"}});
    const production=await create();
    await expect(inspect(production)).rejects.toThrow("活跃调试");
    const focus=(run_id:number)=>call("getRunFocus",{run_id,scene_id:"station"});
    expect((await focus(production)).more.some((x:{action:string})=>x.action==="reviewRenderRelationAttempt")).toBe(false);
    await call("updatePreferences",{patch:{default_run_intent:"pretrain"}});
    const run_id=await create();
    await expect(inspect(run_id,"missing")).rejects.toThrow("没有冻结");
    const context=await cli("context","--run",String(run_id),"--scene","station");
    expect(context.more).toContainEqual({action:"reviewRenderRelationAttempt",args:{phase:"preflight",run_id,scene_id:"station"}});
    const pre=await cli("call","reviewRenderRelationAttempt","--json",JSON.stringify({phase:"preflight",run_id,scene_id:"station"}));
    expect(pre.lessons.some((l:{rule:string})=>l.rule.includes("手柄对齐握点"))).toBe(true);
    const {digest}=pre.contract;
    const file=join(tmp,"contract.json");writeFileSync(file,JSON.stringify(pre.contract));
    const render=(id:number,name:string,variant:string)=>execFileSync("python3",[script,file,String(id),out,name,variant],{
      env:{...process.env,DIRECTOR_URL:url},stdio:"pipe",
    });
    const broken=await call("reviewRenderRelationAttempt",{phase:"preflight",run_id,scene_id:"station",
      renderer_inventory:{digest,supports:["bound_to","occludes"],objects:[]}});
    expect(broken.render_readiness.status).toBe("blocked");
    expect(pre.render_readiness).toBeUndefined();
    let message="";
    try{render(run_id,"preflight-blocked","no-lamp-anchor");}
    catch(error){message=String((error as {stderr?:Buffer}).stderr??error);}
    expect(message).toContain("station/hand-hold/lamp/handle：缺少锚点");
    expect(existsSync(join(out,"preflight-blocked.mp4"))).toBe(false);
    const review=(id:number,name:string,expected_rounds:number,override={})=>call("reviewRenderRelationAttempt",{phase:"review",run_id:id,scene_id:"station",required_relations:edges.map(({kind,from,to})=>({kind,from,to})),digest,expected_rounds,
      video_ref:"deliverables/"+name+".mp4",receipt_ref:"deliverables/"+name+".render-receipt.json",...override});
    render(run_id,"bad","bad");
    render(run_id,"partial","partial");
    render(run_id,"fixed","good");
    render(run_id,"regressed","bad");
    await expect(review(run_id,"bad",0,{required_relations:[{kind:"bound_to",from:"lamp",to:"hand"}]})).rejects.toThrow("缺少要复测的关系");
    await expect(review(run_id,"bad",0,{digest:"a".repeat(64)})).rejects.toThrow("版本不符");
    await expect(review(run_id,"bad",0,{receipt_ref:"deliverables/fixed.render-receipt.json"})).rejects.toThrow("不匹配");
    const bad=await review(run_id,"bad",0);
    expect(bad.state.status).toBe("revise");
    expect(bad.state.rounds[0].evidence.findings.map((x:{failed_frames:number})=>x.failed_frames)).toEqual([12,12,12]);
    const partial=await review(run_id,"partial",1);
    expect(partial.state.best).toBe(1);
    expect(partial.state.rounds[1].decision).toBe("keep");
    expect(partial.state.rounds[1].evidence.findings[0].overlap_frames).toBe(12);
    const regression=await review(run_id,"regressed",2);
    expect(regression.state.best).toBe(1);
    expect(regression.state.rounds[2].decision).toBe("reject");
    const argsFile=join(tmp,"review-fixed.json");
    writeFileSync(argsFile,JSON.stringify({phase:"review",run_id,scene_id:"station",digest,expected_rounds:3,
      required_relations:[{kind:"bound_to",from:"lamp",to:"girl"},{kind:"bound_to",from:"halo",to:"lamp"}],
      video_ref:"deliverables/fixed.mp4",receipt_ref:"deliverables/fixed.render-receipt.json"}));
    const fixed=await cli("call","reviewRenderRelationAttempt","--args-file",argsFile);
    expect(fixed.state.status).toBe("passed");
    expect(fixed.state.best).toBe(3);
    expect(fixed.state.rounds[3].evidence.findings.map((x:{defects:number[]})=>x.defects)).toEqual(Array.from({length:3},()=>[0,0,0,0]));
    expect((await inspect(run_id)).state).toEqual(fixed.state);
    await expect(review(run_id,"fixed",4)).rejects.toThrow("已停止");

    const stalled=await create();
    for(let i=0;i<3;i++)render(stalled,"stalled-"+i,"bad");
    await review(stalled,"stalled-0",0);
    await expect(review(stalled,"stalled-1",0)).rejects.toThrow("轮次已变化");
    const receipt=join(out,"stalled-1.render-receipt.json");
    const original=readFileSync(receipt,"utf8");const incomplete=JSON.parse(original);
    incomplete.scenes[0].checks[0].tested_frames=11;writeFileSync(receipt,JSON.stringify(incomplete));
    await expect(review(stalled,"stalled-1",1)).rejects.toThrow("无完整同帧证据");
    expect((await inspect(stalled)).state.rounds.length).toBe(1);
    writeFileSync(receipt,original);
    await review(stalled,"stalled-1",1);
    const stopped=await review(stalled,"stalled-2",2);
    expect(stopped.state.status).toBe("no_gain");
    expect(stopped.state.best).toBe(0);
    expect(stopped.state.no_gain).toBe(2);
    await stop();await start();
    expect((await inspect(run_id)).state).toEqual(fixed.state);
    expect((await inspect(stalled)).state).toEqual(stopped.state);
  }finally{
    await stop();
    rmSync(tmp,{recursive:true,force:true});
  }
},30000);
