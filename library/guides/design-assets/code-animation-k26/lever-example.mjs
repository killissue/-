// Original short validation subject. Uses existing M5 sequencing and public figure.
import * as T from 'three';
import {RoundedBoxGeometry} from '/node_modules/three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {createNarrativeLook,leverMoment,createScenicSky,applySurfaceDetail,createVisualProfileController} from './spatial-look.mjs';
import {integrateHinge,minimumBoxClearance} from './spatial-constraints.mjs';
import {createPublicSignFigure} from '../public-sign-figure/motion/spatial/figure.mjs';
import {createAnchoredPose,sideStepTrack} from '../public-sign-figure/motion/spatial/anchored-pose.mjs';
import {sampleStoryCamera} from '/shared/story-camera.mjs';
import {compileCausalTimeline} from '../code-animation-m5/causal-timeline.mjs';

const fps=20,duration=10,clamp=v=>Math.max(0,Math.min(1,v)),s=v=>{v=clamp(v);return v*v*(3-2*v);};
const plan=compileCausalTimeline({fps,duration,beats:[
 {id:'setup',start:0,end:20,question:'什么挡住他？',change:'发现有载荷的杠杆',visibleEvidence:'同一石重、同一支点'},
 {id:'short',start:20,end:78,question:'为什么没有抬起？',change:'在靠近支点处施力',visibleEvidence:'手到杠杆而石头未升',events:[{id:'short-push',frame:34},{id:'short-still',frame:48,after:'short-push'}]},
 {id:'long',start:78,end:166,question:'改变什么才抬得起来？',change:'松手、四步移到远端，接触后同一施力',visibleEvidence:'手压低、石头被抬起',events:[{id:'long-push',frame:118},{id:'rise',frame:122,after:'long-push'}]},
 {id:'answer',start:166,end:200,question:'结果可复述吗？',change:'保持远端施力',visibleEvidence:'力臂变长与抬升形成对照'}
]});
const scene=new T.Scene();
const look=createNarrativeLook(T,scene,{sky:'#647f9a',ground:'#695268',key:'#ffcf99',fill:'#b2d1f2',density:.035,shadowSpan:4,keyIntensity:3.9});
look.hemisphere.intensity=.78;look.rim.intensity=1.1;
scene.background=createScenicSky(T);
const renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
renderer.setSize(540,960,false);renderer.setPixelRatio(1);renderer.shadowMap.enabled=true;renderer.shadowMap.type=T.PCFSoftShadowMap;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;document.body.append(renderer.domElement);
const envScene=new T.Scene();envScene.background=new T.Color('#9fbdd3');
const card=(color,x,y,z,w,h)=>{const o=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color,side:T.DoubleSide}));o.position.set(x,y,z);o.lookAt(0,0,0);envScene.add(o);};
card('#fff2d5',-3,4,3,4,3);card('#dbefff',4,2,-2,3,4);card('#4b515a',0,-4,0,10,8);
const pmrem=new T.PMREMGenerator(renderer);scene.environment=pmrem.fromScene(envScene,.045).texture;scene.environmentIntensity=.45;
const camera=new T.OrthographicCamera(-1,1,2,-2,.1,60);
const mat=(c,r=.65,m=0)=>look.material({color:c,roughness:r,metalness:m});
const soil=mat('#62402f',.96), turf=mat('#477d3e',.85),stone=mat('#7a8790',.88),wood=mat('#bb8449',.56),steel=mat('#c3c8c8',.24,.80),gold=mat('#e2a64a',.37,.32);
for(const [material,kind] of [[soil,'soil'],[turf,'turf'],[wood,'wood'],[stone,'stone'],[steel,'steel']])applySurfaceDetail(T,material,kind);
const mesh=(geo,material,x,y,z,parent=scene)=>{let o=new T.Mesh(geo,material);o.position.set(x,y,z);parent.add(o);look.shadows(o);return o;};
const box=(w,h,d,material,x,y,z,parent)=>mesh(new RoundedBoxGeometry(w,h,d,3,Math.min(.075,h*.20,d*.12,w*.12)),material,x,y,z,parent);
const glob=(r,material,x,y,z,parent)=>mesh(new T.IcosahedronGeometry(r,2),material,x,y,z,parent);
box(4.27,2.90,2.34,soil,0,-1.49,.32);box(4.30,.12,2.38,turf,0,-.01,.32);
const topsoil=mat('#3d281f',.96);topsoil.map=soil.map;topsoil.bumpMap=soil.bumpMap;topsoil.bumpScale=.028;box(4.28,.18,2.35,topsoil,0,-.15,.32);
for(let i=0;i<52;i++){let x=-2.0+(i*1.379%4.0),y=-.23-(i*.317%2.65);let o=glob(.026+(i*.071%.098),stone,x,y,1.496);o.scale.set(1.3,.66,.48);o.rotation.z=i*.6;}
const floor=box(22,.08,8,mat('#93a7a8'),0,-3.02,-1.8);floor.receiveShadow=true;
for(let i=0;i<7;i++){let x=-11+i*3.6,o=mesh(new T.SphereGeometry(1,36,16),mat(i%2?'#6e859e':'#91a9bc'),x,-1.56,-4.2-(i%3)*1.6);o.scale.set(3.4,1.10+(i%3)*.35,1.3);o.rotation.y=i;}
for(let i=0;i<11;i++){let x=-2.03+(i*.389%4.1);if(Math.abs(x)<1.55)continue;for(let j=0;j<3;j++){let o=mesh(new T.ConeGeometry(.027,.19+j*.035,4),turf,x+j*.044,.08,-.5);o.rotation.z=(j-1)*.22;}}
const pivotY=1.03;
const down=box(.24,.86,.52,steel,0,.44,0);
const pin=mesh(new T.CylinderGeometry(.22,.22,.67,40),steel,0,pivotY,0);pin.rotation.x=Math.PI/2;
const cap=mesh(new T.CylinderGeometry(.105,.105,.04,32),mat('#7e8388',.26,.88),0,pivotY,.35);cap.rotation.x=Math.PI/2;
const bolt=mesh(new T.CylinderGeometry(.058,.058,.048,6),mat('#bac2c2',.30,.75),0,pivotY,.381);bolt.rotation.x=Math.PI/2;
box(.48,.075,.60,steel,0,.087,0);
const board=new T.Group();board.position.y=pivotY;scene.add(board);box(3.52,.13,.60,wood,0,0,0,board);
box(.20,.04,.60,gold,-.36,.085,0,board);box(.20,.04,.60,gold,-1.40,.085,0,board);

// The unilateral support stops the heavy side falling below horizontal.
box(.25,.84,.48,steel,1.31,.47,0);
box(.37,.08,.56,mat('#777e85',.36,.55),1.31,pivotY-.105,0);
box(.42,.065,.62,steel,1.31,.082,0);
const load=mesh(new T.IcosahedronGeometry(.40,3),stone,0,0,0);load.scale.set(1.05,.80,.88);load.rotation.set(0,0,0);load.geometry.computeVertexNormals();
// Low friction is not assumed: a shallow cradle keeps the rock seated as
// the beam tilts, while its contact point remains attached to the beam.
const cradleMat=mat('#8b5b33',.7);
for(const x of [.36,1.24]){const chock=box(.11,.085,.50,cradleMat,x,.107,0,board);chock.rotation.z=x<.8?-.10:.10;}
const actor=createPublicSignFigure(T,{style:'lit',light:'#eee6df',shade:'#aea5ad'});look.shadows(actor.group);scene.add(actor.group);actor.group.rotation.y=2.45;
const poseAt=createAnchoredPose(T);
const arrow=new T.Group();scene.add(arrow);mesh(new T.CylinderGeometry(.033,.033,.28,16),gold,0,.23,0,arrow);mesh(new T.ConeGeometry(.10,.18,20),gold,0,0,0,arrow).rotation.z=Math.PI;
const p=(x,y,z)=>new T.Vector3(x,y,z);
const short=leverMoment({force:1,arm:.36,load:1,loadArm:.80}),long=leverMoment({force:1,arm:1.4,load:1,loadArm:.80});
// Fixed step rotational dynamics with an explicit lower unilateral stop.
// Units normalized to the same applied force/load used in the visual comparison.
const reachAt=t=>t>=4.96?s((t-5.05)/.8):s((t-1.2)/.5)*(1-s((t-2.9)/.45));
const forceAt=t=>t>=4.96?s((t-5.85)/.30):s((t-1.7)/.20)*(1-s((t-2.65)/.25));
const dynamics=integrateHinge({fps,duration,substeps:12,inertia:.30,minAngle:0,
 torque:({time,angle,omega})=>((forceAt(time)*(time>=4.96?1.4:.36)-.8)*Math.cos(angle)-2.86*angle-1.85*omega)});
// A separate camera track. Cuts are explicit visual edits, not scene-state
// discontinuities. The four walking steps and every contact remain unchanged.
const cameraBase={position:[2.7,2.55,11],target:[-.02,.75,.20],width:4.04};
const cameraKeys=[
 {time:1,position:[2.0,2.45,10.5],target:[.10,1.12,.22],width:2.95,cut:true},
 {time:3.35,position:[1.70,2.36,10.4],target:[.10,1.13,.20],width:2.70,ease:'smooth'},
 {time:3.4,position:[2.4,2.60,11],target:[-.47,.82,.23],width:3.12,cut:true},
 {time:4.96,position:[1.65,2.54,11],target:[-.80,.85,.23],width:2.95,ease:'smooth'},
 {time:5.05,position:[2.7,2.65,11.1],target:[-.02,.78,.20],width:4.04,cut:true},
 {time:8.65,position:[1.40,2.78,11.1],target:[-.02,.87,.20],width:4.00,ease:'smoother'},
 {time:8.7,position:[1.1,2.7,10],target:[.63,1.16,.20],width:2.40,cut:true},
 {time:10,position:[.6,2.62,10],target:[.61,1.25,.20],width:2.25,ease:'smooth'}
];
let cameraMode='directed';
window.formaNarrativeCamera=mode=>{if(!['directed','fixed'].includes(mode))throw RangeError('camera mode');cameraMode=mode;};
function shot(frame,render=true){
 const beat=plan.at(frame),t=frame/fps,walk=sideStepTrack(t),arm=.36-walk.bodyX;
 const effort=reachAt(t),{angle,omega}=dynamics[frame],force=forceAt(t);
 board.rotation.z=angle;board.updateMatrixWorld(true);
 const hand=board.localToWorld(p(-arm,.155,.245)),loadPoint=board.localToWorld(p(.80,.385,0));load.position.copy(loadPoint);load.rotation.z=angle;
 actor.group.position.set(-arm-.20,.05,.61);actor.group.updateMatrixWorld(true);
 const local=actor.group.worldToLocal(hand.clone());
 const footTargets=Object.fromEntries(Object.entries(walk.feet).map(([key,foot])=>{
  const relative=p(foot.x-walk.bodyX,foot.lift,0).applyAxisAngle(p(0,1,0),-actor.group.rotation.y);
  return [key,{offset:relative,planted:foot.planted}];
 }));
 const crouch=.05+.11*effort+.08*(angle/.21)+walk.crouch;
 const pose=poseAt({crouch,reach:effort,target:local,lean:.085*effort,elbowPole:p(-.75,.8,-.6),freeArmSwing:.29*effort,approachLift:.3,headPitch:-.12*effort,footTargets,walkSwing:walk.walkSwing});actor.apply(pose);
 arrow.visible=force>.15;arrow.position.copy(hand).add(p(.11,.32+(1-force)*.11,.14));
 const cam=cameraMode==='fixed'?cameraBase:sampleStoryCamera(cameraBase,cameraKeys,t);
 const width=cam.width,vertical=width/(432/768);
 camera.left=-width/2;camera.right=width/2;camera.top=vertical/2;camera.bottom=-vertical/2;
 camera.position.fromArray(cam.position);camera.lookAt(...cam.target);camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
 actor.group.updateMatrixWorld(true);
 const minClearance=minimumBoxClearance(T,actor.group,board,[
  {center:[0,0,0],half:[1.76,.065,.30]},
  ...[-.36,-1.40].map(x=>({center:[x,.085,0],half:[.10,.02,.30]}))
 ]);
 if(render)renderer.render(scene,camera);
 const error=effort>.999?actor.group.localToWorld(pose.arms.N.end.clone()).distanceTo(hand):null;
 const feet=Object.fromEntries(Object.entries(pose.legs).map(([key,leg])=>[key,{position:actor.group.localToWorld(leg.sole.clone()).toArray(),planted:leg.planted}]));
 const shotId=t<1?'establish':t<3.4?'near':t<5.05?'walk':t<8.7?'far':'result';
 const anchors={actor:actor.group.localToWorld(pose.shoulder.clone()),hand:hand.clone(),load:load.position.clone(),pivot:p(0,pivotY,0),support:p(1.31,pivotY-.105,0),N:p(...feet.N.position),F:p(...feet.F.position)};
 const screen=Object.fromEntries(Object.entries(anchors).map(([key,v])=>[key,v.clone().project(camera).toArray()]));
 return {frame,beat:beat.id,cameraEvidence:{shotId,position:cam.position,target:cam.target,width,screen},angle,omega,force,body:actor.group.position.toArray(),feet,lift:load.position.y,reach:effort,error,minClearance,short,long,png:render?renderer.domElement.toDataURL('image/png'):null};
}
// An alternative visual interpretation uses the identical pose, contact and
// torque data. This is optional, not a workflow-wide default.
const styleController=createVisualProfileController(T,{scene,look,materials:{soil,turf,stone,wood,steel,gold,topsoil,cradleMat},figures:[actor]});
window.formaNarrativeStyle=style=>style==='original'?styleController.reset():styleController.apply(style==='diagram'?{
 background:'#23354b',texture:false,figureStyle:'flat',environmentIntensity:.15,
 materials:{soil:{color:'#536478',roughness:1,metalness:0},topsoil:{color:'#34475c'},turf:{color:'#7fa5a4'},stone:{color:'#c0ced2',roughness:.8,metalness:0},wood:{color:'#edae63',roughness:.78},steel:{color:'#8cacc7',roughness:.75,metalness:0},gold:{color:'#f6ca63'},cradleMat:{color:'#e0ab6a'}},
 lights:{key:{color:'#edf5ff',intensity:2.0},fill:{color:'#b7d9ff',intensity:.95},rim:{color:'#fff0c1',intensity:.5}}
}:style);
window.formaNarrativeFrame=shot;window.formaNarrativePlan={fps,duration,findings:plan.findings};
shot(0);
