import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
const req=createRequire(import.meta.url);
const {chromium}=req(process.env.PLAYWRIGHT_PACKAGE?resolve(process.env.PLAYWRIGHT_PACKAGE):'playwright');
const b=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_PATH||undefined});
try{
 const p=await b.newPage({viewport:{width:412,height:880}}),errors=[];
 p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(new URL('./index.html',import.meta.url).href);
 const fixtures=await p.evaluate(()=>{
  const a=document.createElement('canvas');a.width=840;a.height=840;const c=a.getContext('2d');
  const g=c.createLinearGradient(0,0,840,840);
  g.addColorStop(0,'#99d5e8');g.addColorStop(.48,'#d38b58');g.addColorStop(1,'#33586a');
  c.fillStyle=g;c.fillRect(0,0,840,840);
  c.fillStyle='#e8b887';c.beginPath();c.moveTo(0,630);c.lineTo(360,370);c.lineTo(840,680);c.lineTo(840,840);c.lineTo(0,840);c.closePath();c.fill();
  const opaque=a.toDataURL();c.clearRect(0,0,840,840);return {opaque,transparent:a.toDataURL()};
 });
 const spec={schema:'hardlight-photo/1',photo:fixtures.opaque,host:'linlan',focus:[.52,.48],
  headline:'镜头里的地貌',caption:'一张照片铺满画面。主播和标题直接在照片上。',credit:'合成图 · 测试用'};
 await p.locator('#photoTools summary').click();
 await p.locator('#photoFile').setInputFiles({name:'backdrop.png',mimeType:'image/png',buffer:Buffer.from(spec.photo.split(',')[1],'base64')});
 for(const [id,key] of [['photoHeadline','headline'],['photoCaption','caption'],['photoCredit','credit']])await p.locator('#'+id).fill(spec[key]);
 await p.locator('#photoApply').click();await p.waitForFunction(()=>hardlightPreview.metadata().cleanCoverage>=.40);
 const proof=await p.evaluate(async spec=>{
  const p=hardlightPreview;
  await p.setScene(spec);
  const meta=p.metadata(), w=meta.width,h=meta.height;
  const src=new Image();src.src=spec.photo;await src.decode();
  const base=document.createElement('canvas');base.width=w;base.height=h;
  const ctx=base.getContext('2d');ctx.drawImage(src,...HardlightPhoto.cover(src.width,src.height,w,h,spec.focus),0,0,w,h);
  // A continuous, full-width region, matching the same backing photo exactly in all exported frames.
  const start=322,height=518;
  const expected=new Uint32Array(ctx.getImageData(0,start,w,height).data.buffer);
  let matches=0;
  for(let n=0;n<meta.frames;n++){
   const c=p.renderFrame(n).getContext('2d');
   const frame=new Uint32Array(c.getImageData(0,start,w,height).data.buffer);
   if(frame.every((x,i)=>x===expected[i]))matches++;
  }
  const a=p.renderFrame(31).toDataURL(), b=p.renderFrame(142).toDataURL();
  await p.setScene({...spec,host:'zhouheng'});
  const differentHost=p.renderFrame(31).toDataURL()!==a;
  await p.setScene(spec);
  let rejectedPlate=false;
  try{await p.setScene({...spec,plate:{x:0,y:100,width:w}});}catch{rejectedPlate=true;}
  return {matches,safeBand:height/h,coverage:meta.cleanCoverage,differentHost,motion:a!==b,rejectedPlate};
 },spec);
 assert.equal(proof.matches,240);
 assert.ok(proof.safeBand>=.40&&proof.coverage>=.40&&proof.rejectedPlate&&proof.differentHost&&proof.motion);
 await assert.rejects(p.evaluate(async spec=>hardlightPreview.setScene(spec),{...spec,photo:fixtures.transparent}),/透明像素/);
 assert.equal(await p.evaluate(()=>hardlightPreview.metadata().height),1280);
 const imported={name:'photo-scene.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(spec))};
 await p.locator('#reset').click();assert.equal(await p.evaluate(()=>hardlightPreview.metadata().height),540);
 await p.locator('#open').setInputFiles(imported);
 await p.waitForFunction(()=>hardlightPreview.metadata().height===1280);
 assert.equal(await p.locator('#photoHeadline').inputValue(),spec.headline);
 const output=process.argv[2];if(output){
  const png=await p.evaluate(()=>hardlightPreview.renderFrame(31).toDataURL('image/png'));
  writeFileSync(output,Buffer.from(png.split(',')[1],'base64'),{flag:'wx'});
 }
 if(process.argv[3])writeFileSync(process.argv[3],JSON.stringify(spec),{flag:'wx'});
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify(proof));
}finally{await b.close();}
