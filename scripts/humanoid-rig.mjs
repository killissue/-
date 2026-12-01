import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFile, stat, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root=new URL('../integrations/humanoid-rig/',import.meta.url);
const help=`导演台 · 本地人形骨骼能力
node scripts/humanoid-rig.mjs install-demo [--model 已有的示例.vrm]
node scripts/humanoid-rig.mjs preview [--model 人物.vrm] [--action 动作.json]
node scripts/humanoid-rig.mjs inspect [--model 人物.vrm]
node scripts/humanoid-rig.mjs verify [--model 人物.vrm] [--action 动作.json]
node scripts/humanoid-rig.mjs bake --out 新文件.json [--model 人物.vrm] [--action 动作.json]
自动检查与烘焙用本机 Chromium/Edge；可设 DIRECTOR_RIG_BROWSER 指定可执行文件。`;
const [mode='preview',...args]=process.argv.slice(2);
const opts=new Map();
function parseArgs() {
 if(['--help','-h','help'].includes(mode)){console.log(help);return false;}
 if(!['preview','inspect','verify','bake','install-demo'].includes(mode))throw Error(help);
 for(let i=0;i<args.length;i+=2){
  const k=args[i],v=args[i+1];
  if(!['--model','--action','--out'].includes(k)||!v||v.startsWith('--')||opts.has(k))throw Error('参数无效：'+k);
  opts.set(k,v);
 }
 if((mode==='bake')!==opts.has('--out'))throw Error('仅 bake 接收且必须提供 --out 新文件.json');
 if(['inspect','install-demo'].includes(mode)&&opts.has('--action'))throw Error(mode+' 不读取动作配方');
 return true;
}
const file=(f,local)=>f?resolve(f):new URL(local,root);
async function bounded(source,max) {
 const info=await stat(source);
 if(!info.isFile()||info.size>max)throw Error('文件不存在、不是常规文件或超过体积限制');
 const data=await readFile(source);
 if(data.byteLength>max)throw Error('文件超过体积限制');
 return data;
}
function inspectModel(bytes) {
 if(bytes.length<20||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length||bytes.toString('ascii',16,20)!=='JSON'||bytes.readUInt32LE(12)>bytes.length-20)throw Error('需要一个有效的 VRM/GLB 2.0 文件');
 const j=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
 const vrm=j.extensions?.VRMC_vrm;
 if(!vrm?.humanoid?.humanBones||!j.skins?.length)throw Error('需要包含人体骨架和蒙皮的 VRM 1.0 文件');
 // An offline, embedded-only asset: reject sidecars/network references before serving.
 JSON.stringify(j,(k,v)=>{
  if(k.toLowerCase()==='uri'&&typeof v==='string'&&!/^data:[^,]*;base64,/i.test(v))throw Error('模型引用了外部资源，只支持资源内嵌的单个 VRM 文件');
  return v;
 });
 return {format:'director.humanoid.model-v1',name:String(vrm.meta?.name??''),boneNames:Object.keys(vrm.humanoid.humanBones),skins:j.skins.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
const sampleHash='12c2b97e95e700783a6a550dc0eee2d7880aeedccef9ae67bc4c5a2f0f2631a2';
const sampleUrl='https://pixiv.github.io/three-vrm/packages/three-vrm-animation/examples/models/VRM1_Constraint_Twist_Sample.vrm';
const example=new URL('examples/Twist-Sample.vrm',root);
async function installDemo(){
 try{
  const existing=inspectModel(await bounded(example,14*1024*1024));
  if(existing.sha256!==sampleHash)throw Error('示例位置已有不同内容，未覆盖');
  console.log('示例模型已就绪');return;
 }catch(e){if(e.code!=='ENOENT')throw e;}
 let bytes;
 if(opts.has('--model'))bytes=await bounded(resolve(opts.get('--model')),14*1024*1024);
 else {
  const res=await fetch(sampleUrl,{redirect:'error',signal:AbortSignal.timeout(60000)});
  if(!res.ok||!res.body)throw Error('示例模型下载失败：HTTP '+res.status);
  const reader=res.body.getReader(),parts=[];let size=0;
  for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>14*1024*1024){await reader.cancel();throw Error('示例模型体积超限');}parts.push(value);}
  bytes=Buffer.concat(parts,size);
 }
 if(inspectModel(bytes).sha256!==sampleHash)throw Error('示例模型 SHA-256 未通过；未写入');
 await mkdir(new URL('examples/',root),{recursive:true});
 await writeFile(example,bytes,{flag:'wx'});
 console.log('示例模型已校验并写入，可离线使用');
}
async function readModel(){
 try{return await bounded(file(opts.get('--model'),'examples/Twist-Sample.vrm'),80*1024*1024);}
 catch(e){if(e.code==='ENOENT'&&!opts.has('--model'))throw Error('缺少示例模型。先执行 node scripts/humanoid-rig.mjs install-demo，或用 --model 指定已有 VRM。');throw e;}
}
async function getAction(){
 const a=JSON.parse(await bounded(file(opts.get('--action'),'action.json'),65536));
 const vec=k=>Array.isArray(a?.[k])&&a[k].length===3&&a[k].every(x=>Number.isFinite(x)&&Math.abs(x)<10);
 if(a?.format!=='director.humanoid.pickup-v1'||!['bend','take','put','lift','gripOffset'].every(vec)||Math.hypot(...a.bend)<.05)throw new Error('取放配方无效：检查格式和三维向量');
 if(Math.abs(a.put[1]-a.take[1])>1e-6||a.take[1]<.14||a.lift[1]<a.take[1])throw new Error('第一版仅支持同一桌面取放，抬杯高度不得低于桌面');
 return a;
}
async function serve(model,action){
 const require=createRequire(import.meta.url);
 const {build}=createRequire(require.resolve('vite/package.json'))('esbuild');
 const bundle=await build({entryPoints:[fileURLToPath(new URL('preview.mjs',root))],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'inline'});
 const map=new Map([
  ['/', ['text/html; charset=utf-8',await readFile(new URL('preview.html',root))]],
  ['/launch.js',['text/javascript; charset=utf-8',await readFile(new URL('launch.mjs',root))]],
  ['/preview.js',['text/javascript; charset=utf-8',bundle.outputFiles[0].contents]],
  ['/model.vrm',['model/gltf-binary',model]],
  ['/action.json',['application/json',Buffer.from(JSON.stringify(action))]]
 ]);
 const csp="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' blob: data:; worker-src blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
 const server=createServer((req,res)=>{
  const addr=server.address();
  if(req.headers.host!==`127.0.0.1:${addr?.port}`){res.writeHead(403).end();return;}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'}).end();return;}
  const row=map.get(req.url);
  if(!row){res.writeHead(404).end();return;}
  res.writeHead(200,{'Content-Type':row[0],'Content-Length':row[1].byteLength,'Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff','Cache-Control':'no-store'});
  res.end(req.method==='HEAD'?undefined:row[1]);
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 return {server,url:`http://127.0.0.1:${server.address().port}/`};
}
async function checkBrowser(url,meta){
 const {chromium}=await import('playwright');
 const executablePath=process.env.DIRECTOR_RIG_BROWSER;
 const browser=await chromium.launch({headless:true,...executablePath?{executablePath}:process.platform==='win32'?{channel:'msedge'}:{},
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 try {
  const page=await browser.newPage({viewport:{width:980,height:620}});
  const unexpected=[];
  await page.route('**/*',route=>{
   if(!route.request().url().startsWith(url)){unexpected.push(route.request().url());return route.abort();}
   return route.continue();
  });
  await page.goto(url);
  await page.waitForFunction(()=>window.verify||window.rigInitError,{}, {timeout:30000});
  const initError=await page.evaluate(()=>window.rigInitError);
  if(initError)throw Error(initError);
  const [baseline,tuned]=await page.evaluate(()=>window.verify());
  const issues=[];
  if(!Object.values(tuned).every(Number.isFinite))issues.push('发现无效数值');
  if(tuned.below!==tuned.samples)issues.push('肘部抬到肩部以上');
  if(tuned.lateral>tuned.armLength*.45)issues.push('最大外展超出本取放动作的警戒线（臂长的 45%）');
  if(tuned.rawFootDrift>.002||tuned.maxFoot>.002)issues.push('脚踝偏离脚锚超过 2 mm');
  if(tuned.maxGrip>.002||tuned.rawWrist>.002||tuned.wristError>.002)issues.push('手腕或杯子错位超过 2 mm');
  if(tuned.jump>.018)issues.push('相邻 10 ms 肘部跳变超过 18 mm');
  if(unexpected.length)issues.push('发现非本机请求');
  const report={ok:!issues.length,model:meta.name,modelSha256:meta.sha256,baseline,tuned,issues,externalRequests:unexpected.length};
  if(!report.ok){console.log(JSON.stringify(report,null,2));process.exitCode=1;return;}
  if(mode==='bake'){
   const clip=await page.evaluate(()=>window.bake());
   if(clip.frames.length!==121||clip.frames.some(f=>![...f.hips,...f.cup,...Object.values(f.bones).flat()].every(Number.isFinite)))throw Error('姿态输出不完整');
   await writeFile(resolve(opts.get('--out')),JSON.stringify({...clip,modelSha256:meta.sha256},null,2)+'\n',{flag:'wx'});
   report.framesWritten=clip.frames.length;
  }
  console.log(JSON.stringify(report,null,2));
 } finally {await browser.close();}
}
try {
 if(parseArgs()&&mode==='install-demo')await installDemo();
 else if(['preview','inspect','verify','bake'].includes(mode)){
  const model=await readModel();
  const meta=inspectModel(model);
  if(mode==='inspect')console.log(JSON.stringify(meta,null,2));
  else{
   const action=await getAction();
   const {server,url}=await serve(model,action);
   if(mode==='preview')console.log(url);
   else try{await checkBrowser(url,meta);}finally{server.close();}
  }
 }
} catch(e){console.error(e.message);process.exitCode=1;}
