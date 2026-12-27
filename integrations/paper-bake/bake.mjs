// The recovered printFx source is the actual historical algorithm; this
// adapter only supplies the missing environment and deterministic helpers.
// No full-screen texture or runtime art re-baking is used.
import { chromium } from "playwright";
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
import {createHash} from "node:crypto";
const here=dirname(fileURLToPath(import.meta.url)),out=resolve(process.argv[2]??"work/paper-bake-cards");
const sha=b=>createHash("sha256").update(b).digest("hex");
await mkdir(out,{recursive:true});
const legacy=await readFile(join(here,"legacy/print-fx.js"),"utf8");
const defaults=JSON.parse(await readFile(join(here,"legacy/print-fx-default.json"),"utf8")).printFxDefault;
const specs=[{id:"bookmark",width:210,height:420,feetY:null,anchors:{grip:[106,72],bottom:[106,350],top:[105,70]}},
{id:"return-tag",width:340,height:180,feetY:null,anchors:{base:[170,164],center:[170,90]}},
{id:"stand-card",width:320,height:350,feetY:318,anchors:{feet:[160,318],center:[160,175]}}];
const browser=await chromium.launch({executablePath:process.env.DIRECTOR_DEBUG_BROWSER,headless:true,args:["--no-sandbox"]});
const page=await browser.newPage();
try{
 await page.setContent("<html><body></body></html>");
 // Original clamp and fbm helpers were not included in the historical
 // excerpt. This compatible seeded 2-octave noise is independently made;
 // do not claim bitwise identity to the missing full v1.4 package.
 await page.addScriptTag({content:`
 function clamp(v,a,b){return Math.max(a,Math.min(b,v))}
 function hash2(x,y,s){let h=Math.imul(x|0,374761393)^Math.imul(y|0,668265263)^Math.imul(s|0,1442695041);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967295;}
 function noise(x,y,s){const i=Math.floor(x),j=Math.floor(y),u=x-i,v=y-j,a=u*u*(3-2*u),b=v*v*(3-2*v);return (1-b)*((1-a)*hash2(i,j,s)+a*hash2(i+1,j,s))+b*((1-a)*hash2(i,j+1,s)+a*hash2(i+1,j+1,s));}
 function fbm(x,y,seed,n=2){let z=0,w=.5,total=0;for(let k=0;k<n;k++){z+=noise(x,y,seed+k*17)*w;total+=w;x*=2;y*=2;w*=.5}return z/total}
 `});
 await page.addScriptTag({content:legacy});
 const runtimeDefaults=await page.evaluate(()=>PRINT_FX_DEFAULT);
 if(JSON.stringify(runtimeDefaults.rim)!==JSON.stringify(Object.fromEntries(Object.keys(runtimeDefaults.rim).map(k=>[k,defaults.rim[k]])))||JSON.stringify(runtimeDefaults.contactBand)!==JSON.stringify(Object.fromEntries(Object.keys(runtimeDefaults.contactBand).map(k=>[k,defaults.contactBand[k]]))))throw Error("historical default drift");
 const evidence=[],cacheHits=[];
 const previous=await readFile(join(out,"manifest.json"),"utf8").then(JSON.parse).catch(()=>null);
 const oldCards=new Map((previous?.cards??[]).map(c=>[c.id,c]));
 for(const spec of specs){
  const svg=await readFile(join(here,"cards",spec.id+".svg"),"utf8");
  const cacheKey=sha(JSON.stringify({spec,svg:sha(svg),legacyPrintFx:sha(legacy),defaults,adapter:"forma-paper-bake/1.0",lightDir:[-.51,.13],seed:673,basePigment:6}));
  const old=oldCards.get(spec.id);
  if(old?.cacheKey===cacheKey&&old.alreadyBaked){
   const valid=await Promise.all([readFile(join(out,spec.id+"-base.png")).then(b=>sha(b)===old.baseSha256).catch(()=>false),readFile(join(out,spec.id+".png")).then(b=>sha(b)===old.bakedSha256).catch(()=>false)]);
   if(valid.every(Boolean)){evidence.push(old);cacheHits.push(spec.id);continue;}
  }
  const r=await page.evaluate(async({svg,spec})=>{
   await document.fonts.ready;
   const img=new Image(),u=URL.createObjectURL(new Blob([svg],{type:"image/svg+xml"}));img.src=u;await img.decode();
   const canvas=()=>{const c=document.createElement("canvas");c.width=spec.width;c.height=spec.height;return c;};
   const raw=canvas(),context=raw.getContext("2d",{willReadFrequently:true});context.drawImage(img,0,0);URL.revokeObjectURL(u);
   // Very restrained base pigment, applied once in card-local coordinates.
   const im=context.getImageData(0,0,raw.width,raw.height),d=im.data;
   for(let y=0;y<raw.height;y++)for(let x=0;x<raw.width;x++){
    const i=(y*raw.width+x)*4;if(!d[i+3])continue;
    const delta=(fbm(x*.08,y*.08,1299,2)-.5)*6;
    for(let j=0;j<3;j++)d[i+j]=clamp(d[i+j]+delta,0,255);
   }
   context.putImageData(im,0,0);
   const data=c=>c.getContext("2d").getImageData(0,0,c.width,c.height).data;
   const clone=c=>{const q=canvas();q.getContext("2d").putImageData(c.getContext("2d").getImageData(0,0,c.width,c.height),0,0);return q};
   const bake=(config)=>{const c=clone(raw),fx=resolveFx(config,{dx:-.51,dy:.13},spec.feetY);if(fx)printFx(c,fx,673);return c;};
   const off=bake({printFx:false}),strong=bake({}),repeat=bake({}),rimOnly=bake({contactBand:false}),contactOnly=bake({rim:false});
   const a=data(raw),b=data(strong),c=data(off),rr=data(repeat),ro=data(rimOnly),co=data(contactOnly);
   let alphaChanges=0,offChanges=0,repeatChanges=0,changedRgb=0,rgbOutside=0,bandChanges=0,rimChanges=0;
   for(let i=0;i<a.length;i+=4){
    if(a[i+3]!==b[i+3])alphaChanges++;
    if(a.slice(i,i+4).some((v,j)=>v!==c[i+j]))offChanges++;
    if(b.slice(i,i+4).some((v,j)=>v!==rr[i+j]))repeatChanges++;
    if(a.slice(i,i+3).some((v,j)=>v!==b[i+j])){changedRgb++;if(a[i+3]===0)rgbOutside++;}
    if(a.slice(i,i+3).some((v,j)=>v!==co[i+j]))bandChanges++;
    if(a.slice(i,i+3).some((v,j)=>v!==ro[i+j]))rimChanges++;
   }
   return {base:raw.toDataURL("image/png"),baked:strong.toDataURL("image/png"),alphaChanges,offChanges,repeatChanges,changedRgb,rgbOutside,bandChanges,rimChanges,footBandEnabled:resolveFx({}, {dx:-.51,dy:.13},spec.feetY).contactBand!==null};
  },{svg,spec});
  if(r.alphaChanges||r.offChanges||r.repeatChanges||r.rgbOutside||!r.changedRgb||!r.rimChanges||((spec.feetY!==null)!==r.footBandEnabled)||((spec.feetY!==null)!==(r.bandChanges>0)))throw Error(spec.id+" bake audit failed "+JSON.stringify({...r,base:null,baked:null}));
  const {base,baked,...metrics}=r;
  const baseBytes=Buffer.from(base.split(",")[1],"base64"),bakedBytes=Buffer.from(baked.split(",")[1],"base64");
  await writeFile(join(out,spec.id+"-base.png"),baseBytes);await writeFile(join(out,spec.id+".png"),bakedBytes);
  evidence.push({...spec,...metrics,cacheKey,baseSha256:sha(baseBytes),bakedSha256:sha(bakedBytes),alreadyBaked:true,originalSvgSha256:sha(svg)});
 }
 await writeFile(join(out,"manifest.json"),JSON.stringify({schema:"forma-paper-bake/v1",legacyPrintFxSha256:sha(legacy),defaultPreset:"paper-stage-pack 1.4 historical strong",noiseHelper:"compatible deterministic shim; full original helper not yet recovered",cards:evidence},null,2)+"\n");
 console.log("CACHE HITS",cacheHits);
 console.log("BAKE PASS",evidence.map(x=>({id:x.id,changedRgb:x.changedRgb,alphaChanges:x.alphaChanges,offChanges:x.offChanges,repeatChanges:x.repeatChanges,rimChanges:x.rimChanges,bandChanges:x.bandChanges})));
}finally{await browser.close()}
