import * as T from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {VRMLoaderPlugin} from '../vendor/three-vrm.module.min.js';
import {V,world,bindHumanoid} from '../rig.mjs';
import {auditCarry,carryTiming,createCarryAction} from '../carry-action.mjs';

const scene=new T.Scene();scene.background=new T.Color('#203446');
const camera=new T.PerspectiveCamera(37,640/360,.06,20);
const gl=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
gl.setSize(640,360);gl.setClearColor('#203446');gl.outputColorSpace=T.SRGBColorSpace;
gl.toneMapping=T.ACESFilmicToneMapping;document.body.append(gl.domElement);
const hemi=new T.HemisphereLight('#fff4df','#435979',2.2);scene.add(hemi);
for(const [p,c,i] of [[[-2,4,3],'#ffdfb0',3.1],[[1,2,-4],'#91c8ff',2.2]]){
 const light=new T.DirectionalLight(c,i);light.position.set(...p);scene.add(light);
}
const loader=new GLTFLoader();loader.register(p=>new VRMLoaderPlugin(p));
const {vrm}=(await loader.loadAsync('/character.vrm')).userData;
const actor=vrm.scene;scene.add(actor);scene.updateMatrixWorld(true);
const rig=bindHumanoid(vrm);
const sm=new T.MeshStandardMaterial({color:'#d2ab77',roughness:.45});
const dark=new T.MeshStandardMaterial({color:'#2d4957',roughness:.59});
const brass=new T.MeshStandardMaterial({color:'#b8754a',roughness:.39});
const mint=new T.MeshStandardMaterial({color:'#158b84',roughness:.24,metalness:.04});
const rounded=new RoundedBoxGeometry(1,1,1,3,.12);
function box(parent,p,sz,mat){const m=new T.Mesh(rounded,mat);m.position.set(...p);m.scale.set(...sz);parent.add(m);return m;}
const floor=new T.Box3().setFromObject(actor,true).min.y;
const shoulder=world(rig.bones.leftUpperArm);
const origin=shoulder.clone().add(V(.014,-.135,.292));
const surfaceY=origin.y-.055;
box(scene,[0,floor-.03,0],[6,.06,5],dark);
for(let i=0;i<17;i++)box(scene,[-3+.37*i,floor+.001,0],[.004,.002,4],sm);
box(scene,[.672,surfaceY-.036,.389],[.85,.071,.42],sm);
for(const x of [.29,1.054])for(const z of [.24,.55])box(scene,[x,(surfaceY+floor)/2,z],[.063,surfaceY-floor,.063],brass);
box(scene,[.75,.22,-1.17],[.83,.43,.2],dark);box(scene,[.75,.447,-1.17],[.86,.029,.23],sm);
const cup=new T.Group();cup.position.copy(origin);scene.add(cup);
const profile=[new T.Vector2(0,-.054),new T.Vector2(.036,-.054),new T.Vector2(.044,-.046),new T.Vector2(.048,.057),new T.Vector2(.052,.064),new T.Vector2(.045,.064),new T.Vector2(.041,.050),new T.Vector2(.033,-.040),new T.Vector2(0,-.040)];
const cupBody=new T.Mesh(new T.LatheGeometry(profile,36),mint);cupBody.position.x=.077;cup.add(cupBody);
const handle=new T.Mesh(new T.TorusGeometry(.024,.007,9,24),mint);handle.position.set(.024,.008,0);cup.add(handle);
const action=createCarryAction({rig,actor,cup,sync:()=>vrm.update(0)});
const blob=new T.Mesh(new T.CircleGeometry(1,40),new T.MeshBasicMaterial({color:'#172830',transparent:true,opacity:.32,depthWrite:false}));
blob.rotation.x=-Math.PI/2;blob.scale.set(.34,.24,1);scene.add(blob);
const views={
 front:[[-1.65,1.26,2.5],[.18,.66,-.16]],
 side:[[2.85,1.18,1.03],[.20,.65,-.13]],
};
window.frame=(t,view=t<2.72||t>=5.05?'front':'side')=>{
 const sample=action.frame(t);blob.position.set(actor.position.x,floor+.007,actor.position.z);
 const [p,aim]=views[view];camera.position.set(...p);camera.lookAt(...aim);gl.render(scene,camera);
 return {phase:sample.phase,owner:sample.owner};
};
window.validate=(fault=null)=>{
 const poses=Array.from({length:175},(_,i)=>action.frame(i/24));
 if(fault==='slide'){poses[68].feet[0].actual.x+=.027;}
 if(fault==='jump'){poses[100].cup.y+=.058;}
 if(fault==='elbow'){const e=poses[75].elbows[0];e.bend=e.bend.map(x=>-x);}
 const receipt=auditCarry(poses,{minLift:.035*action.scale});
 const serial=i=>[poses[i].cup,...poses[i].feet.map(x=>x.actual)].map(x=>x.toArray());
 const seekError=Math.max(...[156,51,0,101,67,155,173,25].flatMap(i=>{
   const f=action.frame(i/24);return [f.cup,...f.feet.map(x=>x.actual)].map((x,j)=>x.distanceTo(V(...serial(i)[j])));
 }));
 return {...receipt,ok:receipt.ok&&seekError<1e-8,seekError,model:vrm.meta.name};
};
window.duration=carryTiming.duration;window.ready=true;window.frame(0);
