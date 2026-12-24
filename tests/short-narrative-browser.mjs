// Real render of new subject. Node, local Three.js/Chromium and FFmpeg; silent.
import {createServer} from 'node:http';
import {readFile,mkdir,writeFile,stat} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mediaTool,renderBrowser} from '../scripts/lib/media-tools.mjs';
const root=process.cwd(),out=resolve(process.argv[2]||'work/short-narrative-test');
await mkdir(out,{recursive:false});
const server=createServer(async(req,res)=>{
 try{
  const path=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));
  if(!path.startsWith(root+sep)||!(req.url==='/shared/story-camera.mjs'||['/library/guides/design-assets/','/node_modules/three/build/','/node_modules/three/examples/jsm/geometries/'].some(x=>req.url.startsWith(x))))throw Error('outside assets');
  const bytes=await readFile(path);res.setHeader('Content-Type',extname(path)==='.html'?'text/html':'text/javascript');res.end(bytes);
 }catch{res.writeHead(404);res.end();}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));let browser;
try{
 browser=await chromium.launch({executablePath:renderBrowser([chromium.executablePath()]),headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader']});
 const page=await browser.newPage({viewport:{width:540,height:960}});const faults=[];
 page.on('pageerror',e=>faults.push(e.message));page.on('console',m=>{if(m.type()==='error')faults.push(m.text());});
 await page.goto('http://127.0.0.1:'+server.address().port+'/library/guides/design-assets/code-animation-k26/lever-example.html');
 await page.waitForFunction(()=>typeof window.formaNarrativeFrame==='function',{timeout:15000});
 const plan=await page.evaluate(()=>window.formaNarrativePlan);assert.deepEqual(plan.findings,[]);
 const frames=[];for(let frame=0;frame<plan.duration*plan.fps;frame++){
  const {png,...evidence}=await page.evaluate(i=>window.formaNarrativeFrame(i),frame);
  await writeFile(resolve(out,('0000'+frame).slice(-4)+'.png'),Buffer.from(png.split(',')[1],'base64'));frames.push(evidence);
 }
 assert.ok(frames.filter(v=>v.beat==='short').every(v=>v.angle===0));
 assert.ok(frames.at(-1).lift-frames[0].lift>.12);
 assert.ok(frames.filter(v=>v.error!==null).every(v=>v.error<1e-6));
 assert.ok(frames.every(v=>Number.isFinite(v.minClearance)&&v.minClearance>=-0.0001),'actor geometry penetrates board or press pad');
 assert.ok(frames.filter(v=>v.error!==null).every(v=>v.minClearance<.003),'hand surface must actually contact press pad');
 assert.ok(!frames[0].short.lifts&&frames[0].long.lifts);
 assert.ok(frames.every(v=>v.force===0||v.reach>.99999),'no impulse before physical contact');
 assert.ok(frames.every(v=>Object.values(v.feet).some(f=>f.planted)),'one foot must support the actor');
 const distance=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 for(let i=1;i<frames.length;i++){
  const a=frames[i-1],b=frames[i];assert.ok(distance(a.body,b.body)<.065,'body may not teleport');
  for(const k of ['N','F']){
   const f=a.feet[k],g=b.feet[k];assert.ok(g.position[1]>=.05-1e-7,'feet cannot sink through ground');
   if(f.planted&&g.planted)assert.ok(distance(f.position,g.position)<1e-7,'stance foot may not slide');
  }
 }
 assert.ok(frames.some(f=>!f.feet.N.planted)&&frames.some(f=>!f.feet.F.planted),'actual alternation of swing limbs');
 const required={establish:['actor','load','pivot'],near:['actor','hand','load'],walk:['actor','N','F','pivot'],far:['actor','hand','load'],result:['pivot','load','support']};
 for(const f of frames){
  for(const id of required[f.cameraEvidence.shotId]){
   const [x,y,z]=f.cameraEvidence.screen[id];assert.ok(Math.abs(x)<.95&&Math.abs(y)<.95&&Math.abs(z)<=1,'required scene anchor outside framing: '+f.frame+'/'+id);
  }
 }
 const directed=await page.evaluate(()=>window.formaNarrativeFrame(88,false));
 await page.evaluate(()=>window.formaNarrativeCamera('fixed'));
 const fixed=await page.evaluate(()=>window.formaNarrativeFrame(88,false));
 const {cameraEvidence:a,...stateA}=directed,{cameraEvidence:b,...stateB}=fixed;
 assert.deepEqual(stateA,stateB);assert.notDeepEqual(a,b);
 await page.evaluate(()=>window.formaNarrativeCamera('directed'));
 assert.deepEqual(faults.filter(f=>!f.includes('favicon')),[]);
 const encode=spawnSync(mediaTool('ffmpeg'),['-v','error','-framerate',String(plan.fps),'-i',resolve(out,'%04d.png'),'-c:v','libx264','-crf','19','-pix_fmt','yuv420p','-movflags','+faststart','-an',resolve(out,'lever-test.mp4')],{encoding:'utf8'});
 assert.equal(encode.status,0,encode.stderr);
 await writeFile(resolve(out,'evidence.json'),JSON.stringify({plan,frames},null,2));console.log('PASS '+frames.length+' frames; grounded IK, mesh-to-board clearance, surface contact, planted walking, integrated torque and independent camera track');
} finally{await browser?.close();server.close();}
