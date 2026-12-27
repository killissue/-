// The event-replay example's isolated native execution record. Run only AFTER
// separate independent media verification has produced render-evidence.json.
import {resolve,join} from "node:path";
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync} from "node:fs";
import {createHash} from "node:crypto";
import {createApplication} from "../../runtime/application";
const root=resolve(import.meta.dir,"../.."),audit=resolve(root,"work/event-track-validation"),out=join(audit,"deliverables"),revision=JSON.parse(readFileSync(join(audit,"revision-evidence.json"),"utf8")),proof=JSON.parse(readFileSync(join(audit,"render-evidence.json"),"utf8"));
const hash=(f:string)=>createHash("sha256").update(readFileSync(f)).digest("hex");
if(existsSync(join(audit,"delivery-evidence.json")))throw Error("已有交付记录，不重复计数");
mkdirSync(out,{recursive:true});
process.env.DIRECTOR_DELIVERABLES_DIR=out;
const app=await createApplication(root,join(audit,"data"),true);
const call=async(n:string,args:unknown={})=>(await app.call(n,args)).data as any;
const routeItems=[
 {key:"storybook",slug:"forma-route-storybook-3d",title:"三渲二",film:"storybook/run-1/native-storybook.mp4",receipt:"storybook/run-1/evidence.json"},
 {key:"paper",slug:"forma-route-paper-bake-2d",title:"纸艺拼贴",film:"paper/paper-collage.mp4",receipt:"paper/evidence.json"},
 {key:"motion",slug:"forma-choreography",title:"动态图形",film:"motion/native-output/scene.mp4",receipt:"motion/native-output/report.json"}
];
try{
 const results=[];
 for(const v of revision.versions){
  if(v.folder!=="base"&&v.folder!=="delay")throw Error("未知版本");
  const d=resolve(root,"work/event-track-"+v.folder),run_id=v.run_id,run=(await call("listRuns",{run_id})).runs[0];
  if(createHash("sha256").update(run.task_pack_json).digest("hex")!==v.packSha256||hash(join(d,"event-track.json"))!==v.trackSha256||proof.variants[v.folder].eventTrackSha256!==v.trackSha256)throw Error("冻结轨或实际证据指纹不同");
  const media=proof.variants[v.folder].clips;
  for(const r of routeItems){
   if(hash(join(d,r.film))!==media[r.key].sha256||!media[r.key].decodePassed||media[r.key].frames!==360)throw Error("实际影片证明无效："+r.key);
  }
  const dest=join(out,v.folder);mkdirSync(dest,{recursive:true});
  const put=(src:string,name:string,label:string)=>{
   copyFileSync(src,join(dest,name));return {ref:"deliverables/"+v.folder+"/"+name,label};
  };
  const trackRef=put(join(d,"event-track.json"),"event-track.json","本批冻结轨");
  const techRef=put(join(audit,"render-evidence.json"),"render-evidence.json","独立六部视频验收与轨指纹");
  const stillRef=put(join(audit,"deliver","统一事件轨-F226同帧证据.jpg"),"comparison.jpg","同帧对照证据");
  const outputs=[trackRef,techRef,stillRef];const steps=routeItems.map(r=>({key:r.key,title:r.title+" · 实际全片"}));
  await call("planRunSteps",{run_id,steps});await call("claimRun",{id:run_id,claimed_by:"event-track-replay"});await call("startRun",{id:run_id});
  for(const r of routeItems){
   const film=put(join(d,r.film),r.key+".mp4",r.title+" · 15秒");
   const receipt=put(join(d,r.receipt),r.key+"-receipt.json",r.title+" · 实际原生回执");
   outputs.push(film,receipt);
   await call("updateRunStep",{run_id,key:r.key,status:"running",note:"录入此冻结版本的实际原生渲染完成记录；一次真实调用，非候选"});
   await call("recordRunStepCapability",{run_id,key:r.key,slug:r.slug,change:{kind:"use",evidence:receipt.ref+"；"+film.ref+"；"+trackRef.ref}});
   await call("updateRunStep",{run_id,key:r.key,status:"completed",note:"完整360帧出片、解码及SHA复核通过，艺术比较待用户",evidence:film.ref});
  }
  const checks=[
   {check:"本批冻结事件轨版本",result:"pass",note:"实际编排使用同一源SHA256，未回写旧冻结单。",evidence:trackRef.ref},
   {check:"三路线实片规格与解码验证",result:"pass",note:"每条1280×720、24fps、360帧，独立完整解码及字节摘要。",evidence:techRef.ref},
   {check:"修改只作用于已编排的放飞事件",result:"pass",note:"F220→232帧的不同修订，实际画面对照；同镜头点不变。",evidence:stillRef.ref},
   {check:"哪条路线的美术表现更好",result:"manual",note:"不制造用户审批。",evidence:stillRef.ref},
  ];
  const batch=await call("addRunBatch",{run_id,outputs,covers:["find","catch","release","home"],checks,note:"此批是三条并列全长样片，不是唯一采用的正式成片。"});
  const end=(await call("listRuns",{run_id})).runs[0];
  if(createHash("sha256").update(end.task_pack_json).digest("hex")!==v.packSha256)throw Error("旧冻结单被回写");
  results.push({run_id,trackRevision:v.revision,releaseFrame:v.releaseFrame,batch,checks,actualUse:routeItems.map(x=>x.slug),frozenUnchanged:true,status:end.status});
 }
 writeFileSync(join(audit,"delivery-evidence.json"),JSON.stringify({results,usage:await call("getCapabilityUsage")},null,2));
 console.log(JSON.stringify(results.map(r=>({run:r.run_id,revision:r.trackRevision,release:r.releaseFrame,batch:r.batch.batch_id,status:r.status,actualUse:r.actualUse})),null,2));
}finally{app.reader.raw.close();app.raw.close();}
