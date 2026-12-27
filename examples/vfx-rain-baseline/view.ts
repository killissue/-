import * as THREE from "three";
import {compileRain,projectRainToPaper} from "../../shared/vfx/rain";
import {createRainLineLayer} from "../../client/src/story-stage/vfx-rain-adapter";
import plan from "./rain.json";
const rain=compileRain(plan),pw=524,ph=420;
const body=document.body;
body.innerHTML=`<main><header><span>FORMA / VFX DESIGN SYSTEM 0.2</span><h1>同一场雨 · 两种外观</h1><p>共享世界坐标、发射事件、寿命及接触面，独立渲染适配。</p></header>
<div class="panels"><section><h2>01　纸艺拼贴 <small>二维投影</small></h2><canvas id="paper" width="524" height="420"></canvas><p>同一份雨轨 → 纸面坐标 → 纸滴与硬投影</p></section>
<section><h2>02　三维空间 <small>真实深度</small></h2><div id="three"></div><p>同一份雨轨 → 真实 XYZ → Three.js 深度线段</p></section></div>
<footer><span id="clock"></span><div class="bar"><i id="progress"></i></div><span id="count"></span><span id="hits"></span></footer></main>`;
const cv=document.querySelector<HTMLCanvasElement>("#paper")!,ctx=cv.getContext("2d")!;
const renderer=new THREE.WebGLRenderer({antialias:true,preserveDrawingBuffer:true,alpha:false});
renderer.setSize(pw,ph,false);renderer.setPixelRatio(1);renderer.setClearColor(0x223745);
renderer.outputColorSpace=THREE.SRGBColorSpace;
document.querySelector("#three")!.appendChild(renderer.domElement);
const scene=new THREE.Scene();const camera=new THREE.PerspectiveCamera(42,pw/ph,.1,100);
camera.position.set(7.8,6.3,9.7);camera.lookAt(0,1.32,0);
scene.add(new THREE.HemisphereLight(0xe8f7fd,0x41545b,2.3));
const light=new THREE.DirectionalLight(0xffeaca,2.6);light.position.set(-4,8,5);scene.add(light);
function mesh(geometry:THREE.BufferGeometry,color:number,p:[number,number,number],rough=0.86){
 const o=new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({color,roughness:rough}));o.position.set(...p);scene.add(o);return o;
}
mesh(new THREE.BoxGeometry(6.7,.25,4.8),0x4d7473,[0,-.125,0]);
mesh(new THREE.BoxGeometry(6.4,.035,4.5),0x7c9f91,[0,-.018,0]);
const grid=new THREE.GridHelper(6.4,8,0x577b79,0x577b79);grid.position.y=.022;scene.add(grid);
// Solid object outside the authored rain footprint: occlusion via depth, no collision claim.
mesh(new THREE.BoxGeometry(.58,1.36,.58),0xc69a65,[-2.76,.68,1.88]);
mesh(new THREE.BoxGeometry(.68,.12,.68),0xeee0b1,[-2.76,1.42,1.88]);
for(const [x,z,s] of [[-2.3,-1.3,1],[0,-1.65,1.2],[2.2,-1.3,.95]]){
 mesh(new THREE.SphereGeometry(.65*s,18,12),0xabc1bd,[x,3.72,z]);
}
const layer=createRainLineLayer(plan.count,0xa4e6ff);scene.add(layer.object);
const rippleGeo=new THREE.RingGeometry(.8,1,24);
const splash=Array.from({length:plan.count},()=>{const o=new THREE.Mesh(rippleGeo,new THREE.MeshBasicMaterial({color:0xc8eef1,side:THREE.DoubleSide,transparent:true,opacity:0,depthWrite:false}));
 o.rotation.x=-Math.PI/2;o.visible=false;scene.add(o);return o;});
const projection={origin:[262,332] as const,pixelsPerUnit:70,depthShear:[.12,.15] as const};
const pt=(p:{x:number;y:number;z:number})=>({x:projection.origin[0]+projection.pixelsPerUnit*(p.x+p.z*.12),y:projection.origin[1]+projection.pixelsPerUnit*(-p.y+p.z*.15)});
function polygon(points:number[][],fill:string,shadow=true){ctx.beginPath();points.forEach(([x,y],i)=>i?ctx.lineTo(x!,y!):ctx.moveTo(x!,y!));ctx.closePath();ctx.save();if(shadow){ctx.shadowOffsetX=4;ctx.shadowOffsetY=5;ctx.shadowColor="#645d4866";ctx.shadowBlur=0}ctx.fillStyle=fill;ctx.fill();ctx.restore();}
function tear(points:number[][],seed=1){let s=seed;const rand=()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296};let out:number[][]=[];points.forEach((p,i)=>{let q=points[(i+1)%points.length]!,dx=q[0]!-p[0]!,dy=q[1]!-p[1]!,mag=Math.hypot(dx,dy),n=Math.max(1,Math.floor(mag/10));for(let j=0;j<n;j++){let t=j/n,k=j?(rand()-.5)*3:0;out.push([p[0]!+dx*t-dy/Math.max(mag,1)*k,p[1]!+dy*t+dx/Math.max(mag,1)*k])}});return out}
function paper(f:number,segments:ReturnType<typeof projectRainToPaper>,active:typeof rain.contacts){
 ctx.fillStyle="#fbf2db";ctx.fillRect(0,0,pw,ph);
 polygon(tear([[20,14],[505,12],[503,352],[17,355]],9),"#a8ced8");
 polygon(tear([[18,252],[94,187],[152,202],[234,261],[335,175],[400,169],[501,251],[501,354],[18,354]],4),"#80a28e");
 polygon(tear([[17,298],[88,264],[180,306],[300,257],[390,270],[497,299],[497,354],[17,355]],8),"#c4ce88");
 polygon(tear([[19,335],[99,316],[203,334],[368,316],[500,334],[500,354],[17,356]],10),"#739b78");
 polygon(tear([[64,84],[70,65],[101,57],[114,37],[151,35],[176,51],[214,43],[247,62],[284,57],[312,38],[350,38],[382,55],[421,51],[457,70],[456,89],[322,94],[175,93],[89,93]],6),"#809da8");
 ctx.lineJoin="round";
 for(const d of segments){const x=d.head.x,y=d.head.y,dx=d.tail.x-x,dy=d.tail.y-y;
  polygon(tear([[x+1,y+2],[x-3,y-2],[x+dx-1,y+dy],[x+dx+3,y+dy+1]],Math.floor(d.head.x*10)),"#477f99",true);
 }
 for(const c of active){const p=pt(c.position),u=(f-c.exactFrame)/10;ctx.strokeStyle=`rgba(235,244,216,${1-u})`;ctx.lineWidth=2;ctx.beginPath();ctx.ellipse(p.x,p.y,3+u*13,1+u*4,0,0,Math.PI*2);ctx.stroke()}
 ctx.fillStyle="#425d52";ctx.font="15px sans-serif";ctx.fillText("纸艺 · 局部纸面层叠",22,391);
}
function draw(f:number){
 const drops=rain.at(f),flat=projectRainToPaper(drops,projection);
 const active=rain.contacts.filter(c=>f>=c.exactFrame&&f<c.exactFrame+10);
 paper(f,flat,active);
 layer.update(drops);
 rippleGeo.computeBoundingSphere();
 for(let i=0;i<splash.length;i++){const c=active[i],o=splash[i]!;o.visible=!!c;if(c){let u=(f-c.exactFrame)/10;o.position.set(c.position.x,.027,c.position.z);o.scale.setScalar(.035+u*.23);o.material.opacity=1-u}}
 renderer.render(scene,camera);
 document.querySelector("#clock")!.textContent=`FRAME ${String(f).padStart(3,"0")} / 144 · ${(f/24).toFixed(2)}s`;
 (document.querySelector("#progress") as HTMLElement).style.width=(f/143*100)+"%";
 document.querySelector("#count")!.textContent=`共享粒子 ${drops.length}`;
 document.querySelector("#hits")!.textContent=`累计接触 ${rain.contacts.filter(c=>c.frame<=f).length}`;
 return {ids:drops.map(d=>d.id),paper:flat.length,three:layer.object.geometry.drawRange.count/2,contacts:rain.contacts.filter(c=>c.frame<=f).length};
}
(window as any).drawRain=draw;draw(0);
