import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const req=createRequire(import.meta.url);
const {chromium}=process.env.PLAYWRIGHT_PACKAGE?req(resolve(process.env.PLAYWRIGHT_PACKAGE)):req('playwright');
const [mode='verify',...args]=process.argv.slice(2);
const foreground=mode==='foreground';
if(!['verify','render','foreground'].includes(mode)||args.length>2||(mode==='verify'&&args.length)||((mode==='render'||foreground)&&(!args[0]||args[0].startsWith('-')||!args[0].toLowerCase().endsWith(foreground?'.mov':'.mp4')))){
 throw Error('用法：node render.mjs verify | render 输出.mp4 [角色或场景.json] | foreground 输出.mov [linlan/zhouheng 或前景场景.json]');
}
const target=mode!=='verify'?resolve(args[0]):null;
if(target&&existsSync(target))throw Error('不会覆盖已有文件：'+target);
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
try{
 const p=await b.newPage(), errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(new URL('./index.html?capture=1',import.meta.url).href);
 await p.waitForFunction(()=>window.hardlightPreview);
 const scene=args[1]&&!['both','linlan','zhouheng','dialogue'].includes(args[1])?JSON.parse(readFileSync(resolve(args[1]),'utf8')):(args[1]??'both');
 if(foreground&&typeof scene==='string'&&!['both','linlan','zhouheng'].includes(scene))throw Error('前景模式只能选一个角色');
 const meta=await p.evaluate(({s,foreground})=>{
  if(foreground){
   const src=typeof s==='string'?HardlightCast.foreground(s==='both'?'linlan':s):s;
   const engine=Hardlight.create(document.createElement('canvas'),src,{transparent:true});
   window.hardlightForeground=engine;
   return {width:engine.width,height:engine.height,fps:engine.fps,frames:engine.frames};
  }
  if(s!=='both')hardlightPreview.setScene(s==='dialogue'?HardlightPerformance.dialogue():typeof s==='string'?HardlightCast.sceneFor(s):s);
  return hardlightPreview.metadata();
 },{s:scene,foreground});
 if(mode==='verify'){
  const proof=await p.evaluate(()=>{
   const p=hardlightPreview,image=(f)=>p.renderFrame(f).toDataURL();
   const first=image(45), motion=image(148)!==first, repeat=image(45)===first;
   p.setOptions({lighting:false});const off=image(45)!==first;p.setOptions({lighting:true});
   const solo={};for(const who of ['linlan','zhouheng']){p.setScene(HardlightCast.sceneFor(who));solo[who]=image(45);}
   const a=document.createElement('canvas');
   const fixture={schema:'hardlight/1',width:124,height:110,fps:10,frames:10,background:'#000000',layers:[
    {id:'ray',type:'light',color:'#ff0000',d:'M0 0L20 -5L20 5Z',bind:{from:{layer:'lamp',anchor:'out'},to:{layer:'receiver',anchor:'hit'},fitLength:20}},
    {id:'moving',type:'group',tracks:{rotation:[[0,0],[1,20]]},transform:{x:18,y:21},layers:[{id:'lamp',type:'shape',d:'M0 0H19V10H0Z',color:'#333333',anchors:{out:[14,4]}}]},
    {id:'receiver',type:'shape',d:'M90 62H99V72H90Z',color:'#333333',anchors:{hit:[95,66]}}]};
   const j=Hardlight.create(a,fixture);
   let max=0,hits=0;
   for(let n=0;n<fixture.frames;n++){
    const x=j.getLightBinding(n,'ray'),mid=x.from.map((c,i)=>Math.round((c+x.to[i])/2));
    max=Math.max(max,Math.hypot(x.from[0]-x.origin[0],x.from[1]-x.origin[1]),Math.hypot(x.to[0]-x.tip[0],x.to[1]-x.tip[1]));
    j.renderFrame(n);if(a.getContext('2d').getImageData(...mid,1,1).data[0]===255)hits++;
   }
   return {motion,repeat,lightsSwitchable:off,distinctSolo:solo.linlan!==solo.zhouheng&&solo.linlan!==first&&solo.zhouheng!==first,pixelAnchorChecks:hits,anchorError:max};
  });
  assert.deepEqual(errors,[]);assert.ok(proof.motion&&proof.repeat&&proof.lightsSwitchable&&proof.distinctSolo&&proof.pixelAnchorChecks===10&&proof.anchorError<.001,JSON.stringify(proof));
  await p.goto(new URL('./index.html',import.meta.url).href);
  await p.locator('#cast').selectOption('zhouheng');await p.locator('#next').click();
  assert.equal(await p.locator('#seek').inputValue(),'1');
  await p.locator('#cast').selectOption('dialogue');
  assert.equal(await p.locator('#seek').getAttribute('max'),'449');
  assert.equal(await p.locator('#audioTools').isVisible(),true);
  const check=await p.evaluate(()=>{
   const s=HardlightPerformance.dialogue(),p=HardlightPerformance;
   const opacity=who=>p.find(s.layers,who+'-speech-open').tracks.opacity;
   return ['a','b'].every(who=>{
    const other=who==='a'?'b':'a', end=who==='a'?9.5:12.9;
    return opacity(who).some(([t,v])=>v>.5)&&opacity(who).every(([t,v])=>v===0||(t<end&&!opacity(other).some(([x,y])=>x===t&&y>0)));
   });
  });
  assert.ok(check);assert.deepEqual(errors,[]);
  await p.locator('#reset').click();
  assert.equal(await p.locator('#seek').getAttribute('max'),'239');
  assert.equal(await p.locator('#audioTools').isVisible(),false);
  console.log(JSON.stringify({version:'0.4.0',...meta,...proof,dialogueFrames:450,alternatingSpeech:check}));
 } else {
 const codec=foreground?['-c:v','qtrle','-pix_fmt','argb']:['-c:v','libx264','-crf','17','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart'];
 const ff=spawn('ffmpeg',['-v','error','-n','-f','image2pipe','-framerate',String(meta.fps),'-c:v',foreground?'png':'mjpeg','-i','-','-an',...codec,target],{stdio:['pipe','inherit','inherit']});
 const code=once(ff,'exit');let failed;
 ff.stdin.on('error',e=>{failed=e;});
 try{
  for(let start=0;start<meta.frames;start+=10){
   const chunks=await p.evaluate(({start,n,fg})=>Array.from({length:n},(_,i)=>(fg?hardlightForeground.renderFrame(start+i).toDataURL('image/png'):hardlightPreview.renderFrame(start+i).toDataURL('image/jpeg',.96)).split(',')[1]),{start,fg:foreground,n:Math.min(10,meta.frames-start)});
   for(const data of chunks){
    if(failed)throw failed;
    if(!ff.stdin.write(Buffer.from(data,'base64')))await Promise.race([once(ff.stdin,'drain'),code.then(()=>{throw Error('FFmpeg interrupted export');})]);
   }
  }
  ff.stdin.end();assert.equal((await code)[0],0);assert.deepEqual(errors,[]);
 }catch(e){ff.kill();throw e;}
 console.log(JSON.stringify({output:target,...meta}));
 }
}finally{await b.close();}
