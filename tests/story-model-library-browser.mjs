// Real UI insertion + AI edit + guarded 960x540 take. Run with bun after vite build.
import assert from "node:assert/strict";
import {spawn,execFileSync} from "node:child_process";
import {mediaTool} from "../scripts/lib/media-tools.mjs";
import {mkdir,mkdtemp,writeFile,readFile,rm} from "node:fs/promises";
import {resolve} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {chromium} from "playwright";
import {sampleTexturedBoxGlb,sampleGlb} from "./helpers/model-glb.ts";
import {directorCall} from "../scripts/lib/director-api.mjs";

const root=process.cwd();
await mkdir(resolve(root,"work"),{recursive:true});
const dir=await mkdtemp(resolve(root,"work/studio-glb-"));
const library=resolve(dir,"library"),assets=resolve(library,"guides/design-assets");
await mkdir(assets,{recursive:true});
await writeFile(resolve(assets,"catalog.json"),'{"resources":[]}');
const port=process.env.DIRECTOR_STUDIO_MODEL_PORT??"18887",base="http://127.0.0.1:"+port;
const service=spawn(process.execPath,["runtime/server.ts"],{env:{...process.env,DIRECTOR_PORT:port,DIRECTOR_DATA_DIR:resolve(dir,"data"),DIRECTOR_LIBRARY_DIR:library,DIRECTOR_DELIVERABLES_DIR:resolve(dir,"deliverables")},stdio:["ignore","pipe","pipe"]});
let logs="",browser,passed=false;
service.stdout.on("data",x=>logs+=x);service.stderr.on("data",x=>logs+=x);
const call=(name,args={})=>directorCall(name,args,base);
try{
 for(let i=0;i<100;i++){const h=await fetch(base+"/api/health").then(r=>r.json()).catch(()=>null);if(h?.pid===service.pid)break;if(i===99||service.exitCode!==null)throw Error(logs||"启动失败");await delay(100);}
 const {id:project_id}=await call("createProject",{goal:"复用模型编排镜头",keyword_hints:false});
 const bytes=sampleTexturedBoxGlb();
 const store=await call("saveDesignResource",{catalog:"design-assets",id:"test-box",expected:null,entry:{kind:"model",title:"青色道具箱",summary:"实际闭合网格",keywords:["箱体"]},files:[{role:"file",name:"box.glb",data_base64:bytes.toString("base64")}]});
 const file=store.entry.files[0],pin={resource_id:store.entry.id,ref:file.ref,sha256:file.model.sha256,bytes:file.model.bytes};
 const executablePath=process.env.DIRECTOR_TEST_BROWSER||process.env.DIRECTOR_DEBUG_BROWSER;
 browser=await chromium.launch({executablePath:executablePath||undefined,headless:true,args:["--no-sandbox","--enable-unsafe-swiftshader","--use-gl=angle","--use-angle=swiftshader"]});
 const page=await browser.newPage({viewport:{width:1500,height:920}});
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 let modelReads=0;page.on("request",r=>{if(new URL(r.url()).pathname===pin.ref)modelReads++;});
 const open=()=>page.goto(base+"/?module=design&project="+project_id+"&designView=story");
 await open();
 const editor=page.getByRole("region",{name:"剧情影棚编辑器",exact:true});
 const button=name=>editor.getByRole("button",{name,exact:true}),viewport=editor.getByTestId("story-viewport");
 await button("三维模型").click();
 await editor.getByRole("list",{name:"可添加三维模型"}).getByRole("button",{name:/青色道具箱/}).click();
 await viewport.and(page.locator('[data-story-models="ready"]')).waitFor({timeout:20000});
 const list=editor.getByRole("list",{name:"场景对象"});
 assert.equal(await list.locator("li").count(),1);
 const y=editor.getByLabel("位置 Y",{exact:true});
 await y.fill("1");await y.press("Enter");
 // Add a second instance of the same file. Pool must fetch the original only once.
 await button("三维模型").click();await editor.getByRole("list",{name:"可添加三维模型"}).getByRole("button",{name:/青色道具箱/}).click();
 await viewport.and(page.locator('[data-story-models="ready"]')).waitFor({timeout:20000});
 assert.equal(modelReads,1);
 await button("保存场景").click();await editor.getByText("已保存 · r1",{exact:true}).waitFor();
 const first=await call("getStoryStage",{project_id});assert.equal(first.stage.objects.length,2);
 assert.deepEqual(first.stage.objects.map(o=>o.model),[pin,pin]);
 if(process.env.DIRECTOR_STUDIO_MODEL_PROOF)await page.screenshot({path:process.env.DIRECTOR_STUDIO_MODEL_PROOF});
 assert.deepEqual(errors,[]);
 await browser.close();browser=undefined;
 const [one,two]=first.stage.objects;
 const patch=await call("patchStoryStage",{project_id,expected_revision:first.revision,operations:[
  {kind:"update_object",id:one.id,changes:{position:[-1.6,1.05,0]}},
  {kind:"set_object_key",id:one.id,key:{time:2,position:[0,1.05,1],rotation:[0,70,0],scale:[1.6,1.6,1.6]}},
  {kind:"update_object",id:two.id,changes:{position:[1.3,1.05,-1],rotation:[0,-30,0]}},
  {kind:"update_camera",changes:{position:[0,2.3,7],target:[0,1,0],fov:38}},
  {kind:"set_camera_key",key:{time:2,position:[4,2.6,6],target:[0,1,0]}},
 ]});
 console.log("PASS: UI and AI edits; starting stills");
 const firstDir=resolve(dir,"capture0"),endDir=resolve(dir,"capture2");await mkdir(firstDir);await mkdir(endDir);
 const still=t=>({base,projectId:project_id,target:"studio",locator:{stage_revision:patch.revision},time:t});
 // Use the same Node CLI runtime as production for isolated browser capture.
 const capture=(target,out)=>JSON.parse(execFileSync(process.env.DIRECTOR_TEST_NODE||"node",["--input-type=module","-e",`
   import {previewCreativeArtifact} from "./scripts/lib/creative-preview.mjs";
   console.log(JSON.stringify(await previewCreativeArtifact(JSON.parse(process.argv[1]),process.argv[2])));
 `,JSON.stringify(target),out],{timeout:60000,encoding:"utf8"}));
 const a=capture(still(0),firstDir);console.log("still 0",a);assert.ok(a.ready,JSON.stringify(a));
 const b=capture(still(2),endDir);console.log("still 2",b);
 assert.ok(a.ready,JSON.stringify(a));assert.ok(b.ready,JSON.stringify(b));
 const firstPng=await readFile(resolve(firstDir,a.preview)),lastPng=await readFile(resolve(endDir,b.preview));
 assert.equal(lastPng.readUInt32BE(16),960);assert.equal(lastPng.readUInt32BE(20),540);assert.notDeepEqual(firstPng,lastPng);
 // The stored texture is a saturated cyan/gold checker. A geometry-only
 // capture of white boxes must not pass this assertion.
 const rgb=execFileSync(mediaTool("ffmpeg"),["-v","error","-i",resolve(endDir,b.preview),"-frames:v","1","-f","rawvideo","-pix_fmt","rgb24","-"],{maxBuffer:4*1024*1024});
 let colored=0;for(let i=0;i<rgb.length;i+=3)if(Math.max(rgb[i],rgb[i+1],rgb[i+2])-Math.min(rgb[i],rgb[i+1],rgb[i+2])>45)colored++;
 assert.ok(colored>8000,"embedded model texture did not survive capture: "+colored);
 // Malicious or damaged original must not yield a plausible empty capture.
 await writeFile(resolve(library,"."+pin.ref),sampleGlb(5));
 const badDir=resolve(dir,"bad");await mkdir(badDir);
 const rejected=capture(still(2),badDir);
 assert.equal(rejected.ready,false);assert.equal(rejected.issues[0].code,"preview_model_unavailable");
 assert.equal((await call("getStoryStage",{project_id})).revision,patch.revision);
 console.log("PASS: actual UI insert, shared GLB fetch, saved pins, AI transform + camera, real guarded stills, tamper rejected");
 passed=true;
}finally{
 await browser?.close();if(service.exitCode===null){const end=new Promise(r=>service.once("exit",r));service.kill();await end;}
 if(passed)await rm(dir,{recursive:true,force:true});else console.error(logs,dir);
}
