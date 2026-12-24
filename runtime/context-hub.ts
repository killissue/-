import {matchResourceStages} from "../server/src/actions/lib/resource-stage-guidance";
import {compareSketch,rulesSchema,type Baseline} from "../shared/consistency";
import type {Database} from "bun:sqlite";
import {z} from "zod";
import {createHash} from "node:crypto";
const id=z.number().int().positive();
export const contextConfig=z.object({
 memory:z.string().max(3000).default(""), preference:z.string().max(1500).default(""),
 intent:z.string().max(1000).default(""),
 links:z.record(z.string().max(500),z.enum(["主体","风格","节奏","构图","排除"])).default({})
});
const request=z.object({sketch:z.string().optional(),rules:rulesSchema.optional(),version:z.number().int().optional(),project:id.optional(),run:id.optional(),scene:z.union([id,z.string().min(1).max(160)]).optional(),annotation:id.optional(),compact:z.boolean().optional(),
 stage:z.enum(["script","visual","production","review","direction"]).default("visual"),
 action:z.enum(["read","save","freeze","history","preview","baseline","pin","rules"]).default("read"),
 revision:z.number().int().optional(),draft:contextConfig.optional(),digest:z.string().optional(),snapshot:id.optional()});
type Row=Record<string,any>;
export function contextHub(db:Database,input:unknown,library?:string){
 const q=request.parse(input);
 return db.transaction(()=>{
 const one=(sql:string,...args:number[])=>db.query(sql).get(...args) as Row|undefined;
 const many=(sql:string,...args:number[])=>db.query(sql).all(...args) as Row[];
 const scope=q.run??0;
 const run=scope?one("SELECT project_id,task_pack_json,title FROM runs WHERE id=?",scope):undefined;
 if(scope&&!run)throw Error("执行单不存在");
 const pid:number=q.project??run?.project_id;
 if(!pid||run&&pid!==run.project_id)throw Error("项目不匹配");
 const project=one("SELECT id,name,goal,fps,project_mode FROM projects WHERE id=?",pid);
 if(!project)throw Error("项目不存在");
 if(q.action==="history"){
   const hit=one("SELECT payload FROM forma_snapshots WHERE project_id=? AND scope=? AND id=?",pid,scope,q.snapshot??0);
   if(!hit)throw Error("找不到当前范围内的快照");
   return JSON.parse(hit.payload);
 }
 const get=(key:number)=>one("SELECT revision,config FROM forma_context WHERE project_id=? AND scope=?",pid,key);
 const base=get(0),record=scope?get(scope):base;
 const inherited=contextConfig.parse(JSON.parse(base?.config??"{}"));
 let settings=contextConfig.parse(JSON.parse(record?.config??"{}")),revision=record?.revision??0;
 const design=one("SELECT revision,state_json FROM design_revisions WHERE project_id=? ORDER BY revision DESC LIMIT 1",pid);
 const state=JSON.parse(design?.state_json??"{}");
 const bases=new Map(many("SELECT sketch_id,baseline FROM sketch_baselines WHERE project_id=?",pid).map(r=>[r.sketch_id as string,JSON.parse(r.baseline) as Baseline]));
 if(q.action==="baseline"||q.action==="pin"||q.action==="rules"){
   if(!q.sketch)throw Error("请选择稿纸");
   const current=bases.get(q.sketch);
   if(q.action==="baseline")return current??null;
   const sheet=state.sketches?.find((v:Row)=>v.id===q.sketch);
   if(!sheet||!q.rules||q.revision!==sheet.revision||q.version!==(current?.version??0))throw Error("稿纸或规则已更新，请重新打开画布");
   if(q.action==="rules"&&!current)throw Error("请先设置基准");
   const next={version:(current?.version??0)+1,rules:q.rules,revision:q.action==="pin"?sheet.revision:current!.revision,doc:q.action==="pin"?sheet.sketch:current!.doc};
   db.query("INSERT OR REPLACE INTO sketch_baselines VALUES(?,?,?,?)").run(pid,q.sketch,next.version,JSON.stringify(next));
   return next;
 }
 const version=one("SELECT version_no,script FROM project_versions WHERE project_id=? ORDER BY version_no DESC LIMIT 1",pid);
 const frozen=run?JSON.parse(run.task_pack_json):null;
 const scenes:Row[]=frozen?frozen.scenes??[]:many("SELECT id,slug,title,intent,sort_order,dur_frames,motion,camera,sound,style,material,avoid FROM scenes WHERE project_id=? ORDER BY sort_order",pid);
 const liveScene=q.scene===undefined?undefined:many("SELECT id,slug FROM scenes WHERE project_id=?",pid).find(s=>s.id===q.scene||s.slug===q.scene);
 const selected=q.scene===undefined?undefined:scenes.find(s=>s.id===q.scene||s.slug===q.scene||(liveScene&&(s.id===liveScene.slug||s.id===liveScene.id)));
 if(q.scene!==undefined&&!selected)throw Error("当前范围没有指定场景："+q.scene);
 const sceneKeys=new Set([selected?.id,selected?.slug,liveScene?.id,liveScene?.slug].filter(v=>v!==undefined));
 const assets:Row[]=[];
 for(const {id,revision,sketch:s} of state.sketches??[]){
   const segment=s.anchor?.kind==="segment"?state.segments.find((v:Row)=>v.id===s.anchor.segment_id):null;
   let frame=s.anchor?.kind==="frame"?s.anchor.frame:-1;
   const timed=frame>=0?scenes.find(v=>(frame-=v.dur_frames??v.dur??0)<0):null;
   assets.push({key:"sketch:"+id,title:s.title,type:"草图",revision,anchor:s.anchor,segment:segment?.title,scene:segment?.scene_id??timed?.id,
     frames:s.keyframes.length,objects:[...new Set(s.keyframes.flatMap((f:Row)=>f.shapes.map((x:Row)=>x.name)))].slice(0,20)});
 }
 const needsOutputs=!q.compact||Object.keys({...settings.links,...q.draft?.links}).some(k=>k.startsWith("output:"));
 for(const row of needsOutputs?many("SELECT id,batches_json FROM runs WHERE project_id=? ORDER BY id DESC",pid):[]){
   for(const batch of JSON.parse(row.batches_json??"[]").reverse()){
     for(const [i,o] of (batch.outputs??[]).entries()){
       assets.push({key:"output:"+row.id+":"+batch.id+":"+i,type:"交付",at:batch.at,title:o.label,run:row.id,batch:batch.id,ref:o.ref,
         bpm:Number(o.label.match(/(\d+)\s*bpm/i)?.[1])||undefined});
     }
   }
 }
 if(q.action==="save"||q.action==="preview"){
   if(q.revision!==revision||!q.draft)throw Error("设置已有变化，请重新读取");
   settings=q.draft;
   if(Object.keys(settings.links).some(k=>!assets.some(a=>a.key===k)))throw Error("引用已失效，请重新读取");
   if(q.action==="save")db.query("INSERT OR REPLACE INTO forma_context VALUES (?,?,?,?)").run(pid,scope,++revision,JSON.stringify(settings));
 }
 const notes=scope?inherited:settings;
 const warnings:string[]=[];
 if(frozen&&version?.version_no!==frozen.project?.version)warnings.push("当前文案与执行单版本不同，使用冻结文案");
 const refs:Row[]=assets.flatMap(a=>{
   const role=settings.links[a.key];
   if(role==="排除")return [];
   if(role && (!selected || !a.scene || sceneKeys.has(a.scene)))return [{...a,role,source:"手动指定"}];
   if(!scope&&a.scene&&(!selected||sceneKeys.has(a.scene))&&q.stage!=="script"&&q.stage!=="review")return [{...a,role:"构图",source:"草图锚点"}];
   return [];
 });
 for(const k of Object.keys(settings.links))if(!assets.some(a=>a.key===k))warnings.push("已失效 "+k);
 const tasks=q.annotation ? many("SELECT id,run_id,batch_id,text,req_version FROM annotations WHERE project_id=? AND run_id=? AND id=?",pid,scope,q.annotation) : q.compact&&selected ? [] : q.stage==="review"||scope?many("SELECT id,run_id,batch_id,text,req_version FROM annotations WHERE project_id=? AND (?=0 OR run_id=?) AND (status!='resolved' OR handled_req_version<req_version) ORDER BY id DESC LIMIT 21",pid,scope,scope):[];
 if(tasks.length>20)warnings.push("仅显示最新 20 条待处理批注，请补读批注信箱");
 const focus=selected?[selected]:q.compact?[]:scenes;
 if(focus.length>12)warnings.push("仅列前 12 镜，按镜头补读完整规划");
 const script:string=frozen?.project?.script??version?.script??"";
 const limit=q.compact&&q.stage!=="script"?0:q.stage==="script"?8000:700;
 const consistency=(state.sketches??[]).flatMap((sheet:Row)=>{
   const baseline=bases.get(sheet.id);
   if(!baseline||(selected&&!refs.some(v=>v.key==="sketch:"+sheet.id))||settings.links["sketch:"+sheet.id]==="排除"||(scope&&!refs.some(v=>v.key==="sketch:"+sheet.id)))return [];
   const diffs=compareSketch(baseline.doc,sheet.sketch,baseline.rules);
   const strict=diffs.filter(v=>v.level==="严格");
   if(strict.length)warnings.push(sheet.sketch.title+" 有 "+strict.length+" 项严格偏差，交付前请核对");
   return [{sketch:sheet.id,title:sheet.sketch.title,baseline:baseline.revision,current:sheet.revision,rules:baseline.rules,
     strict:strict.length,total:diffs.length,details:[...strict,...diffs.filter(v=>v.level!=="严格")].slice(0,15)}];
 });
 const resourceIds=(selected?.resource_selection?.selected??[]).flatMap((r:Row)=>typeof r.unit_id==="string"&&r.unit_id.startsWith("templates/assets.")?[r.unit_id.slice("templates/assets.".length)]:[]);
 const sceneText = selected?[selected.title,selected.intent??selected.why,selected.motion,selected.camera,selected.style,selected.material,...(selected.avoid?["不要"+selected.avoid]:[])].filter(Boolean).join("。"):"";
 const making=selected && (q.stage==="production"||q.stage==="review");
 const resourceGuide=library&&(project.project_mode!=="reverse"||making)&&!frozen?.resource_workflow?matchResourceStages(library,frozen?.project?.goal??project.goal,q.stage,pid,sceneText,resourceIds):[];
 const brief={...(resourceGuide.length?{resource_stage_guidance:resourceGuide}:{}),consistency,project:pid,name:project.name,goal:frozen?.project?.goal??project.goal,fps:frozen?.fps??project.fps,
   run:scope||undefined,stage:q.stage,scriptVersion:frozen?.project?.version??version?.version_no,
   script:script.slice(0,limit),truncated:script.length>limit,
   ...(q.compact&&script.length?{script_read:scope?"context --run "+scope+" --full":"getProject / getProjectVersion"}:{}),
   memory:notes.memory,preference:notes.preference,intent:settings.intent,runNotes:scope?settings.memory:undefined,
   runPreference:scope?settings.preference:undefined,
   scenes:focus.slice(0,12).map(s=>({id:s.id,title:s.title,intent:s.intent??s.why,...(q.stage==="script"?{}:{motion:s.motion,camera:s.camera,sound:s.sound})})),
   refs,pending:tasks.slice(0,20),warnings,
   rule:"参考只继承指定属性。BPM 来自交付标签。记忆和偏好不得覆盖冻结要求。"};
 const payload=JSON.stringify(brief),digest=createHash("sha256").update(payload).digest("hex");
 if(q.action==="freeze"){
   if(q.digest!==digest)throw Error("来源已更新，请重新预览后再冻结");
   db.query("INSERT INTO forma_snapshots(project_id,scope,saved,digest,payload) VALUES(?,?,?,?,?)").run(pid,scope,new Date().toISOString(),digest,payload);
 }
 const history=many("SELECT id,saved,digest FROM forma_snapshots WHERE project_id=? AND scope=? ORDER BY id DESC LIMIT 30",pid,scope);
 const pendingCount=one("SELECT count(*) AS n FROM annotations WHERE project_id=? AND (?=0 OR run_id=?) AND (status!='resolved' OR handled_req_version<req_version)",pid,scope,scope)?.n;
 const visibleAssets=q.compact?assets.filter(a=>refs.some(r=>r.key===a.key)||a.type==="草图"&&(!selected||!a.scene||sceneKeys.has(a.scene))).slice(0,Math.max(5,refs.length+5)):assets;
 return {brief,settings,assets:visibleAssets,revision,digest,history,pendingCount};
 })();
}
