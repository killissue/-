// Use built Forma and FFmpeg. Isolated database; no simulation or quality claims.
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { renderMeshCache } from "../scripts/lib/mesh-cache-reader.mjs";
import { mediaTool } from "../scripts/lib/media-tools.mjs";

const root=resolve(import.meta.dirname,".."), temp=testDir("capability-evidence"), media=join(temp,"deliverables");
await mkdir(join(media,"mesh"),{recursive:true});
const port=process.env.DIRECTOR_TEST_PORT ?? "18758",base="http://127.0.0.1:"+port;
const env={...process.env,DIRECTOR_PORT:port,DIRECTOR_URL:base,DIRECTOR_DATA_DIR:join(temp,"data"),DIRECTOR_DELIVERABLES_DIR:media};
const child=spawn(process.env.DIRECTOR_TEST_BUN || resolve(root,process.platform==="win32"?"node_modules/bun/bin/bun.exe":"node_modules/bun/bin/bun"),["runtime/server.ts"],{cwd:root,env,stdio:["ignore","pipe","pipe"]});
let log=""; for(const stream of [child.stdout,child.stderr])stream.on("data",b=>log+=b);
const end=once(child,"exit");
const raw=async(action,args)=>fetch(base+"/actions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,args})}).then(r=>r.json());
const call=async(action,args)=>{const j=await raw(action,args);assert.equal(j.ok,true,action+": "+j.error);return j.data;};
const bad=async(action,args,re)=>{const j=await raw(action,args);assert.equal(j.ok,false,action);assert.match(j.error,re);};
const sha=bytes=>createHash("sha256").update(bytes).digest("hex");
const ref=n=>"deliverables/"+n;
const bits=(size,tag)=>{const b=Buffer.alloc(8);b.writeUInt32LE(size,0);b.write(tag,4);return b;};
function triangle(x) {
  const pos=Buffer.alloc(36);
  [x,-.25,0,x+.18,.25,0,x+.36,-.25,0].forEach((v,i)=>pos.writeFloatLE(v,i*4));
  let json=JSON.stringify({asset:{version:"2.0"},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:"VEC3",min:[x,-.25,0],max:[x+.36,.25,0]}],
    bufferViews:[{buffer:0,byteLength:36,target:34962}],buffers:[{byteLength:36}]});
  json=json.padEnd(Math.ceil(Buffer.byteLength(json)/4)*4," ");
  const head=Buffer.alloc(12);head.write("glTF",0);head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+36,8);
  return Buffer.concat([head,bits(json.length,"JSON"),Buffer.from(json),bits(pos.length,"BIN\0"),pos]);
}
const mk = async (name,value) => writeFile(join(media,name),JSON.stringify(value));
try{
 let health;
 for(let i=0;i<100;i++){health=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);
  if(health?.pid===child.pid)break;await new Promise(r=>setTimeout(r,100));}
 assert.equal(health?.pid,child.pid,log);assert.equal(health.database,join(temp,"data","app.db"));
 const {id:project_id}=await call("createProject",{name:"布丁逻辑回归",goal:"指定液体烘焙并查材质",script:"三帧最小可播放试样"});
 await call("setProjectFps",{project_id,fps:24});
 await call("upsertScene",{project_id,slug:"shot",title:"液体网格验收试样",intent:"焦糖缓存与材质对照",dur_frames:3});
 const material={key:"surface",subject:"焦糖材质",effect:"spatial-material",dimension:"3d",mode:"authored",outcome:"影像可见亮泽与差异"};
 const liquid={key:"bake",subject:"焦糖",effect:"ext:liquid-bake",dimension:"3d",mode:"simulation",outcome:"可重放三维网格缓存",output:"fluid-mesh-cache"};
 const reader={key:"shot",subject:"镜头",effect:"spatial-shot",dimension:"3d",mode:"authored",outcome:"同一镜头读取先前的缓存",output:"mp4",inputs_from:[{need:"bake",format:"fluid-mesh-cache"}]};
 const query={needs:[material,liquid,reader]};
 const probe=await call("matchCapabilityNeeds",query);
 assert.equal(probe.results[1].gap,"no-contract");
 const entry=JSON.parse(await readFile(join(root,"scripts/capabilities/forma-3d.json"),"utf8"));
 const route=(id,effect,mode,accepts,produces)=>({id,effect,dimension:"3d",mode,accepts,produces,
   gives:"隔离测试适配示例",applies_when:"输入已声明",boundary:"不判断审美",check:"验证真实文件"});
 await call("upsertCapability",{...entry,slug:"fixture-liquid",contracts:[route("bake",liquid.effect,"simulation",[],[liquid.output])]});
 await call("upsertCapability",{...entry,slug:"fixture-reader",contracts:[route("consume","spatial-shot","authored",["fluid-mesh-cache"],["mp4"])]});
 const match=(await call("matchCapabilityNeeds",query)).results;
 assert.equal(match[1].candidates[0].slug,"fixture-liquid");
 assert.equal(match[2].candidates[0].readiness,"waiting-upstream");
 await bad("matchCapabilityNeeds",{needs:[reader,liquid]},/上游/);
 await bad("matchCapabilityNeeds",{needs:[liquid,{...reader,inputs:["fluid-mesh-cache"]}]},/上游/);
 const {id:run_id}=await call("createRun",{project_id});
 const key="test";
 await call("planRunSteps",{run_id,steps:[{key,title:"能力证据",capability_plan:{scene_id:"shot",query}}]});
 await call("claimRun",{id:run_id,claimed_by:"fixture"});
 await call("startRun",{id:run_id});
 await call("updateRunStep",{run_id,key,status:"running",note:"生成并消费缓存"});
 const frameDefs=[];
 for(let i=0;i<3;i++){
   const file=i+".glb", bytes=triangle(-.7+.32*i);
   await writeFile(join(media,"mesh",file),bytes);frameDefs.push({file,sha256:sha(bytes)});
 }
 const cache="mesh/cache.json", out="fixture.mp4", receipt="render.json";
 const manifest={format:"forma.mesh-cache@1",scene_id:"shot",fps:24,start_frame:0,frames:frameDefs};
 await mk(cache,manifest);
 let rendered=0;
 await renderMeshCache({cache:join(media,cache),ref:ref(cache),output:join(media,out),receipt:join(media,receipt),
  async draw(glb,{index}){
   const offset=28+glb.readUInt32LE(12);
   const x=glb.readFloatLE(offset);
   const w=96,h=64,pix=Buffer.alloc(w*h*3,38),at=Math.round((x+1)*w*.48);
   for(let yy=18;yy<46;yy++)for(let xx=at;xx<at+9+(yy-18)/2;xx++){
    const p=(yy*w+xx)*3;pix[p]=215;pix[p+1]=119;pix[p+2]=43;
   }
   await writeFile(join(temp,"image-"+index+".ppm"),Buffer.concat([Buffer.from("P6\n96 64\n255\n"),pix]));
   rendered++;
  },
  finish(){
    assert.equal(rendered,3);
    execFileSync(mediaTool("ffmpeg",root),["-v","error","-y","-framerate","24","-i",join(temp,"image-%d.ppm"),"-c:v","libx264","-pix_fmt","yuv420p",join(media,out)]);
  },
 });
 const video={label:"可播放试样",ref:ref(out)};
 const cap=(need,path,inputs=[],rr)=>({goal_key:key,need,ref:ref(path),note:"隔离回归证据",inputs,...(rr&&{render_receipt:ref(rr)})});
 const batch={run_id,outputs:[video],covers:["shot"]};
 const status=await call("addRunBatch",batch);
 await call("updateRunStep",{run_id,key,status:"completed",note:"预览可播放，生产证据未齐"});
 await bad("completeRun",{id:run_id},/本批缺少必需能力证据/);
 await bad("acceptRunBatch",{run_id,batch_id:status.batch_id},/本批缺少必需能力证据/);
 await bad("addRunBatch",{...batch,capability_evidence:[cap("bake",out)]},/不能用预览视频替代/);
 const positive={...batch,outputs:[video,{label:"缓存",ref:ref(cache)},{label:"渲染回执",ref:ref(receipt)}],
   capability_evidence:[cap("surface",out),cap("bake",cache),cap("shot",out,[ref(cache)],receipt)]};
 const fakeLink={...positive,capability_evidence:[...positive.capability_evidence.slice(0,2),cap("shot",out,[],receipt)]};
 await bad("addRunBatch",fakeLink,/同一份上游产物/);
 const bytes=await readFile(join(media,receipt));
 const wrong=JSON.parse(bytes);wrong.output_sha256="0".repeat(64);await mk(receipt,wrong);
 await bad("addRunBatch",positive,/回执与缓存/);
 await writeFile(join(media,receipt),bytes);
 await mk(cache,{...manifest,frames:frameDefs.slice(0,2)});
 await bad("addRunBatch",positive,/帧范围/);
 await mk(cache,manifest);
 const accepted=await call("addRunBatch",positive);
 const before=(await call("listRuns",{run_id})).runs[0];
 assert.equal(before.batches.at(-1).capability_evidence.find(e=>e.need==="shot").receipt_digest,sha(bytes));
 await writeFile(join(media,"mesh","1.glb"),triangle(.5));
 await bad("completeRun",{id:run_id},/内容签名不一致/);
 await writeFile(join(media,"mesh","1.glb"),triangle(-.7+.32));
 await call("acceptRunBatch",{run_id,batch_id:accepted.batch_id});
 await call("completeRun",{id:run_id});
 assert.equal((await call("listRuns",{run_id})).runs[0].status,"done");
 console.log("PASS: extensible effect, input dependency, playable preview blocked at closeout, same batch cache+renderer receipt, mutation rejected, verified batch accepted.");
} finally {child.kill();await end;}
