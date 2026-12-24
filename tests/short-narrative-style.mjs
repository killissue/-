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
 for(const frame of [72,80,88,96,155]){
  const {png,...state}=await page.evaluate(i=>window.formaNarrativeFrame(i),frame);
  await writeFile(resolve(out,'frame-'+frame+'.png'),Buffer.from(png.split(',')[1],'base64'));
  if(frame===155){
   await page.evaluate(()=>window.formaNarrativeStyle('diagram'));
   const {png:other,...state2}=await page.evaluate(i=>window.formaNarrativeFrame(i),frame);
   assert.deepEqual(state2,state);assert.notEqual(other,png);
   await writeFile(resolve(out,'diagram-'+frame+'.png'),Buffer.from(other.split(',')[1],'base64'));
   await page.evaluate(()=>window.formaNarrativeStyle('original'));
   const restored=await page.evaluate(i=>window.formaNarrativeFrame(i),frame);assert.equal(restored.png,png);
  }
 }
 console.log('PASS independent visual profile; two renderings, same physical state and exact baseline restore');
} finally{await browser?.close();server.close();}
