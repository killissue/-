// End-to-end: existing resource guidance -> script -> scenes -> run -> actual
// renderer (optional pre-rendered proof may be reused) -> reviewable output.
import assert from 'node:assert/strict';
import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createApplication} from '../runtime/application.ts';
import {contextHub} from '../runtime/context-hub.ts';
import {mediaTool} from '../scripts/lib/media-tools.mjs';
const root=process.cwd(),dir=resolve(process.argv[2]||'work/short-narrative-flow');
await mkdir(dir,{recursive:false});
const deliverables=resolve(dir,'deliverables');await mkdir(deliverables);
const app=await createApplication(root,resolve(dir,'data'),true,{libraryDir:resolve(root,'library'),deliverablesDir:deliverables});
const call=async(n,args={})=>(await app.call(n,args)).data;
try{
 const p=await call('createProject',{name:'支点之外',goal:'十秒节奏性短叙事动画，三维卡通材质。用同一石块、同一个人和相同的力，展示改变力臂会改变抬升结果。'});
 assert.ok(p.resource_stage_guidance.some(g=>g.resource_id==='code-animation-m5'));
 assert.ok((await call('listCapabilities',{query:'rewrite-video-draft'})).capabilities.some(c=>c.slug==='rewrite-video-draft'));
 await call('setProjectFps',{project_id:p.id,fps:20});
 // Original concise script, authored from returned guidance (not model response).
 await call('saveVersion',{project_id:p.id,script:'同一块石头。靠近支点，压不动。移到远端，同样的力，石头抬起来。',change_reason:'把解释压缩成两次可见因果'});
 const beats=[['setup','建立同一石块与支点',20],['short','同一力在近端压下，石块不动',58],['long','移到远端，压下后石块逐渐抬升',88],['answer','保持远端受力，结果停稳',34]];
 for(const [slug,intent,dur_frames] of beats)await call('upsertScene',{project_id:p.id,slug,title:intent,intent,dur_frames,style:'三维卡通材质',motion:intent,camera:({setup:'建立空间构图，拍出支点、石块与人物',short:'近端施力推近镜头，力与结果保持同框',long:'跟拍连续行走，再全景对照远端施力',answer:'景别转换，结果特写'})[slug]});
 await call('updateSceneResourcePlan',{project_id:p.id,operation:{kind:'scan'}});
 const run=await call('createRun',{project_id:p.id,title:'节奏性短叙事 · 独立样例验证'});
 const focus=await call('getRunFocus',{run_id:run.id,scene_id:'long'});
 const guide=focus.resource_stage_guidance;
 assert.ok(guide.some(g=>g.resources.includes('public-sign-figure')));
 assert.ok(guide.some(g=>g.resource_id==='code-animation-k26'));
 await call('planRunSteps',{run_id:run.id,steps:[{key:'render',title:'可见因果与角色接触试演、三维卡通材质渲染'}]});
 await call('claimRun',{id:run.id,claimed_by:'short-narrative-test'});await call('startRun',{id:run.id});
 await call('updateRunStep',{run_id:run.id,key:'render',status:'running',note:'按已匹配 M5、K26 和公共小人原模块制作'});
 let proof=process.argv[3]&&resolve(process.argv[3]);
 if(!proof){
  proof=resolve(dir,'render');
  const render=spawnSync('node',['tests/short-narrative-browser.mjs',proof],{stdio:'inherit',timeout:360000});assert.equal(render.status,0);
 }
 const ev=JSON.parse(await readFile(resolve(proof,'evidence.json'),'utf8'));
 assert.equal(ev.frames.length,200);assert.ok(ev.frames.at(-1).lift-ev.frames[0].lift>.12);assert.ok(ev.frames.every(f=>Number.isFinite(f.minClearance)&&f.minClearance>=-.0001&&Object.values(f.feet).some(foot=>foot.planted)&&(f.force===0||f.reach>.99999)));
 const output=resolve(deliverables,'lever-test.mp4');await copyFile(resolve(proof,'lever-test.mp4'),output);await copyFile(resolve(proof,'evidence.json'),resolve(deliverables,'lever-evidence.json'));
 const f=spawnSync(mediaTool('ffprobe'),['-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=nb_read_frames,width,height,r_frame_rate','-of','json',output],{encoding:'utf8'});
 assert.equal(f.status,0);assert.equal(+JSON.parse(f.stdout).streams[0].nb_read_frames,200);
 await call('updateRunStep',{run_id:run.id,key:'render',status:'completed',note:'真实200帧；两次等力臂比较、连续步态、角色板面净距、接触后转轴力矩积分与石块高度有独立证据'});
 const batch=await call('addRunBatch',{run_id:run.id,full_timeline:true,note:'试验样片，未由用户验收；无配乐，约束IK与转轴数值积分，不冒充全身刚体物理仿真',outputs:[{label:'支点之外 · 十秒实验',ref:'deliverables/lever-test.mp4'},{label:'逐帧动作证据',ref:'deliverables/lever-evidence.json'}]});
 const review=contextHub(app.raw,{run:run.id,stage:'review',compact:true},resolve(root,'library'));
 const summary=await call('getRunBrief',{run_id:run.id});assert.equal(summary.latest_batch.id,batch.batch_id);
 await writeFile(resolve(dir,'workbench-receipt.json'),JSON.stringify({project:p.id,run:run.id,batch:batch.batch_id,match:p.resource_stage_guidance,production:guide,review:review.brief.resource_stage_guidance,probe:JSON.parse(f.stdout)},null,2));
 console.log('PASS Forma project, four scenes, production guidance, run, 200-frame batch, review (not accepted)',p.id,run.id,batch.batch_id)
}finally{app.reader.raw.close();app.raw.close();}
