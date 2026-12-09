// Optional real-browser check: CHROMIUM_PATH can point to an existing Chromium.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const source=new URL('../library/guides/design-assets/public-sign-figure/motion/',import.meta.url);
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true});
try{
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 for(const name of ['dialogue-preview.html','running-preview.html']){
  await page.goto(new URL(name+'?capture=1',source).href);
  await page.waitForFunction(()=>document.querySelector('canvas')?.getContext('2d')?.getImageData(120,470,1,1).data.some((value,index)=>index<3&&value>12));
 }
 const gait=await page.evaluate(()=>window.runVerification());
 assert.ok(gait.checkedKneeContours>0 && gait.holes===0,JSON.stringify(gait));

 await page.goto('about:blank');
 await page.setContent('<canvas width="960" height="540"></canvas>');
 const js=readFileSync(new URL('joints.mjs',source),'utf8').replace(/^export /gm,'');
 await page.addScriptTag({content:js});
 const fixture=JSON.parse(readFileSync(new URL('./fixtures/public-sign-aftershock.json',import.meta.url),'utf8'));
 const out=await page.evaluate(f=>{
  const c=document.querySelector('canvas').getContext('2d');
  const nonempty=([x,y])=>c.getImageData(Math.round(x),Math.round(y),1,1).data[3]>230;
  const report={checked:0,holes:0};
  const cases=[f.guard,...f.turn.frames];
  for(const frame of cases) for(const [i,arm] of frame.arms.entries()){
   const fac=i?-1:1;
   const bend=frame.contact?fac:armBendDuringTurn((frame.t-f.turn.start)/(f.turn.end-f.turn.start),fac);
   const p=solveProjectedArm(arm.shoulder,arm.target,f.length,bend);
   c.clearRect(0,0,960,540);
   drawJointChain(c,p,{stroke:'#50e3b3',width:14.7*f.scale,rounding:2.25*f.scale});
   for(const [x,y] of [p.shoulder,p.elbow,p.wrist])for(const [dx,dy] of [[0,0],[4,0],[-4,0],[0,4],[0,-4]]){
    report.checked++;if(!nonempty([x+dx,y+dy]))report.holes++;
   }
  }
  return report;
 },fixture);
 assert.deepEqual(errors,[]);
 assert.deepEqual(out,{checked:360,holes:0});
 console.log(JSON.stringify({gait,aftershock:out,offlinePreviews:2}));
}finally{await browser.close();}
