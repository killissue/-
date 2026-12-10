import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { readFile, stat, mkdtemp, rm, copyFile, mkdir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';

const usage='node run.mjs preview|verify|render [--action carry] [--preset file.json] [--out new.mp4] [--audio input.wav] [--python python3] [--frames-dir new-folder]';
const here=new URL('./',import.meta.url);
const local=p=>fileURLToPath(new URL(p,here));
const [mode='preview',...args]=process.argv.slice(2);
const opts={};
function parse(){
 if(['--help','-h','help'].includes(mode)){console.log(usage);return false}
 if(!['preview','verify','render'].includes(mode))throw Error(usage);
 const allowed={preview:['action','preset'],verify:['action','preset','frames-dir'],render:['action','preset','out','audio','python']}[mode];
 for(let i=0;i<args.length;i+=2){
  const k=args[i].slice(2),v=args[i+1];
  if(!args[i].startsWith('--')||!allowed.includes(k)||Object.hasOwn(opts,k)||!v||v.startsWith('--'))throw Error(usage);
  opts[k]=v;
 }
 if(opts.action!==undefined&&opts.action!=='carry')throw Error('--action 仅支持 carry；省略则仍是接雪');
 if(opts.action&&opts.preset)throw Error('拿杯短样不读取接雪配方');
 if(mode==='render'&&(!opts.out||!/\.mp4$/i.test(opts.out)))throw Error('render 需要 --out 新文件.mp4');
 return true;
}
const page=(preview)=>`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>3D 方块人动画</title><style>html,body{margin:0;background:#172741;color:#eee;font:15px system-ui}canvas{display:block;max-width:100%;height:auto!important}nav{display:flex;align-items:center;gap:8px;padding:10px}p{margin:8px 10px}button,input{font:inherit}</style><body>${preview?'<nav><button id="play" disabled>播放</button><input id="seek" type="range" min="0" max="15" step="0.0416667" value="0" aria-label="时间轴"><span id="stamp"></span><button id="verify">检查动作</button></nav><p id="status" role="status">本机预览，不含音轨</p><script type="module" src="/preview.js"></script>':'<script type="module" src="/film.js"></script>'}</body></html>`;
async function serve(){
 const raw=opts.preset?resolve(opts.preset):local('preset.json');
 if((await stat(raw)).size>8192)throw Error('配方超过 8 KB');
 const p=JSON.parse(await readFile(raw,'utf8'));
 if(p?.format!=='director.block-person-animation/v1'||typeof p.title!=='string'||!p.title.trim()||Array.from(p.title).length>8||!/^[#][\da-f]{6}$/i.test(p.keyLight)||Object.keys(p).some(k=>!['format','title','keyLight','character'].includes(k)))throw Error('配方应包含 format、1–8 字标题与 #RRGGBB 主灯色');
 if(p.character!==undefined && p.character!=='kuangya')throw Error('内置角色仅支持 kuangya');
 const req=createRequire(import.meta.url),{build}=createRequire(req.resolve('vite/package.json'))('esbuild');
 const js=await build({entryPoints:[local(opts.action==='carry'?'carry-demo.mjs':'film.mjs')],bundle:true,write:false,format:'esm',platform:'browser',target:'es2022',legalComments:'inline',minify:true});
 const map=new Map([
  ['/',['text/html; charset=utf-8',Buffer.from(page(true))]],
  ['/capture',['text/html; charset=utf-8',Buffer.from(page(false))]],
  ['/film.js',['text/javascript; charset=utf-8',js.outputFiles[0].contents]],
  ['/preview.js',['text/javascript; charset=utf-8',await readFile(local('preview.mjs'))]],
  ['/preset.json',['application/json',Buffer.from(JSON.stringify(p))]],
  ['/character.vrm',['model/gltf-binary',await readFile(local('../models/kuangya-miner.vrm'))]],
 ]);
 const csp="default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self' blob: data:; img-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
 const server=createServer((req,res)=>{
  if(req.headers.host!==`127.0.0.1:${server.address()?.port}`){res.writeHead(403).end();return}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405).end();return}
  const row=map.get(req.url);if(!row){res.writeHead(404).end();return}
  res.writeHead(200,{'Content-Type':row[0],'Content-Length':row[1].byteLength,'Content-Security-Policy':csp,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(req.method==='HEAD'?undefined:row[1]);
 });
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 return {server,url:`http://127.0.0.1:${server.address().port}`};
}
async function sub(bin,args,opts={}){
 const p=spawn(bin,args,{stdio:'inherit',...opts});
 const [code]=await once(p,'close');if(code!==0)throw Error(bin+' 退出：'+code);
}
async function run(s){
 const carry=opts.action==='carry', duration=carry?7.25:15, frameCount=duration*24;
 const {chromium}=await import('playwright');const path=process.env.DIRECTOR_RIG_BROWSER;
 const browser=await chromium.launch({headless:true,...path?{executablePath:path}:process.platform==='win32'?{channel:'msedge'}:{},
  args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 let tmp;
 try{
  const p=await browser.newPage({viewport:{width:carry?640:480,height:carry?360:854},deviceScaleFactor:1});const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const outside=[];
  await p.route('**/*',route=>{const url=route.request().url();if(!url.startsWith(s.url+'/')&&!url.startsWith('blob:'+s.url+'/')&&!url.startsWith('data:')){outside.push(url);return route.abort()}return route.continue()});
  await p.goto(s.url+'/capture');
  try{await p.waitForFunction(()=>window.ready,{}, {timeout:20000})}catch(e){throw Error(errors[0]??e.message)}
  const report=await p.evaluate(()=>window.validate());
  if((carry?!report.ok:(report.samples!==601||!['注塑蜂蜜黄','青松绿工服','暖白灯罩'].every(n=>report.materials.includes(n))||report.unreached||![report.worstHand,report.worstFoot,report.maxPalmGap].every(Number.isFinite)||report.worstFoot>.002||report.worstHand>.002||report.maxPalmGap>.004))||outside.length||errors.length)throw Error(JSON.stringify({report,outside,errors}));
  const negativeControls=[];
  if(carry&&mode==='verify'){
   for(const [fault,kind] of [['slide','support-slide'],['jump','handoff'],['elbow','elbow-flip']]){
    const r=await p.evaluate(caseName=>window.validate(caseName),fault);
    const issue=r.failures.find(x=>x.kind===kind);
    if(r.ok||!issue)throw Error('自检未能拦下故障注入：'+fault);
    negativeControls.push(issue);
   }
  }
  console.log(JSON.stringify({...report,...(carry?{negativeControls}:{}),externalRequests:outside.length},null,2));
  if(mode==='verify'){
   if(opts['frames-dir']){const dir=resolve(opts['frames-dir']);await mkdir(dir);
    for(const [i,t] of [0.88,3.88,6.34,8.32,9.50,12.74].entries()){
      await p.evaluate(t=>window.frame(t),t);await p.screenshot({path:join(dir,`frame-${i+1}.png`)});
    }}
   return;
  }
  const out=resolve(opts.out);try{await stat(out);throw Error('输出文件已存在：'+out)}catch(e){if(e.code!=='ENOENT')throw e}
  tmp=await mkdtemp(join(tmpdir(),'director-block-'));const video=join(tmp,'out.mp4');
  if(!opts.audio&&!carry)await sub(opts.python??(process.platform==='win32'?'python':'python3'),[local('audio.py')],{cwd:tmp});
  const audio=opts.audio?[ '-i',resolve(opts.audio) ]:carry?[]:['-i',join(tmp,'block-audio.wav')];
  const audioOptions=audio.length?['-c:a','aac','-b:a','128k','-af','apad']:['-an'];
  const ff=spawn('ffmpeg',['-v','error','-n','-f','image2pipe','-vcodec','mjpeg','-framerate','24','-i','-',...audio,...(carry?[]:['-vf','scale=720:1280:flags=lanczos']),'-c:v','libx264','-preset','fast','-threads','4','-crf','19','-pix_fmt','yuv420p',...audioOptions,'-movflags','+faststart','-t',String(duration),video],{stdio:['pipe','ignore','inherit']});
  let exit, failure;
  ff.on('error',e=>{failure=e});ff.stdin.on('error',e=>{failure??=e});
  const finished=new Promise(ok=>ff.once('close',v=>{exit=v;ok()}));
  try{
   for(let i=0;i<frameCount;i++){
    if(failure||exit!==undefined)throw failure??Error('FFmpeg 提前结束');
    await p.evaluate(t=>window.frame(t),i/24);
    const buf=await p.screenshot({type:'jpeg',quality:93});
    await new Promise((ok,fail)=>ff.stdin.write(buf,e=>e?fail(e):ok()));
   }
   ff.stdin.end();await finished;if(exit!==0||failure||outside.length||errors.length)throw failure??Error('导出失败：'+(errors[0]??exit));
  }catch(e){ff.stdin.destroy();ff.kill();await finished;throw e}
  await sub('ffmpeg',['-v','error','-xerror','-i',video,'-f','null','-']);
  if(carry){
   const fields=await new Promise((ok,fail)=>{
    const pr=spawn('ffprobe',['-v','error','-select_streams','v:0','-count_frames','-show_entries','stream=nb_read_frames,duration','-of','json',video],{stdio:['ignore','pipe','inherit']});
    let out='';pr.stdout.on('data',d=>out+=d);pr.once('error',fail);pr.once('close',code=>code===0?ok(out):fail(Error('无法核对导出帧数')));
   });
   const stream=JSON.parse(fields).streams[0], seconds=Number(stream?.duration);
   if(Number(stream?.nb_read_frames)!==frameCount||!Number.isFinite(seconds)||Math.abs(seconds-duration)>.001)throw Error('拿杯短样帧数或时长不符');
  }
  await copyFile(video,out,constants.COPYFILE_EXCL);
  console.log(out);
 }finally{await browser.close();if(tmp)await rm(tmp,{recursive:true,force:true})}
}
try{
 if(parse()){
  const s=await serve();
  if(mode==='preview')console.log(s.url+'/');else try{await run(s)}finally{s.server.close()}
 }
}catch(e){console.error(e.message);process.exitCode=1}
