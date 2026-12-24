// Real Chromium rasterization of the same SketchPicture used by canvas,
// frame-preview and Remotion. Can run with bun and a locally installed browser.
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {join,resolve} from "node:path";
import {chromium} from "playwright";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {SketchPicture} from "../client/src/SketchPicture.tsx";
import {layoutSketchText} from "../shared/sketch-typography.ts";
const output=process.argv[2]?resolve(process.argv[2]):undefined;
const browser=await chromium.launch({
 executablePath:process.env.DIRECTOR_TEST_BROWSER??process.env.DIRECTOR_DEBUG_BROWSER??undefined,
 headless:true,args:["--no-sandbox","--disable-dev-shm-usage"],
});
try{
 const canvas=await browser.newPage({viewport:{width:1000,height:563}});
 const letters=layoutSketchText({text:"FORMA",region:{x:12,y:8,w:76,h:24},aspect:"wide",idPrefix:"heading",mode:"glyphs",
   align:"center",font:"sans-serif",fontSize:62,letterSpacing:18,fill:"#82b8ea",shadow:true}).shapes;
 const box={id:"box",name:"旋转图形",kind:"rect",x:27,y:48,w:18,h:26,rotation:32,fill:"#e6bc93",stroke:"#000000",
   border:false,shadow:true,opacity:100,text:"",note:"",locks:{position:false,color:false,order:false}};
 const frame={id:"frame-0",frame:0,background:"#20354b",lockBackground:false,note:"",shapes:[...letters,box,{...box,id:"other",x:60,rotation:-26,cast:{strength:.55}}]};
 const generate=light=>renderToStaticMarkup(React.createElement(SketchPicture,{frame,aspect:"wide",light,style:{display:"block",width:1000,height:562.5}}));
 const light={dx:35,dy:24,blur:4,opacity:.7,color:"#000000"};
 async function display(source){
  await canvas.setContent('<!doctype html><html><body style="margin:0">'+source+'</body></html>');
  await canvas.evaluate(()=>document.fonts.ready);
  return canvas.locator("svg").screenshot();
 }
 const first=await display(generate(light));
 const evidence=await canvas.locator('[data-shape^="heading-"] text').evaluateAll(elements=>elements.map(node=>{
   const bbox=node.getBBox(),s=getComputedStyle(node);return {font:s.fontFamily,size:s.fontSize,spacing:s.letterSpacing,width:bbox.width,height:bbox.height};
 }));
 assert.equal(evidence.length,5);
 assert.ok(evidence.every(e=>e.font.includes("sans-serif")&&e.size==="62px"&&["0px","normal"].includes(e.spacing)&&e.width>0&&e.height>0));
 const shadows=await canvas.locator('[data-shape="box"] feDropShadow, [data-shape="other"] feDropShadow').evaluateAll(elements=>elements.map(node=>{
   const rotation=node.closest("[data-shape]").querySelector("g").getAttribute("transform");
   const angle=Number(rotation.match(/rotate\(([^ ]+)/)[1])*Math.PI/180,dx=Number(node.getAttribute("dx")),dy=Number(node.getAttribute("dy"));
   return {worldX:dx*Math.cos(angle)-dy*Math.sin(angle),worldY:dx*Math.sin(angle)+dy*Math.cos(angle)};
 }));
 assert.equal(shadows.length,2);
 for(const cast of shadows){assert.ok(Math.abs(cast.worldX-35)<1e-7);assert.ok(Math.abs(cast.worldY-24)<1e-7);}
 const second=await display(generate({...light,dx:-35}));
 assert.notDeepEqual(first,second);
 if(output){await mkdir(output,{recursive:true});await writeFile(join(output,"light-right.png"),first);await writeFile(join(output,"light-left.png"),second);}
 console.log(JSON.stringify({glyphs:evidence,globalCast:shadows,changedPixels:true}));
}finally{await browser.close();}
