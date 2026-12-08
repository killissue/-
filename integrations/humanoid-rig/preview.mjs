import * as T from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRMLoaderPlugin} from './vendor/three-vrm.module.min.js';
import {bindHumanoid, solveTwoBone as solve, setWorldRotation as setWorld, world as w, V, bindAttachment, attachmentTarget, resolveAttachment} from './rig.mjs';
const response=await fetch('/action.json');
if(!response.ok)throw new Error('无法读取动作配方');
const action=await response.json();
const load=async()=>{const l=new GLTFLoader();l.register(p=>new VRMLoaderPlugin(p));return (await l.loadAsync('/model.vrm')).userData.vrm};
const a=await load();
window.rigTextureCount=0;
a.scene.traverse(obj=>{if(obj.isMesh)for(const m of (Array.isArray(obj.material)?obj.material:[obj.material]))if(m?.map?.image?.width>0)window.rigTextureCount++;});
document.querySelector('#model-name').textContent='VRM 1.0 · '+(a.meta?.name??'本地人形模型');
const Q=()=>new T.Quaternion(), rot=(axis,ang)=>Q().setFromAxisAngle(axis,ang), X=V(1),Y=V(0,1),Z=V(0,0,1);
const b=await load();
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(960,384); renderer.setClearColor(0x111925);document.querySelector('main').appendChild(renderer.domElement);
renderer.outputColorSpace=T.SRGBColorSpace;renderer.autoClear=false;
const top=action.take[1];
const [take,put,lift]=[action.take,action.put,action.lift].map(x=>V(...x));
const o=V(...action.gripOffset);
const toHand=p=>p.clone().sub(o);
const spatial=action.format==='director.humanoid.pickup-v2';
const wrist=rot(Y,-1.39).multiply(rot(X,-1.52)), neutral=rot(Z,-1.40).multiply(rot(Y,-.32));
const gripBinding=bindAttachment(V(),wrist,o,Q());
const graspTime=1.32, releaseTime=3.55;
const home=V(.178,.872,.04);
const H=[[0,home],[.46,home],[.86,V(.192,1.061,.22)],[1.32,toHand(take)],[1.58,toHand(take)],[2.38,toHand(lift)],[3.32,toHand(put)],[3.55,toHand(put)],[4.06,V(.20,1.05,.14)],[4.65,home],[5,home]];
// The guide is an IK intention. During the carry it never positions the actual prop.
const C=[[0,take],[graspTime,take],[1.58,take],[2.38,lift],[3.32,put],[5,put]];
const turn=spatial?action.liftYawDeg*Math.PI/180:0;
const A=[[0,V()],[1.58,V()],[2.38,V(turn)],[3.32,V()],[5,V()]];
const herm=x=>x*x*(3-2*x);
const interp=(keys,t)=>{
const [s,a]=keys[0];if(t<=s)return a.clone();
for(let i=1;i<keys.length;i++){const [s,c]=keys[i],[p,b]=keys[i-1];if(t<=s)return b.clone().lerp(c,herm((t-p)/(s-p)));}
return keys.at(-1)[1].clone();
};
const mesh=(s,g,m,p)=>{const x=new T.Mesh(g,new T.MeshStandardMaterial(m));x.position.copy(p);s.add(x);return x};
const box=(s,x,y,z,p,color)=>mesh(s,new T.BoxGeometry(x,y,z),{color,roughness:.8},p);
function stage(vrm,old){
 const s=new T.Scene();s.background=new T.Color(0x263440);s.add(vrm.scene);
 s.add(new T.HemisphereLight(0xe5f4ff,0xb29b91,1.35));const key=new T.DirectionalLight(0xffe3ca,1.42);key.position.set(-1,3,4);s.add(key);
 const bounce=new T.DirectionalLight(0x86d9ee,.85);bounce.position.set(2,2,-2);s.add(bounce);
 box(s,10,.06,10,V(0,-.036,0),0x334653);
 const tx=(take.x+put.x)/2,tz=(take.z+put.z)/2+.031;
 const tw=Math.max(.28,Math.abs(take.x-put.x)+.13),td=Math.max(.28,Math.abs(take.z-put.z)+.18);
 box(s,tw,.034,td,V(tx,top-.017,tz),0x405867);
 box(s,tw,.012,.018,V(tx,top-.016,tz+td/2),0x77a298);
 for(const x of [tx-tw/2+.029,tx+tw/2-.029])for(const z of [tz-td/2+.025,tz+td/2-.025])box(s,.027,top-.04,.027,V(x,(top-.04)/2,z),0x293c4b);
 const shape=new T.LatheGeometry([[0,0],[.029,0],[.035,.012],[.039,.078],[.036,.081],[.031,.076],[.028,.012],[0,.012]].map(([x,y])=>new T.Vector2(x,y)),40);
 const cup=mesh(s,shape,{color:0xf3894d,roughness:.32,metalness:.03,side:T.DoubleSide},take);
 const mark=mesh(s,new T.RingGeometry(.041,.043,48),{color:0x84bfb9,side:T.DoubleSide},V(put.x,top+.002,put.z));mark.rotation.x=-Math.PI/2;
 const rig=bindHumanoid(vrm);
 const refs=rig.bones;
 const restHip=refs.hips.position.clone();
 const contactMat=new T.MeshBasicMaterial({color:0x16212b,transparent:true,opacity:.26,depthWrite:false});
 for(const x of [-.077,.077]){const m=new T.Mesh(new T.CircleGeometry(.048,36),contactMat);m.rotation.x=-Math.PI/2;m.scale.y=2;m.position.set(x,-.004,.018);s.add(m);}
 const foot=['leftFoot','rightFoot'].map(k=>w(refs[k]));
 const raw=rig.raw;const rawFoot=['leftFoot','rightFoot'].map(k=>w(raw(k)));
 // Kinematic markers follow the solved arm, not the goal.
 const beacon=mesh(s,new T.SphereGeometry(.025,18,12),{color:old?0xff9772:0x8affd5,emissive:old?0x6b1b0d:0x10653e,transparent:true,opacity:.92,depthTest:false},V());beacon.renderOrder=10;
 return {s,vrm,refs,cup,foot,raw,rawFoot,old,beacon,rig,restHip};
}
const stages=[stage(a,true),stage(b,false)];
const digits=['Index','Middle','Ring','Little'];
const hold=t=>interp([[0,V(0)],[.75,V(.18)],[1.32,V(1)],[3.55,V(1)],[3.96,V(0)]],t).x;
function pose(k,t){
 const {refs:r}=k;
 const guide=interp(C,t);
 const attached=spatial&&t>=graspTime&&t<releaseTime;
 const wristTarget=rot(Y,interp(A,t).x).multiply(wrist);
 const hand=attached?attachmentTarget(guide,wristTarget,gripBinding):interp(H,t);
 const lean=interp([[0,V(0)],[.38,V(0)],[1.32,V(1)],[1.58,V(1)],[2.38,V(.48)],[3.32,V(.66)],[3.55,V(.66)],[4.65,V(0)]],t).x;
 r.hips.position.copy(k.restHip).add(V(.011*lean,-.025-.020*lean,.020*lean));
 r.spine.quaternion.copy(rot(X,.100*lean));r.chest?.quaternion.copy(rot(Y,-.15*lean));
 r.head.quaternion.copy(rot(Y,.085*lean).multiply(rot(X,.15*lean)));
 r.rightUpperArm.quaternion.copy(rot(Z,1.40).multiply(rot(Y,.10)));
 r.rightLowerArm.quaternion.copy(rot(Y,.10));r.rightHand.quaternion.identity();
 k.s.updateMatrixWorld(true);
 ['left','right'].forEach((n,i)=>{
  solve(r[n+'UpperLeg'],r[n+'LowerLeg'],r[n+'Foot'],k.foot[i],V(0,0,1));
  setWorld(r[n+'Foot'],Q());
 });
 const localPole=k.old?V(1,.45,-.14):V(...action.bend);
 localPole.applyQuaternion(k.rig.bendBasis.getWorldQuaternion(Q()));
 solve(r.leftUpperArm,r.leftLowerArm,r.leftHand,hand,localPole);
 const grip=hold(t);
 setWorld(r.leftHand,neutral.clone().slerp(wristTarget,Math.min(1,grip+.40)));
 for(const [i,d] of digits.entries())for(const [j,e] of ['Proximal','Intermediate','Distal'].entries()){
  const n=k.vrm.humanoid.getNormalizedBoneNode('left'+d+e);n?.quaternion.copy(rot(Z,-(.18+grip*[.74,.92,.61][j]+.045*i)));
 }
 k.vrm.update(0);k.s.updateMatrixWorld(true);
 k.cup.quaternion.identity();
 if(attached){
  const resolved=resolveAttachment(r.leftHand,gripBinding);
  k.cup.position.copy(resolved.position);
  k.cup.quaternion.copy(resolved.rotation);
 }else k.cup.position.copy(guide);
 k.cup.updateMatrixWorld(true);
 k.beacon.position.copy(w(r.leftLowerArm));
 return {hand:w(r.leftHand),elbow:w(r.leftLowerArm),shoulder:w(r.leftUpperArm),feet:[w(r.leftFoot),w(r.rightFoot)],cup:w(k.cup),guide,attached,cupRotation:k.cup.getWorldQuaternion(Q())};
}
const cam=new T.PerspectiveCamera(32,478/384,.03,40);
function setCam(side){cam.position.copy(side?V(2.45,1.54,2.02):V(.06,1.20,2.95));cam.lookAt(.08,.79,.09);cam.updateMatrixWorld(true);}
window.frame=(total)=>{
 const side=total>=5,t=total%5;setCam(side);
 renderer.setScissorTest(true);
 for(const [i,k] of stages.entries()){
  pose(k,t); renderer.setScissor(i?482:0,0,478,384);renderer.setViewport(i?482:0,0,478,384);renderer.clear();renderer.render(k.s,cam);
 }
 const note=t<.8?'准备':t<1.58?'探手 · 握杯':t<2.65?'抬杯':t<3.56?'放杯':t<4.7?'松手 · 收臂':'动作结束';
 document.querySelector('#shot').innerText=(side?'斜侧面':'正面')+'  /  '+note+(spatial?'  ·  杯子由'+(t>=graspTime&&t<releaseTime?'左手握持':'桌面支撑'):'')+'  ·  圆点标记肘部';
 document.querySelector('#progress').style.width=(t/5*100)+'%';
};
window.verify=()=>stages.map(k=>{
 let maxFoot=0,maxGrip=0,wristError=0,below=0,jump=0,prev=null,rawWrist=0,rawFootDrift=0,lateral=0;
 let supported=0,carried=0,maxSurfaceGap=0,maxPenetration=0,maxGuideError=0,maxGripAngle=0;
 let maxSwitchPosition=0,maxSwitchAngle=0;
 for(let i=0;i<=500;i++){
  const t=i/100,{hand,feet,cup,elbow,shoulder,guide,attached,cupRotation}=pose(k,t);
  const desiredWrist=rot(Y,interp(A,t).x).multiply(wrist);
  const target=attached?attachmentTarget(guide,desiredWrist,gripBinding):interp(H,t);
  wristError=Math.max(wristError,hand.distanceTo(target));
  if(spatial){
   maxGuideError=Math.max(maxGuideError,cup.distanceTo(guide));
   maxPenetration=Math.max(maxPenetration,top-cup.y);
   if(attached){
    carried++;
    const expectedCupRotation=k.refs.leftHand.getWorldQuaternion(Q()).multiply(gripBinding.rotation);
    maxGripAngle=Math.max(maxGripAngle,cupRotation.angleTo(expectedCupRotation));
    maxGrip=Math.max(maxGrip,cup.distanceTo(k.refs.leftHand.localToWorld(gripBinding.position.clone())));
   }else{supported++;maxSurfaceGap=Math.max(maxSurfaceGap,Math.abs(cup.y-top));}
  }
  rawWrist=Math.max(rawWrist,w(k.raw("leftHand")).distanceTo(hand));
  rawFootDrift=Math.max(rawFootDrift,...["leftFoot","rightFoot"].map((n,i)=>w(k.raw(n)).distanceTo(k.rawFoot[i])));
  lateral=Math.max(lateral,elbow.x-shoulder.x);
  maxFoot=Math.max(maxFoot,...feet.map((v,i)=>v.distanceTo(k.foot[i])));
  if(!spatial&&t>=1.32&&t<=3.55)maxGrip=Math.max(maxGrip,hand.clone().add(o).distanceTo(cup));
  if(elbow.y<shoulder.y)below++;
  if(prev)jump=Math.max(jump,prev.distanceTo(elbow));prev=elbow;
 }
 if(spatial)for(const time of [graspTime,releaseTime]){
  const before=pose(k,time-0.000001),after=pose(k,time);
  maxSwitchPosition=Math.max(maxSwitchPosition,before.cup.distanceTo(after.cup));
  maxSwitchAngle=Math.max(maxSwitchAngle,before.cupRotation.angleTo(after.cupRotation));
 }
 return {samples:501,maxFoot,maxGrip,wristError,below,jump,rawWrist,rawFootDrift,lateral,
  ...(spatial?{supported,carried,maxSurfaceGap,maxPenetration,maxGuideError,maxGripAngle,maxSwitchPosition,maxSwitchAngle}:{}),
  armLength:k.refs.leftLowerArm.position.length()+k.refs.leftHand.position.length()};
});
window.bake=()=>{
 const k=stages[1];
 const frames=Array.from({length:121},(_,i)=>{
   const time=i/24,{cup,cupRotation,attached}=pose(k,time);
   return {time,hips:k.refs.hips.position.toArray(),bones:k.rig.pose(),cup:cup.toArray(),
    ...(spatial?{cupRotation:cupRotation.toArray(),cupParent:attached?'leftHand':'table'}:{})};
 });
 return {format:spatial?'director.humanoid.local-pose-v2':'director.humanoid.local-pose-v1',fps:24,duration:5,
  space:'normalized local quaternions XYZW; hips local, cup world'+(spatial?', cupRotation world XYZW':''),
  ...(spatial?{relationEvents:[{time:graspTime,cupParent:'leftHand'},{time:releaseTime,cupParent:'table'}],
   grip:{bone:'leftHand',cupLocalPosition:gripBinding.position.toArray(),cupLocalRotation:gripBinding.rotation.toArray()},
   table:{surfaceY:top},footAnchors:stages[1].foot.map(x=>x.toArray())}:{}),frames};
};
window.frame(0);
const slider=document.querySelector('#seek');
slider.addEventListener('input',()=>{cancelAnimationFrame(raf);raf=0;document.querySelector('#play').textContent='播放';window.frame(Number(slider.value));});
let raf=0;
document.querySelector('#play').onclick=ev=>{
 if(raf){cancelAnimationFrame(raf);raf=0;ev.target.textContent='播放';return;}
 const start=performance.now(),from=Number(slider.value)>=9.99?0:Number(slider.value);
 ev.target.textContent='暂停';
 const tick=now=>{const t=Math.min(9.999,from+(now-start)/1000);slider.value=t;window.frame(t);if(t<9.999)raf=requestAnimationFrame(tick);else{raf=0;ev.target.textContent='播放';}};
 raf=requestAnimationFrame(tick);
};
document.querySelector('#check').onclick=()=>{
 const x=window.verify()[1];
 document.querySelector('#status').textContent='检查 '+x.samples+' 个姿态：肘在肩下 '+x.below+' 次，脚踝偏差 '+(x.rawFootDrift*1000).toFixed(2)+' mm';
 window.frame(Number(slider.value));
};
