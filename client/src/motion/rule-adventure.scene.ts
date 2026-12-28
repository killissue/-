// Original illustration and authored pose curves. Forma film() and the shared
// story event compiler are the actual time/render paths.
import {film} from "./render";
import {compileStoryEventTrack} from "../../../shared/story-event-track";
import track from "./rule-adventure-event-track.json";
import {LEVER,weightDistance,torqueDifference,beamAngle,tip,gateBottom} from "./rule-adventure-mechanism";
const compiled=compileStoryEventTrack(track);
type C=CanvasRenderingContext2D;
const W=1280,H=720,PI=Math.PI,T=2*PI;
const navy='#142b36',steel='#587a80',gold='#f3bf65',orange='#c98548',dark='#101e28';
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
const cl=(v:number)=>Math.max(0,Math.min(1,v));
const smooth=(x:number)=>{x=cl(x);return x*x*(3-2*x)};
const ease=(v:number,a:number,b:number)=>smooth((v-a)/(b-a));
function rect(c:C,x:number,y:number,w:number,h:number,r:number,col:string,stroke?:string,sw=2){c.beginPath();c.roundRect(x,y,w,h,Math.max(0,r));c.fillStyle=col;c.fill();if(stroke){c.lineWidth=sw;c.strokeStyle=stroke;c.stroke()}}
function ellipse(c:C,x:number,y:number,rx:number,ry:number,col:string,stroke?:string,sw=2){c.beginPath();c.ellipse(x,y,rx,ry,0,0,T);c.fillStyle=col;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=sw;c.stroke()}}
function path(c:C,pts:[number,number][],col:string,w=2,dash:number[]=[]){c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=col;c.lineJoin='round';c.lineCap='round';c.lineWidth=w;c.setLineDash(dash);c.stroke();c.setLineDash([])}
function poly(c:C,pts:[number,number][],col:string,stroke?:string,sw=2){c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fillStyle=col;c.fill();if(stroke){c.strokeStyle=stroke;c.lineWidth=sw;c.stroke()}}
function glow(c:C,x:number,y:number,rad:number,alpha:number,col='255,216,128'){c.save();const g=c.createRadialGradient(x,y,1,x,y,rad);g.addColorStop(0,`rgba(${col},${alpha})`);g.addColorStop(1,`rgba(${col},0)`);c.fillStyle=g;c.fillRect(x-rad,y-rad,2*rad,2*rad);c.restore()}
function bolt(c:C,x:number,y:number,r=4){ellipse(c,x,y,r,r,'#b3c0b4',navy,1.4);path(c,[[x-r*.5,y],[x+r*.5,y]],steel,1)}
function arc(c:C,x:number,y:number,r:number,a:number,b:number,col:string,w:number){c.beginPath();c.arc(x,y,r,a,b);c.strokeStyle=col;c.lineWidth=w;c.lineCap='round';c.stroke()}
function backdrop(c:C,light:number){
 const g=c.createLinearGradient(0,0,0,H);g.addColorStop(0,'#102a3a');g.addColorStop(.57,'#3d6264');g.addColorStop(1,'#536d62');c.fillStyle=g;c.fillRect(0,0,W,H);
 // Layered greenhouse window panes and shadowed hills.
 ellipse(c,1030,108,49,49,'#b6c9b9');ellipse(c,1047,96,46,46,'#335363');
 for(let i=0;i<28;i++){const x=(127+i*137)%W,y=22+((i*73)%185);ellipse(c,x,y,1.1+(i%3)*.35,1.1+(i%3)*.35,'#9fbabb')}
 c.beginPath();c.moveTo(0,420);c.bezierCurveTo(150,224,277,381,430,305);c.bezierCurveTo(581,218,771,388,921,286);c.bezierCurveTo(1070,234,1180,288,1280,245);c.lineTo(1280,565);c.lineTo(0,565);c.closePath();c.fillStyle='#3a5e60';c.fill();
 c.beginPath();c.moveTo(0,473);c.bezierCurveTo(230,390,350,465,550,398);c.bezierCurveTo(720,337,950,475,1280,364);c.lineTo(1280,570);c.lineTo(0,570);c.closePath();c.fillStyle='#496b64';c.fill();
 // Architectural bays; darkened peripheral equipment, restrained material strokes.
 for(const x of [33,240,446,654,862,1068,1269]){
  rect(c,x-8,135,16,442,4,'#29474f');rect(c,x-4,135,4,432,1,'#537476');
  path(c,[[x,143],[x+90,22]],'#29474f',11);
 }
 path(c,[[0,140],[1280,140]],'#29474f',13);path(c,[[0,146],[1280,146]],'#72908a',2);
 path(c,[[0,350],[1280,350]],'#304f55',8);path(c,[[0,355],[1280,355]],'#68827b',2);
 for(const x of [85,180,345,480,675,775,980,1190]){const y=545;path(c,[[x,y],[x-11,y-25],[x-17,y-41]],'#34584f',4);path(c,[[x,y],[x+9,y-34]],'#34584f',4)}
 // Foreground platform, perspective floor seams.
 rect(c,0,570,1280,150,0,'#253f46');rect(c,0,570,1280,13,0,'#8b9b84');rect(c,0,583,1280,4,0,'#1b343e');
 for(let x=-100;x<1500;x+=155)path(c,[[x,588],[640+(x-640)*1.38,720]],'#38575a',2);
 for(const y of [620,670])path(c,[[0,y],[1280,y]],'#38575a',2);
 rect(c,0,693,W,27,0,'#1b333c');
 // The scene remains legible; warm reward light is local to plant.
 if(light>0){glow(c,1115,392,220,.28*light);ellipse(c,1115,572,100,13,`rgba(248,210,124,${.13*light})`)}
}
function machinery(c:C,open:number,weight:number,locked:boolean){
 const px=LEVER.pivotX,py=LEVER.pivotY,a=beamAngle(open),r=tip(open),b=gateBottom(open);
 // fixed pedestal below hub (behind moving beam)
 poly(c,[[px-57,570],[px-26,py+20],[px+26,py+20],[px+57,570]],'#34555c',navy,3);
 rect(c,px-65,554,130,16,3,'#557a79',navy,2);path(c,[[px-25,544],[px-8,py+42]],'#6b8a85',3);
 // Gate guide rails and portal top, suspended gate follows actual beam tip.
 for(const x of [812,910]){rect(c,x,214,13,356,3,'#385961',navy,2);path(c,[[x+4,224],[x+4,565]],'#83a19a',2)}
 rect(c,805,208,125,16,3,'#638281',navy,2);
 const gateTop=b-156,gateX=842;
 path(c,[[r.x,r.y],[gateX,gateTop]],'#172b32',9);path(c,[[r.x,r.y],[gateX,gateTop]],'#b7c2a9',3,[5,6]);
 rect(c,818,gateTop,93,156,8,'#405d62',navy,4);
 rect(c,826,gateTop+9,77,136,5,'#6c8983','#314e53',2);
 for(let i=0;i<5;i++)rect(c,834,gateTop+19+i*25,61,13,3,i%2?'#91a293':'#5c7e7b');
 rect(c,820,b-18,90,17,3,'#c49557',navy,2);
 for(const x of [831,898]){bolt(c,x,gateTop+11);bolt(c,x,b-9)}
 // Lever in its actual local coordinates; the same weight slides along marked rail.
 c.save();c.translate(px,py);c.rotate(a);
 rect(c,-365,-13,570,27,10,'#496f75',navy,4);rect(c,-353,-9,553,6,2,'#9bb2a5');
 rect(c,-352,7,345,5,1,'#203c44');
 for(let d=44;d<=344;d+=25){const major=d%50===44;path(c,[[-d,-6],[-d,major?10:3]],major?'#d8caa2':'#7f9890',major?2.2:1.5)}
 const w=weightDistance(weight);rect(c,-w-36,-56,72,43,8,'#ab774a',navy,3);
 rect(c,-w-29,-49,58,31,6,'#d9a461','#855d41',2);
 rect(c,-w-18,-43,36,13,3,'#efca85');ellipse(c,-w-22,-10,7,7,navy,steel);ellipse(c,-w+22,-10,7,7,navy,steel);bolt(c,-w,-27,5);
 // gold endpoint pin
 ellipse(c,205,0,10,10,gold,navy,3);
 c.restore();
 ellipse(c,px,py,31,31,'#b79563',navy,4);ellipse(c,px,py,20,20,'#d5b67b',navy,2.5);ellipse(c,px,py,8,8,navy);bolt(c,px,py,5);
 // visible mechanical latch at full rise, no hidden new ability.
 if(locked){poly(c,[[px+17,py-43],[px+43,py-43],[px+43,py-17],[px+28,py-17],[px+28,py-31],[px+17,py-31]],gold,navy,2);glow(c,px+43,py-32,22,.2)}
 // Ground crank fixture with drive shaft behind, cosmetic linkage; it moves the sliding weight.
 path(c,[[458,490],[458,383],[px-9,265]],'#304d57',16);path(c,[[458,490],[458,383],[px-9,265]],'#779089',4);
 rect(c,439,470,39,99,8,'#4a7274',navy,3);rect(c,421,557,75,13,4,'#73918a',navy,2);
 ellipse(c,458,481,30,30,'#2b4850',navy,3);ellipse(c,458,481,24,24,'#c2a36b',navy,2);
 const u=(weight-100/330)*13;
 for(let i=0;i<4;i++){const k=u+i*PI/2;path(c,[[458,481],[458+22*Math.cos(k),481+22*Math.sin(k)]],navy,3)}
 const hx=458+23*Math.cos(u),hy=481+23*Math.sin(u);ellipse(c,hx,hy,6,6,gold,navy,2);
 return {hx,hy,b,torque:torqueDifference(weight)};
}
function battery(c:C,x:number,y:number,s=1,lit=1){
 c.save();c.translate(x,y);c.scale(s,s);
 glow(c,0,0,34,.27*lit);
 rect(c,-15,-22,30,44,6,'#263e44',navy,2);rect(c,-8,-28,16,7,2,'#b8bca3',navy,1.6);
 rect(c,-10,-16,20,32,4,'#ceb078');rect(c,-7,-13,14,26,2,lit>0?'#fae0a0':'#a2a287');
 for(const y of [-8,0,8])path(c,[[-5,y],[5,y]],'#c58c48',1.5);
 c.restore();
}
function foliage(c:C,x:number,y:number,theta:number,len:number,w:number,col:string){
 c.save();c.translate(x,y);c.rotate(theta);
 c.beginPath();c.moveTo(0,0);c.bezierCurveTo(-w*.95,-len*.3,-w*.75,-len*.8,0,-len);c.bezierCurveTo(w*.75,-len*.8,w*.95,-len*.3,0,0);c.fillStyle=col;c.fill();c.strokeStyle='#356657';c.lineWidth=2;c.stroke();path(c,[[0,-4],[0,-len*.85]],'#a1c49b',1.5);c.restore();
}
function plant(c:C,t:number,light:number,growth:number,inserted:boolean){
 const x=1133;
 // Bench and hanging lantern (off until actual battery insertion).
 path(c,[[x,154],[x,318]],'#263f46',5);
 poly(c,[[x-33,318],[x+33,318],[x+55,350],[x-55,350]],'#41636a',navy,3);
 rect(c,x-51,346,102,11,4,light?'#f4d89a':'#819990',navy,2);
 if(light){const g=c.createLinearGradient(0,350,0,560);g.addColorStop(0,`rgba(255,218,135,${.27*light})`);g.addColorStop(1,'rgba(255,218,135,0)');poly(c,[[x-45,357],[x+45,357],[x+114,567],[x-114,567]],'rgba(0,0,0,0)');c.fillStyle=g;c.fill();glow(c,x,355,75,.37*light)}
 rect(c,x-66,550,132,20,6,'#42636a',navy,3);rect(c,x-56,539,112,13,4,'#a8b29a',navy,2);
 poly(c,[[x-37,494],[x+37,494],[x+26,539],[x-26,539]],'#c29870',navy,2.8);ellipse(c,x,494,39,10,'#815f4b',navy,2);
 const h=lerp(32,80,growth);
 path(c,[[x,494],[x-4,494-h*.48],[x+2,494-h]],'#668f70',5);
 foliage(c,x-2,486-h*.45,lerp(-1.95,-.84,growth),lerp(36,57,growth),13,'#6a9e75');
 foliage(c,x,484-h*.62,lerp(1.93,.76,growth),lerp(30,61,growth),14,'#78ad7d');
 foliage(c,x+2,494-h,lerp(.95,.15,growth),lerp(24,43,growth),10,'#a5c58b');
 // visible electrical socket and cable up to lamp.
 rect(c,1042,532,43,37,5,'#385a62',navy,2);rect(c,1050,536,27,10,3,inserted?gold:'#233d45');
 if(inserted)battery(c,1063,533,.67,1);
 path(c,[[1085,551],[1100,551],[1187,550],[1187,360],[x+55,360]],inserted?'#eac17d':'#47666a',3);
 if(growth>.5){for(let i=0;i<9;i++){const q=((t*.4+i*.19)%1);const px=x+Math.sin(i*7+t)*45*q,py=448-49*q;ellipse(c,px,py,1.5,1.5,`rgba(255,224,139,${.55*growth*(1-q)})`)}}
}
function robot(c:C,x:number,t:number,action:string,carried:boolean,hx:number,hy:number,frame:number){
 const walking=action==='walk',step=walking?Math.sin(t*11):0,sit=action==='sit',push=action==='push',crank=action==='crank',insert=action==='insert';
 const ground=570,bodyX=x,bodyY=ground-(sit?48:78)-Math.abs(step)*3;
 const left=action==='walk'&&frame>180&&frame<220?-1:1;
 ellipse(c,x,573,37,7,'rgba(11,25,32,.30)');
 // Compact articulated feet, stable root and readable stride.
 for(const side of [-1,1]){const fx=x+side*17+step*side*13,fy=ground-Math.max(0,step*side)*9-(sit?1:0);path(c,[[x+side*14,bodyY+18],[x+side*19,fy-17],[fx,fy-8]],'#27434a',13);rect(c,fx-12,fy-9,27,12,5,'#a8c1b6',navy,2)}
 if(carried&&!insert)battery(c,bodyX-left*32,bodyY+4,.78,.9);
 // metal body shading and front plate
 rect(c,bodyX-27,bodyY-16,54,43,12,'#7ca99f',navy,3);
 rect(c,bodyX-19,bodyY-10,38,30,8,'#bed1ba',steel,1.8);
 ellipse(c,bodyX+7*left,bodyY+8,6,6,gold,navy,1.5);
 path(c,[[bodyX,bodyY-15],[bodyX,bodyY-27]],'#29484f',9);
 const headY=bodyY-46+(push?5:0);
 // antenna and head, bespoke non-stick figure.
 path(c,[[bodyX-18,headY-16],[bodyX-23,headY-31]],steel,3);ellipse(c,bodyX-23,headY-32,4,4,orange,navy,1);
 rect(c,bodyX-34,headY-22,68,42,16,'#d5dec7',navy,3);
 rect(c,bodyX-27,headY-16,54,27,11,'#2b4850',navy,1.6);
 const blink=Math.pow(Math.max(0,Math.cos(t*2)),50),eyeX=bodyX+left*7;
 if(sit){arc(c,eyeX-10,headY-1,5,PI,2*PI,gold,3);arc(c,eyeX+9,headY-1,5,PI,2*PI,gold,3)}
 else {ellipse(c,eyeX-9,headY-2,3.3,lerp(5,1,blink),'#f7d589');ellipse(c,eyeX+9,headY-2,3.3,lerp(5,1,blink),'#f7d589');}
 // shoulder arm endpoints visibly touch crank or gate during actions.
 const shoulderX=bodyX+20*left,shoulderY=bodyY-7;
 let handX=bodyX+left*(30+step*6),handY=bodyY+18;
 if(push){handX=818;handY=bodyY-3}
 if(crank){handX=hx;handY=hy}
 if(insert){const q=ease(frame,515,543);handX=lerp(bodyX+26,1063,q);handY=lerp(bodyY-9,533,q)}
 path(c,[[bodyX-left*20,bodyY-2],[bodyX-left*30,bodyY+10],[bodyX-left*25,bodyY+24]],navy,12);ellipse(c,bodyX-left*25,bodyY+24,7,7,'#a8c6b4',navy,2);
 path(c,[[shoulderX,shoulderY],[lerp(shoulderX,handX,.48)+left*8,lerp(shoulderY,handY,.48)-7],[handX,handY]],navy,13);
 path(c,[[shoulderX,shoulderY],[lerp(shoulderX,handX,.48)+left*8,lerp(shoulderY,handY,.48)-7],[handX,handY]],'#79a59e',8);
 ellipse(c,handX,handY,7,7,'#c7d4ba',navy,2);
 if(insert&&carried){const q=ease(frame,515,525);battery(c,lerp(bodyX-left*32,handX,q),lerp(bodyY+4,handY-10,q),.67,1);}
}
function draw(c:C,frame:number){
 const sample=compiled.at(frame),s=sample.state,t=frame/24;
 const x=Number(s['robot-x'])*W,open=Number(s['gate-open']),weight=Number(s['weight-pos']),light=Number(s['plant-light']),growth=Number(s['plant-growth']),locked=s.latched==='yes',inserted=s['battery-state']==='inserted';
 c.fillStyle=dark;c.fillRect(0,0,W,H);
 // Editorial scales are independent of style/semantic track; always preserve the action.
 let z=1,focusX=640,focusY=360;
 if(sample.shot==='fail'){z=1.47;focusX=867;focusY=460}
 else if(sample.shot==='discover'){z=1.17;focusX=590;focusY=377}
 else if(sample.shot==='apply'){z=1.13;focusX=590;focusY=361}
 else if(sample.shot==='reward'){const k=ease(frame,511,566);z=lerp(1,1.31,k);focusX=lerp(640,1050,k);focusY=lerp(360,427,k)}
 focusX=Math.max(W/(2*z),Math.min(W-W/(2*z),focusX));focusY=Math.max(H/(2*z),Math.min(H-H/(2*z),focusY));
 c.save();c.translate(W/2,H/2);c.scale(z,z);c.translate(-focusX,-focusY);
 backdrop(c,light);
 const m=machinery(c,open,weight,locked);
 plant(c,t,light,growth,inserted);
 robot(c,x,t,String(s.action),!inserted,m.hx,m.hy,frame);
 c.restore();
 // Filmic quiet top/bottom dark edge, not an explanatory overlay.
 const v=c.createLinearGradient(0,0,0,H);v.addColorStop(0,'rgba(9,21,29,.13)');v.addColorStop(.18,'rgba(9,21,29,0)');v.addColorStop(.86,'rgba(9,21,29,0)');v.addColorStop(1,'rgba(9,21,29,.16)');c.fillStyle=v;c.fillRect(0,0,W,H);
}
export default function make(){
 return film({frames:compiled.totalFrames,fps:24,bpm:60,samples:1,shutterSeconds:0,scale:2/3},undefined,{
 cuts:track.shots.slice(1).map(s=>s.start),draw(c,m){c.scale(1.5,1.5);c.translate(-640,-360);draw(c,Math.min(compiled.totalFrames-1e-6,Math.max(0,m.seconds*24)));}
 });
}
