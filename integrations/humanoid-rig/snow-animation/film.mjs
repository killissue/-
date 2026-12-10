import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRMLoaderPlugin} from '../vendor/three-vrm.module.min.js';
import {bindHumanoid,solveTwoBone as solve,setWorldRotation as setWorld,world as w,V,Q} from '../rig.mjs';
const config=await fetch('/preset.json').then(r=>{if(!r.ok)throw Error('读取镜头配方失败');return r.json()});
const W=480,H=854;
const R=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
R.setSize(W,H);R.outputColorSpace=T.SRGBColorSpace;R.toneMapping=T.ACESFilmicToneMapping;R.toneMappingExposure=1.18;
document.body.append(R.domElement);
const s=new T.Scene();s.background=new T.Color('#577899');s.fog=new T.FogExp2('#6d91af',.043);
const camera=new T.PerspectiveCamera(33,W/H,.04,115);
const dir=new T.DirectionalLight(config.keyLight,2.2);dir.position.set(-3,6,4);s.add(dir);
s.add(new T.HemisphereLight('#cee2ff','#5f5670',2.20));
const cold=new T.DirectionalLight('#88b5ff',1.0);cold.position.set(5,6,-4);s.add(cold);
const loader=new GLTFLoader();loader.register(p=>new VRMLoaderPlugin(p));
const gltf=await loader.loadAsync('/character.vrm');
const vrm=gltf.userData.vrm;
s.add(vrm.scene);
const rig=bindHumanoid(vrm),b=rig.bones;
let texturedMeshes=0;
const characterMaterials=new Set();
vrm.scene.traverse(n=>{
 if(!n.isMesh)return;
 const materials=Array.isArray(n.material)?n.material:[n.material];
 if(materials.some(m=>m.map))texturedMeshes++;
 for(const m of materials)if(m.name)characterMaterials.add(m.name);
});
const hip0=b.hips.position.clone(),axes=[V(1,0,0),V(0,1,0),V(0,0,1)];
const rot=(i,a)=>Q().setFromAxisAngle(axes[i],a);
const sides=['left','right'];
const anchors=sides.map(k=>w(b[k+'Foot']));
const restRaw=sides.map(k=>w(rig.raw(k+'Foot')));
const bounds=new T.Box3().setFromObject(vrm.scene,true);
const floorY=bounds.min.y-.005;
const mat=(color,emissive=null,strength=0)=>new T.MeshStandardMaterial({color,roughness:.87,...(emissive?{emissive,emissiveIntensity:strength}:{})});
const palette={snow:mat('#d4eaf2'),shadowSnow:mat('#99bfd4'),brightSnow:mat('#eef5f2'),ice:mat('#77a3bf'),dark:mat('#25435a'),pine:mat('#234f56'),pineLite:mat('#386774'),nightPine:mat('#284959'),wood:mat('#573f39'),woodLight:mat('#ad6b41'),woodMid:mat('#7d563c'),roof:mat('#5f433e'),glass:mat('#edab57','#ff931f',1.2),deepGlass:mat('#c57836','#ef7328',.65),door:mat('#6b4637'),trim:mat('#e6ab6e'),darkTrim:mat('#453942'),chim:mat('#8e6056')};
const boxGeo=new T.BoxGeometry();
function box(x,y,z,dx,dy,dz,m,par=s){const v=new T.Mesh(boxGeo,m);v.position.set(x,y,z);v.scale.set(dx,dy,dz);par.add(v);return v}
let seed=80031;
function rand(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return (seed>>>0)/4294967296}
function shadow(x,z,a,b,f=.27,y=floorY+.009){
 const c=document.createElement('canvas');c.width=c.height=64;
 const ctx=c.getContext('2d');const g=ctx.createRadialGradient(32,32,2,32,32,31);
 g.addColorStop(0,'rgba(20,43,75,'+f+')');g.addColorStop(.53,'rgba(20,43,75,'+(f*.55)+')');g.addColorStop(1,'rgba(20,43,75,0)');
 ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
 const tex=new T.CanvasTexture(c);tex.colorSpace=T.SRGBColorSpace;
 const m=new T.Mesh(new T.PlaneGeometry(a,b),new T.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false}));
 m.rotation.x=-Math.PI/2;m.position.set(x,y,z);s.add(m);return m;
}
box(0,floorY-.19,-3,57,.38,53,palette.snow);
box(0,floorY-.09,-.18,1.77,.18,1.57,palette.shadowSnow);
box(0,floorY-.024,-.18,1.79,.048,1.59,palette.brightSnow);
const nearZ=anchors.map(x=>x.z);
sides.forEach((_,i)=>shadow(anchors[i].x,nearZ[i]+.043,.22,.29,.52,floorY+.014));
shadow(.13,-.01,.72,.82,.20,floorY+.015);
shadow(-.63,.35,2.9,1.85,.26,floorY+.016);
const cabin=new T.Group();cabin.position.set(-.72,floorY,-1.63);s.add(cabin);
box(0,1.17,0,3.55,2.34,1.63,palette.wood,cabin);
for(let y=.15;y<2.34;y+=.23){box(0,y,.821,3.54,.016,.018,palette.darkTrim,cabin);box(1.783,y,0,.018,.015,1.64,palette.darkTrim,cabin)}
for(const x of [-1.73,1.72])box(x,1.16,.84,.16,2.32,.16,palette.woodMid,cabin);
box(0,1,.824,.89,1.96,.07,palette.darkTrim,cabin);
box(-.015,.98,.874,.69,1.83,.074,palette.door,cabin);
for(const x of [-.27,-.136,.02,.16,.30])box(x,.99,.916,.013,1.73,.018,palette.wood,cabin);
for(const x of [-.41,.405])box(x,.998,.894,.085,1.99,.091,palette.trim,cabin);
box(0,2.006,.895,.9,.098,.098,palette.trim,cabin);
box(.23,.97,.925,.054,.053,.068,palette.glass,cabin);
function windowFrame(x,y,z,par){
 box(x,y,z,.69,.81,.11,palette.darkTrim,par);box(x,y,z+.066,.57,.67,.033,palette.deepGlass,par);
 box(x-.14,y+.14,z+.091,.27,.29,.012,palette.glass,par);box(x+.14,y-.14,z+.091,.26,.27,.014,palette.glass,par);
 box(x,y,z+.095,.035,.70,.038,palette.wood,par);box(x,y,z+.097,.61,.041,.037,palette.wood,par);
 box(x,y-.416,z+.14,.76,.089,.24,palette.trim,par);box(x,y-.364,z+.16,.78,.029,.25,palette.brightSnow,par);
}
windowFrame(1.02,1.42,.83,cabin);windowFrame(-1.06,1.42,.83,cabin);
const roofAngle=.45, roofWidth=2.03;
for(const side of [-1,1]){
 const roof=box(side*.92,2.66,0,roofWidth,.215,2.00,palette.roof,cabin);roof.rotation.z=-side*roofAngle;
 const snow=box(side*.94,2.789,.008,roofWidth+.055,.12,2.045,palette.brightSnow,cabin);snow.rotation.z=-side*roofAngle;
 for(let i=0;i<10;i++){
  const x=side*(.17+i*.188);
  box(x,3.22-Math.sin(roofAngle)*i*.21,1.02,.161,.045+rand()*.071,.095,palette.snow,cabin);
 }
}
box(-1.14,3.01,-.44,.34,.73,.38,palette.chim,cabin);
box(-1.14,3.387,-.44,.42,.064,.46,palette.brightSnow,cabin);
box(.63,1.93,.907,.084,.085,.24,palette.darkTrim,cabin);
box(.63,1.83,1.014,.13,.217,.128,palette.wood,cabin);
box(.63,1.84,1.081,.098,.157,.012,palette.glass,cabin);
const warmLamp=new T.PointLight('#ffa858',4.7,5.6,2);warmLamp.position.set(-.15,1.93,-.432);s.add(warmLamp);
function pine(x,z,h){
 const group=new T.Group();group.position.set(x,floorY,z);s.add(group);
 box(0,h*.34,0,h*.092,h*.68,h*.082,palette.wood,group);
 for(let k=0;k<4;k++){
   const width=h*(.50-k*.082),cent=h*(.30+k*.174),th=h*.19;
   box(0,cent,0,width,th,width*.76,k%2?palette.pineLite:palette.pine,group);
   box(.009,cent+th*.51,0,width*.97,th*.30,width*.74,k===3?palette.brightSnow:palette.shadowSnow,group);
   box(-width*.12,cent+th*.21,width*.38,width*.67,th*.24,.045,palette.snow,group);
 }
 box(0,h*.95,0,h*.14,h*.10,h*.14,palette.snow,group);
}
[[2.18,-1.8,3.3],[3.14,-4,3.0],[2.66,.57,2.76],[-4.5,-2.55,4.5],[2.85,-.78,3.48],[-3.8,1.7,3.9],[1.92,-4.22,3.05],[-6.9,-3,4.6],[-3.05,-5.7,3.9]].forEach(p=>pine(...p));
for(let i=0;i<27;i++){const x=(rand()-.5)*32,z=-7-rand()*23;pine(x,z,2.25+rand()*5)}
for(let i=0;i<100;i++){
 const x=(rand()-.5)*18,z=(rand()-.45)*15;
 if(Math.abs(x+.22)<1.35&&z<2.15&&z>-.88||Math.abs(x+.7)<1.95&&Math.abs(z+1.6)<1.2)continue;
 const l=.08+rand()*.45;
 box(x,floorY-.01,z,l,.021+rand()*.056,l*(.8+rand()*.46),i%4?palette.brightSnow:palette.shadowSnow);
}
for(let i=0;i<37;i++){
 const x=(rand()-.5)*15,z=(rand()-.51)*14;
 if(Math.abs(x+.30)<1.51&&z>-.91&&z<3.1)continue;
 const h=.09+rand()*.24,a=box(x,floorY+h*.30,z,.031,h,.035,palette.woodMid);a.rotation.z=(rand()-.5)*.7;
}
for(let i=0;i<6;i++){
 const x=-1.77+i*.49,z=1.15+i*.42,sz=.23;
 box(x,floorY+.008,z,sz,.017,.145,palette.shadowSnow);
}
shadow(2.87,-.72,2.2,1.8,.25);
const titleCanvas=document.createElement('canvas');titleCanvas.width=W;titleCanvas.height=H;
const titleCtx=titleCanvas.getContext('2d');
const titleTexture=new T.CanvasTexture(titleCanvas);titleTexture.colorSpace=T.SRGBColorSpace;
const titleScene=new T.Scene(),titleCam=new T.OrthographicCamera(-1,1,1,-1,0,5);titleCam.position.z=1;
titleScene.add(new T.Mesh(new T.PlaneGeometry(2,2),new T.MeshBasicMaterial({map:titleTexture,transparent:true,depthTest:false,toneMapped:false})));
const star=new T.Group();
const flakeMat=new T.MeshBasicMaterial({color:'#e5fbff'});
const warmFlake=new T.MeshBasicMaterial({color:'#f9e9bd'});
for(let arm=0;arm<6;arm++){
 const a=new T.Group();a.rotation.z=arm*Math.PI/3;star.add(a);
 box(0,.037,0,.006,.074,.006,flakeMat,a);
 const b1=box(-.012,.050,0,.005,.029,.006,flakeMat,a);b1.rotation.z=.70;
 const b2=box(.012,.050,0,.005,.029,.006,flakeMat,a);b2.rotation.z=-.70;
 box(0,.072,0,.016,.016,.010,flakeMat,a);
}
box(0,0,0,.017,.017,.013,warmFlake,star);s.add(star);
const flakesN=290;
const flakes=new T.InstancedMesh(boxGeo,new T.MeshBasicMaterial({color:0xe9f7ff}),flakesN);s.add(flakes);flakes.frustumCulled=false;
const fb=Array.from({length:flakesN},(_,i)=> i<90? [(rand()-.5)*6.8,rand()*5.1,(rand()-.48)*6.2,rand()*.2+.19,rand()*.016+.010,rand()*6.28] : [(rand()-.5)*21,rand()*10,(rand()-.57)*18,rand()*.2+.20,rand()*.031+.011,rand()*6.28]);
const dummy=new T.Object3D();
function drawSnow(t){
 for(let i=0;i<flakesN;i++){
  const [x,y,z,f,r,p]=fb[i];
  dummy.position.set(x+t*.11+Math.sin(p+t*.89)*.27,((y-t*f+30.6)%(i<90?5.1:10))+floorY,z+.11*Math.sin(t*.8+p));
  dummy.rotation.set(p+t*.72,p+t*.56,p-t*.22);dummy.scale.set(r,r,r);dummy.updateMatrix();
  flakes.setMatrixAt(i,dummy.matrix);
 }
 flakes.instanceMatrix.needsUpdate=true;
}
const soft=x=>(x=Math.max(0,Math.min(1,x)),x*x*(3-2*x));
const hsv=(a,c,u)=>a+(c-a)*u;
const at=(time,points)=>{
 for(let j=1;j<points.length;j++){if(time<points[j][0]){const [x,a]=points[j-1],[y,n]=points[j];return hsv(a,n,soft((time-x)/(y-x)));}}
 return points.at(-1)[1];
};
const home=V(.360,.49,.043);
const mid=V(.347,.707,.177);
const reach=V(.342,.848,.287);
const wrist=rot(1,-1.31).multiply(rot(0,-1.53)), wristHome=rot(2,-1.46).multiply(rot(1,-.32));
function apply(t){
 const lift=at(t,[[0,0],[4.32,0],[5.25,.32],[6.03,1],[9.32,1],[10.35,.71],[12.68,.66],[15,.58]]);
 const tilt=at(t,[[0,.025],[2,.06],[4.08,-.08],[5.7,-.17],[7.7,-.10],[8.56,.18],[9.4,.23],[11,.13],[15,.075]]);
 b.hips.position.copy(hip0).add(V(.005*lift,-.004-.007*lift,.003+.005*lift));
 b.spine.quaternion.copy(rot(0,.040+.020*lift));
 b.chest?.quaternion.copy(rot(1,-.13*lift));
 b.head.quaternion.copy(rot(1,.14*lift)).multiply(rot(0,tilt));
 b.rightUpperArm.quaternion.copy(rot(2,1.40).multiply(rot(1,.09)));
 b.rightLowerArm.quaternion.copy(rot(1,.16));
 b.rightHand.quaternion.identity();
 s.updateMatrixWorld(true);
 let all=true;
 for(let i=0;i<sides.length;i++){
  const n=sides[i];all=solve(b[n+'UpperLeg'],b[n+'LowerLeg'],b[n+'Foot'],anchors[i],V(0,0,1)).reached&&all;
  setWorld(b[n+'Foot'],Q());
 }
 const hand=lift<=.32?home.clone().lerp(mid,lift/.32):mid.clone().lerp(reach,(lift-.32)/.68);
 hand.y+=Math.sin(t*1.29)*.006*lift;hand.z+=Math.sin(t*.88)*.005*lift;
 const pole=V(.09,-1,-.13).applyQuaternion(rig.bendBasis.getWorldQuaternion(Q()));
 const handIK=solve(b.leftUpperArm,b.leftLowerArm,b.leftHand,hand,pole).reached;
 const desired=wristHome.clone().slerp(wrist,soft(lift));setWorld(b.leftHand,desired);
 for(const d of ['Index','Middle','Ring','Little'])for(const [i,e] of ['Proximal','Intermediate','Distal'].entries()){const n=vrm.humanoid.getNormalizedBoneNode('left'+d+e);if(n)n.quaternion.copy(rot(2,-(1-lift)*[.16,.20,.13][i]-.06));}
 vrm.update(0);s.updateMatrixWorld(true);
 const wristPos=w(b.leftHand);const rawWrist=w(rig.raw('leftHand'));
 // Palm/flake use the actual posed wrist (not screen coordinates).
 const palm=rig.raw('leftHand').localToWorld(V(.015,0,.077));
 const land=8.28;
 const appear=soft((t-5.19)/.65),shrink=1-soft((t-9.06)/.70);
 const sz=appear*shrink*.76,u=Math.min(1,Math.max(0,(t-5.18)/(land-5.18))),inv=1-u;
 star.visible=sz>.001;star.scale.setScalar(sz);
 star.rotation.set(-.08+inv*.16,.13+inv*1.15,.03+inv*5.1);
 // The lower tip, not the flake center, registers against the top of the hand.
 const tipLocal=V(0,-.080,0), tip=tipLocal.clone().multiplyScalar(sz).applyQuaternion(star.quaternion);
 star.position.copy(palm).sub(tip).add(V(-.23*inv+Math.sin(u*6.28)*inv*.088,.84*inv+.002,.046*inv));
 const tipWorld=star.position.clone().add(tip);
 return {all,handIK,footDrift:Math.max(...sides.map((n,i)=>w(rig.raw(n+'Foot')).distanceTo(restRaw[i]))),handGap:rawWrist.distanceTo(hand),rawToNormalized:rawWrist.distanceTo(wristPos),elbow:w(b.leftLowerArm).toArray(),palm:palm.toArray(),flake:tipWorld.toArray()};
}
function cameraAt(t,pose){
 if(t<3.3){
  const u=soft(t/3.3);camera.position.copy(V(4.35-u*1.06,2.36-u*.32,6.12-u*1.16));camera.lookAt(.28,1.36,-.55);
 }else if(t<10.08){
  const u=soft((t-3.3)/6.78); camera.position.copy(V(1.26-u*.36,1.52-u*.03,2.85-u*.55));camera.lookAt(.055,0.95+.085*u,.095);
 }else{
  const u=soft((t-10.08)/4.9);camera.position.copy(V(3.18+u*1.63,1.94+u*1.05,5.14+u*1.64));camera.lookAt(.55,1.68,-.52);
 }
 camera.updateMatrixWorld(true);
}
await document.fonts.load('600 53px "Noto Serif CJK SC"');
let check={};
window.frame=(t)=>{
 const pose=apply(t);cameraAt(t,pose);drawSnow(t);
 titleCtx.clearRect(0,0,W,H);
 const op=soft((t-11.12)/1.22)*(1-soft((t-14.56)/.44));
 if(op>0){titleCtx.save();titleCtx.globalAlpha=op;const grad=titleCtx.createLinearGradient(0,0,0,194);grad.addColorStop(0,'rgba(15,29,52,.60)');grad.addColorStop(1,'rgba(15,29,52,0)');titleCtx.fillStyle=grad;titleCtx.fillRect(0,0,W,194);titleCtx.fillStyle='#fff0d2';titleCtx.shadowColor='rgba(20,33,55,.85)';titleCtx.shadowBlur=8;titleCtx.shadowOffsetY=2;titleCtx.font='600 53px "Noto Serif CJK SC"';titleCtx.textBaseline='top';titleCtx.fillText(config.title,31,57);titleCtx.fillStyle='#f4b374';titleCtx.fillRect(33,130,36,2);titleCtx.restore();}
 titleTexture.needsUpdate=true;
 R.clear();R.render(s,camera);R.autoClear=false;R.clearDepth();R.render(titleScene,titleCam);R.autoClear=true;
 check=pose;return pose;
};
window.validate=()=>{
 let worstFoot=0,worstHand=0,unreached=0,maxPalmGap=0;
 for(let k=0;k<=600;k++){
  const t=15*k/600;const d=apply(t);
  worstFoot=Math.max(worstFoot,d.footDrift);worstHand=Math.max(worstHand,d.handGap);
  if(!d.all||!d.handIK)unreached++;
  if(t>=8.28&&t<=9.05)maxPalmGap=Math.max(maxPalmGap,V(...d.palm).distanceTo(V(...d.flake)));
 }
 window.frame(7.5);
 return {samples:601,model:vrm.meta?.name,modelBox:{min:bounds.min.toArray(),max:bounds.max.toArray()},textures:texturedMeshes,materials:[...characterMaterials],worstFoot,worstHand,unreached,maxPalmGap};
};
window.frame(0);window.ready=true;
