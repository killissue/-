// Original miniature toy models. Native GLB resources, no downloaded assets.
import * as T from "three";
import {GLTFExporter} from "three/addons/exporters/GLTFExporter.js";
import {RoundedBoxGeometry} from "three/addons/geometries/RoundedBoxGeometry.js";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
if(!globalThis.FileReader)globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.()}async readAsDataURL(blob){this.result="data:"+blob.type+";base64,"+Buffer.from(await blob.arrayBuffer()).toString("base64");this.onloadend?.()}};
const mat=(color,roughness=.54,metalness=0)=>new T.MeshStandardMaterial({color,roughness,metalness});
const emission=(color,strength)=>new T.MeshStandardMaterial({color,emissive:color,emissiveIntensity:strength,roughness:.43});
const C={ivory:mat("#f8e8ce"),mint:mat("#72b6a4"),teal:mat("#368780"),blue:mat("#415d72"),ink:mat("#283e48",.44),orange:mat("#e67b52"),gold:mat("#e6ae4b"),yellow:mat("#ffd77c"),metal:mat("#c3d6d6",.35,.28),earth:mat("#906647"),leaf:mat("#64a766"),lightleaf:mat("#a7c66e"),glass:mat("#b1d4cc",.22),cream:mat("#fff5db")};
const mesh=(g,m,x,y,z,rx=0,ry=0,rz=0)=>{const a=new T.Mesh(g,m);a.position.set(x,y,z);a.rotation.set(rx,ry,rz);return a;};
const box=(m,x,y,z,w,h,d,r=.045,rz=0)=>mesh(new RoundedBoxGeometry(w,h,d,2,Math.min(r,w*.48,h*.48,d*.48)),m,x,y,z,0,0,rz);
const cyl=(m,x,y,z,rad,h,rx=0,rz=0,rad2=rad)=>mesh(new T.CylinderGeometry(rad,rad2,h,24),m,x,y,z,rx,0,rz);
const sphere=(m,x,y,z,r,sx=1,sy=1,sz=1)=>{const a=mesh(new T.SphereGeometry(r,18,12),m,x,y,z);a.scale.set(sx,sy,sz);return a};
const tube=(m,points,r=.04)=>mesh(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p))),16,r,8,false),m,0,0,0);
const ring=(m,x,y,z,r,wire=.045)=>mesh(new T.TorusGeometry(r,wire,12,36),m,x,y,z);
const group=(...objects)=>{let a=new T.Group();if(objects.length)a.add(...objects);return a};
function bolts(g,pts,material=C.metal,r=.043){for(const [x,y,z] of pts)g.add(cyl(material,x,y,z,r,.03,Math.PI/2))}
const platform=group(
 box(C.teal,0,.00,0,12.1,.19,4.3,.09),box(C.ivory,0,.13,0,11.9,.13,4.08,.08),
 box(C.mint,0,.205,-1.18,11.5,.025,1.09,.02),
 box(C.cream,0,.205,.92,11.5,.025,1.9,.02)
);
for(let i=-5;i<=5;i++)platform.add(box(C.gold,i,.222,1.78,.66,.016,.065,.007));
for(let i=0;i<11;i++)platform.add(box(C.blue,-5+i,.223,-1.54,.65,.02,.028,.01));
const wall=group(box(C.mint,0,1.2,-1.95,11.8,2.4,.12,.12),box(C.teal,0,2.44,-1.92,11.9,.12,.19,.06));
for(let i=-5;i<=5;i+=2){
 wall.add(box(C.ivory,i,1.60,-1.86,1.62,1.13,.07,.12));
 wall.add(box(C.glass,i,1.59,-1.80,1.45,.97,.055,.10));
 wall.add(box(C.cream,i,1.60,-1.76,.045,1.01,.035,.02));
 wall.add(box(C.cream,i,1.59,-1.76,1.46,.045,.035,.02));
}
wall.add(tube(C.orange,[[-5.4,.55,-1.63],[-4.8,.55,-1.63],[-4.5,.78,-1.63],[-4.5,1.05,-1.63],[-3.5,1.05,-1.63]],.055));
wall.add(tube(C.blue,[[3.2,.48,-1.62],[4.7,.48,-1.62],[5.1,.75,-1.62],[5.1,1.12,-1.62]],.05));
const support=group(box(C.blue,0,.15,0,1.24,.29,.95,.07),box(C.mint,0,.38,0,.88,.31,.78,.12),box(C.teal,0,1.63,0,.47,2.64,.49,.1),box(C.mint,0,2.78,0,.79,.35,.62,.1),cyl(C.ivory,0,2.96,0,.37,.71,Math.PI/2),cyl(C.gold,0,2.96,.38,.245,.085,Math.PI/2),cyl(C.blue,0,2.96,.44,.09,.1,Math.PI/2));
bolts(support,[[-.45,.32,.47],[.45,.32,.47]]);
const beam=group(box(C.teal,-.8,0,0,5.7,.25,.38,.09),box(C.ivory,-.64,.136,0,5.3,.075,.255,.03),
 box(C.blue,-.01,0,.25,.28,.29,.12,.06),cyl(C.yellow,2.05,0,0,.12,.48,Math.PI/2));
for(let i=1;i<=13;i++)beam.add(box(i%2?C.blue:C.orange,-i*.25,.18,0,.035,.03,.23,.009));
const weight=group(box(C.orange,0,.23,0,.68,.44,.5,.13),box(C.gold,0,.27,.27,.45,.23,.045,.06),box(C.yellow,0,.28,.302,.22,.12,.035,.02),cyl(C.blue,-.22,.015,.20,.09,.11,Math.PI/2),cyl(C.blue,.22,.015,.20,.09,.11,Math.PI/2));
bolts(weight,[[-.22,.31,.30],[.22,.31,.30]],C.cream,.036);
const gateFrame=group();
for(const z of [-.18,1.68]){gateFrame.add(box(C.mint,0,1.77,z,.29,3.54,.28,.085));gateFrame.add(box(C.teal,0,1.76,z+.02,.12,3.45,.31,.035));gateFrame.add(box(C.blue,0,.13,z,.55,.25,.52,.06));}
gateFrame.add(box(C.teal,0,3.5,.75,.39,.29,2.16,.085));
const gate=group(box(C.orange,0,.78,0,.26,1.55,1.52,.08),box(C.gold,-.15,.78,0,.055,1.33,1.32,.05));
for(let i=0;i<4;i++)gate.add(box(C.orange,-.185,.27+i*.32,0,.05,.17,1.17,.04));
gate.add(box(C.ink,-.19,.70,.08,.07,.13,.32,.03),box(C.yellow,-.25,.7,.08,.08,.09,.27,.03));
const link=group(cyl(C.metal,0,.5,0,.026,1),cyl(C.gold,0,.025,0,.06,.05),cyl(C.gold,0,.975,0,.06,.05));
const crankBase=group(box(C.teal,0,.2,0,.53,.28,.55,.08),box(C.mint,0,.46,0,.35,.52,.36,.09),box(C.blue,0,.69,0,.37,.23,.31,.065));
const crankWheel=group(ring(C.gold,0,0,0,.23,.044),cyl(C.orange,0,0,0,.08,.11,Math.PI/2));
for(let i=0;i<4;i++){let r=i*Math.PI/2;crankWheel.add(box(C.orange,.12*Math.cos(r),.12*Math.sin(r),0,.24,.043,.051,.016,r));}
crankWheel.add(cyl(C.blue,.23,0,.08,.047,.15,Math.PI/2),sphere(C.yellow,.23,0,.16,.063));
const robotBody=group(box(C.teal,0,.40,0,.55,.48,.50,.12),box(C.ivory,0,.44,.27,.40,.28,.10,.08),box(C.orange,0,.40,.335,.19,.13,.04,.03),cyl(C.gold,0,.4,.368,.043,.035,Math.PI/2));
for(const x of [-.22,.22])for(const z of [-.27,.27]){robotBody.add(cyl(C.ink,x,.18,z,.17,.13,Math.PI/2),cyl(C.metal,x,.18,z+(z>0?.074:-.074),.105,.028,Math.PI/2),cyl(C.gold,x,.18,z+(z>0?.093:-.093),.043,.02,Math.PI/2))}
robotBody.add(cyl(C.blue,0,.69,0,.105,.12),sphere(C.metal,.255,.53,.07,.085),sphere(C.metal,-.255,.53,.07,.085));
const robotHead=group(box(C.ivory,0,0,0,.69,.43,.49,.15),box(C.ink,0,.005,.245,.55,.29,.095,.12));
const eyeMat=emission("#a4f4e5",.32);
robotHead.add(box(eyeMat,-.105,.012,.30,.07,.105,.045,.028),box(eyeMat,.105,.012,.30,.07,.105,.045,.028),box(C.orange,0,-.09,.302,.10,.028,.029,.012),cyl(C.metal,-.20,.263,0,.026,.16),sphere(C.orange,-.20,.366,0,.065));
const hand=group(sphere(C.metal,0,0,0,.081),box(C.orange,0,-.025,.03,.105,.09,.13,.035));
const arm=group(cyl(C.teal,0,.5,0,.052,1),cyl(C.metal,0,.50,0,.068,.17),sphere(C.metal,0,.03,0,.07),sphere(C.metal,0,.97,0,.07));
const battery=group(box(C.blue,0,0,0,.23,.37,.18,.045),box(emission("#ffd475",.25),0,0,.099,.15,.26,.035,.025),box(C.gold,0,.21,0,.12,.047,.1,.014));
for(let i=-1;i<=1;i++)battery.add(box(C.orange,0,i*.065,.124,.10,.022,.014,.005));
const socket=group(box(C.mint,0,.13,0,.37,.25,.34,.065),box(C.ink,0,.27,0,.26,.045,.21,.025));
const pot=group(cyl(C.orange,0,.20,0,.37,.39,0,0,.26),cyl(C.earth,0,.398,0,.32,.024),cyl(C.ivory,0,.426,0,.38,.065));
const plant=group(tube(C.leaf,[[0,0,0],[-.015,.29,0],[.02,.78,0]],.038));
for(const [x,y,z,rz,ry] of [[-.23,.36,0,1.0,.15],[.24,.52,0,-1.0,-.18],[-.21,.67,.04,.85,.3],[.12,.78,-.02,-.45,-.25]]){
 const l=sphere(y>.5?C.lightleaf:C.leaf,x,y,z,.25,.75,1,.25);l.rotation.set(0,ry,rz);plant.add(l);
}
const lightBase=group(box(C.teal,0,.13,0,.48,.26,.55,.09),cyl(C.metal,0,1.36,-.12,.055,2.42),tube(C.blue,[[0,2.5,-.12],[0,2.68,-.09],[0,2.68,.28],[0,2.40,.35]],.055),cyl(C.orange,0,2.33,.35,.23,.30,0,0,.40),cyl(C.ivory,0,2.17,.35,.39,.05));
const lightCone=new T.MeshBasicMaterial({color:"#ffe2a0",transparent:true,opacity:.15,depthWrite:false,side:T.DoubleSide});
const bulb=group(cyl(emission("#ffda8f",1.1),0,0,0,.30,.075),sphere(emission("#ffedb9",.6),0,-.04,0,.12,1,.4,1),mesh(new T.CylinderGeometry(.19,.64,1.48,32,1,true),lightCone,0,-.78,0));
const latch=group(box(C.gold,0,0,0,.23,.22,.24,.05),cyl(C.orange,0,0,.15,.06,.05,Math.PI/2));
const decoration=group();
for(const [x,z,col] of [[-5.2,-1.15,C.mint],[-4.8,-1.32,C.orange],[5.2,-1.22,C.mint]]){
 decoration.add(box(col,x,.35,z,.45,.44,.43,.07));decoration.add(sphere(C.leaf,x-.09,.68,z,.18,.75,1,.8));decoration.add(sphere(C.lightleaf,x+.10,.70,z,.18,.8,1,.8));
}
export async function buildAssets(out){
 const assets={platform,wall,support,beam,weight,gateFrame,gate,link,crankBase,crankWheel,robotBody,robotHead,hand,arm,battery,socket,pot,plant,lightBase,bulb,latch,decoration};
 for(const [id,obj] of Object.entries(assets)){const bytes=await new GLTFExporter().parseAsync(obj,{binary:true,onlyVisible:true});await writeFile(join(out,id+".glb"),Buffer.from(bytes))}
 return Object.keys(assets);
}
