/**
 * Deterministic, opt-in stage translation dynamics and collider/contact audit.
 * No frame-to-frame renderer state participates. Coordinates use the Three.js
 * stage's Y-up convention; object transforms use XYZ Euler angles in degrees.
 * This small solver uses exact box/sphere proxies, NOT mesh intersections,
 * articulated character collision, torque or continuous collision detection.
 */
import {stagePose} from "./skeletal-motion/actor-motion.mjs";

export type PhysicsVector=[number,number,number];
export type StoryPhysicsConfig={
 mode:"static"|"kinematic"|"dynamic";
 collider?:{kind:"box";size:PhysicsVector;center:PhysicsVector};
 mass?:number;restitution?:number;friction?:number;velocity?:PhysicsVector;
};
export type StoryContactConstraint={
 target_id:string;start:number;end:number;anchor:PhysicsVector;target_anchor:PhysicsVector;
 target_joint?:"leftHand"|"rightHand"|"leftFoot"|"rightFoot";
};
type BodyDefinition={id:string;kind:string;physics?:StoryPhysicsConfig|null;contact?:StoryContactConstraint|null};
type Pose={id:string;kind:string;gesture?:"idle"|"walk"|"wave"|"reach";position:PhysicsVector;rotation:PhysicsVector;scale:PhysicsVector};
type State={position:PhysicsVector;velocity:PhysicsVector};
type Definitions={duration:number;objects:BodyDefinition[]};
type Sampler<T extends Pose>=(at:number)=>T[];
export type StoryStagePenetration={a:string;b:string;depth:number;approximate:boolean};
export type StoryStageContactError={object_id:string;target_id:string;error:number};
export type StoryStageUnsupported={object_id:string;reason:string};
export type StoryStagePhysicsDiagnostics={
 penetrations:StoryStagePenetration[];
 contacts:StoryStageContactError[];
 unsupported:StoryStageUnsupported[];
};
type Axes=[PhysicsVector,PhysicsVector,PhysicsVector];
type Box={kind:"box";center:PhysicsVector;axes:Axes;half:PhysicsVector;min:PhysicsVector;max:PhysicsVector;approximate:boolean};
type Sphere={kind:"sphere";center:PhysicsVector;radius:number;min:PhysicsVector;max:PhysicsVector;approximate:boolean};
type Shape=Box|Sphere;
type Hit={normal:PhysicsVector;depth:number};
const DT=1/120, GRAVITY=9.81, TOL=1e-5, ITERATIONS=6, CHECKPOINT=30;
const v=(x=0,y=0,z=0):PhysicsVector=>[x,y,z];
const add=(a:PhysicsVector,b:PhysicsVector):PhysicsVector=>[a[0]+b[0],a[1]+b[1],a[2]+b[2]];
const sub=(a:PhysicsVector,b:PhysicsVector):PhysicsVector=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const mul=(a:PhysicsVector,k:number):PhysicsVector=>[a[0]*k,a[1]*k,a[2]*k];
const component=(a:PhysicsVector,b:PhysicsVector):PhysicsVector=>[a[0]*b[0],a[1]*b[1],a[2]*b[2]];
const dot=(a:PhysicsVector,b:PhysicsVector)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a:PhysicsVector,b:PhysicsVector):PhysicsVector=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const length=(a:PhysicsVector)=>Math.hypot(...a);
const unit=(a:PhysicsVector):PhysicsVector=>mul(a,1/length(a));
const indices=[0,1,2] as const;
const copy=(p:PhysicsVector):PhysicsVector=>[...p];
const clamp=(x:number,lo:number,hi:number)=>Math.min(hi,Math.max(lo,x));
function axesFor(rotation:PhysicsVector):Axes {
 // Columns of Three.js Euler XYZ rotation matrix (R_x R_y R_z).
 const [x,y,z]=mul(rotation,Math.PI/180);
 const a=Math.cos(x),b=Math.sin(x),c=Math.cos(y),d=Math.sin(y),e=Math.cos(z),f=Math.sin(z);
 return [[c*e,a*f+b*e*d,b*f-a*e*d],[-c*f,a*e-b*f*d,b*e+a*f*d],[d,-b*c,a*c]];
}
function localOffset(pose:Pose,local:PhysicsVector):PhysicsVector {
 const axes=axesFor(pose.rotation),scaled=component(local,pose.scale);
 return add(add(mul(axes[0],scaled[0]),mul(axes[1],scaled[1])),mul(axes[2],scaled[2]));
}
const worldAnchor=(p:Pose,local:PhysicsVector)=>add(p.position,localOffset(p,local));
// Same shared skeletal-motion sample as the built-in actor viewport. The offset
// is in actor-root local coordinates, relative to the animated joint centre.
function targetAnchor(parent:Pose,contact:StoryContactConstraint,at:number):PhysicsVector{
 const joint=contact.target_joint;
 if(!joint)return worldAnchor(parent,contact.target_anchor);
 if(parent.kind!=="actor")throw Error("骨骼接触目标须为内置演员");
 const point=stagePose(parent.gesture??"idle",at).joints[joint] as PhysicsVector;
 return worldAnchor(parent,add(point,contact.target_anchor));
}
function shapeFor(pose:Pose,def:BodyDefinition):Shape|null{
 const custom=def.physics?.collider;
 if(!custom&&(pose.kind==="model"||pose.kind==="actor"))return null;
 const center=worldAnchor(pose,custom?.center??v(0,.5,0));
 if(!custom&&pose.kind==="sphere"&&Math.abs(pose.scale[0]-pose.scale[1])<1e-9&&Math.abs(pose.scale[0]-pose.scale[2])<1e-9){
  const radius=pose.scale[0]*.5,r=v(radius,radius,radius);
  return {kind:"sphere",center,radius,min:sub(center,r),max:add(center,r),approximate:false};
 }
 const axes=axesFor(pose.rotation),half=mul(component(custom?.size??v(1,1,1),pose.scale),.5);
 const extent=v(...indices.map(i=>Math.abs(axes[0][i])*half[0]+Math.abs(axes[1][i])*half[1]+Math.abs(axes[2][i])*half[2]) as PhysicsVector);
 return {kind:"box",center,axes,half,min:sub(center,extent),max:add(center,extent),approximate:!!custom||pose.kind!=="box"};
}
function radiusOn(box:Box,axis:PhysicsVector){return indices.reduce<number>((s,i)=>s+Math.abs(dot(box.axes[i],axis))*box.half[i],0);}
function boxBox(a:Box,b:Box):Hit|null {
 const candidates=[...a.axes,...b.axes,...a.axes.flatMap(x=>b.axes.map(y=>cross(x,y)))];
 const delta=sub(a.center,b.center);let best=Infinity,normal=v();
 for(const raw of candidates){
  if(length(raw)<1e-8)continue;
  const axis=unit(raw),d=dot(delta,axis),overlap=radiusOn(a,axis)+radiusOn(b,axis)-Math.abs(d);
  if(overlap<=0)return null;
  if(overlap<best){best=overlap;normal=mul(axis,d<0?-1:1);}
 }
 return {depth:best,normal};
}
function sphereSphere(a:Sphere,b:Sphere):Hit|null{
 const delta=sub(a.center,b.center),d=length(delta),depth=a.radius+b.radius-d;
 return depth>0?{depth,normal:d>1e-9?mul(delta,1/d):v(1,0,0)}:null;
}
function sphereBox(a:Sphere,b:Box):Hit|null{
 const delta=sub(a.center,b.center);
 const local=v(dot(delta,b.axes[0]),dot(delta,b.axes[1]),dot(delta,b.axes[2]));
 let closest=copy(b.center);
 for(const i of indices)closest=add(closest,mul(b.axes[i],clamp(local[i],-b.half[i],b.half[i])));
 const diff=sub(a.center,closest),d=length(diff);
 if(d>1e-9)return a.radius>d?{depth:a.radius-d,normal:mul(diff,1/d)}:null;
 // Sphere centre inside box: exit through nearest face, even in containment.
 let face:0|1|2=0;
 for(const i of indices)if(b.half[i]-Math.abs(local[i])<b.half[face]-Math.abs(local[face]))face=i;
 return {depth:a.radius+b.half[face]-Math.abs(local[face]),normal:mul(b.axes[face],local[face]<0?-1:1)};
}
function intersection(a:Shape,b:Shape):Hit|null{
 if(a.min[0]>=b.max[0]||b.min[0]>=a.max[0]||a.min[1]>=b.max[1]||b.min[1]>=a.max[1]||a.min[2]>=b.max[2]||b.min[2]>=a.max[2])return null;
 if(a.kind==="box"&&b.kind==="box")return boxBox(a,b);
 if(a.kind==="sphere"&&b.kind==="sphere")return sphereSphere(a,b);
 if(a.kind==="sphere"&&b.kind==="box")return sphereBox(a,b);
 const hit=sphereBox(b as Sphere,a as Box);return hit&&{depth:hit.depth,normal:mul(hit.normal,-1)};
}
const active=(def:BodyDefinition,at:number)=>def.contact&&at>=def.contact.start&&at<=def.contact.end?def.contact:null;
/** Acyclic constraints are validated by the stage schema. Apply parents before
 * children, once per frame. Updating a child to satisfy a pin never mutates
 * authored keys or the target body. Anchor coordinates are model-local. */
function applyContacts(poses:Map<string,Pose>,defs:BodyDefinition[],at:number){
 const map=new Map(defs.map(d=>[d.id,d])),resolved=new Set<string>();
 function resolve(id:string){
  if(resolved.has(id))return;
  resolved.add(id);
  const def=map.get(id),child=poses.get(id),contact=def&&active(def,at);
  if(!contact||!child)return;
  const parent=poses.get(contact.target_id);if(!parent)return;
  resolve(contact.target_id);
  child.position=sub(targetAnchor(parent,contact,at),localOffset(child,contact.anchor));
 }
 for(const def of defs)resolve(def.id);
}
const cloneStates=(states:Map<string,State>)=>new Map([...states].map(([id,s])=>[id,{position:copy(s.position),velocity:copy(s.velocity)}]));
type DynamicCache={signature:string;checkpoints:Map<number,Map<string,State>>;lastStep:number;lastState:Map<string,State>};
const caches=new WeakMap<Definitions,DynamicCache>();
function makeCache(definition:Definitions,signature:string,sample:Sampler<Pose>):DynamicCache{
 const poses=new Map(sample(0).map(p=>[p.id,p]));applyContacts(poses,definition.objects,0);
 const states=new Map<string,State>();
 for(const d of definition.objects)if(d.physics?.mode==="dynamic"){
  const pose=poses.get(d.id)!;
  states.set(d.id,{position:copy(pose.position),velocity:copy(d.physics.velocity??v())});
 }
 return {signature,checkpoints:new Map([[0,cloneStates(states)]]),lastStep:0,lastState:states};
}
type SimBody={id:string;def:BodyDefinition;pose:Pose;shape:Shape|null;velocity:PhysicsVector;invMass:number};
function kinematicVelocity(def:BodyDefinition,pose:Pose,previous:Map<string,Pose>,at:number,dt:number):PhysicsVector{
 const old=previous.get(def.id)??pose,contact=active(def,at);
 // Do not convert a deliberate anchor snap at pin activation into momentum.
 const parent=contact?previous.get(contact.target_id):undefined;
 const oldPosition=parent&&contact?sub(targetAnchor(parent,contact,at-dt),localOffset(old,contact.anchor)):old.position;
 return mul(sub(pose.position,oldPosition),1/dt);
}
function bodyAt(def:BodyDefinition,poses:Map<string,Pose>,previous:Map<string,Pose>,states:Map<string,State>,at:number,dt:number):SimBody{
 const pose=poses.get(def.id)!,state=states.get(def.id);
 const pinned=!!active(def,at);
 const invMass=state&&!pinned?1/(def.physics?.mass??1):0;
 const velocity=invMass?copy(state!.velocity):kinematicVelocity(def,pose,previous,at,dt);
 return {id:def.id,def,pose,shape:shapeFor(pose,def),velocity,invMass};
}
function translate(body:SimBody,delta:PhysicsVector){
 body.pose.position=add(body.pose.position,delta);
 body.shape=shapeFor(body.pose,body.def);
}
/** Contact response along the separating normal. Dynamic rotation is fixed,
 * and friction is translational Coulomb friction (no angular impulse). */
function impact(a:SimBody,b:SimBody|null,hit:Hit){
 const ia=a.invMass,ib=b?.invMass??0,sum=ia+ib;if(!sum)return;
 const n=hit.normal,correction=Math.max(hit.depth-TOL,0);
 if(ia&&correction>0)translate(a,mul(n,correction*ia/sum));
 if(b&&ib&&correction>0)translate(b,mul(n,-correction*ib/sum));
 const vRel=sub(a.velocity,b?.velocity??v()),speed=dot(vRel,n);
 if(speed>=0)return;
 const bounce=Math.abs(speed)<.3?0:Math.min(a.def.physics?.restitution??.15,b?.def.physics?.restitution??.15);
 const normalImpulse=-(1+bounce)*speed/sum;
 a.velocity=add(a.velocity,mul(n,ia*normalImpulse));
 if(b)b.velocity=sub(b.velocity,mul(n,ib*normalImpulse));
 const tangent=sub(vRel,mul(n,speed)),tanSpeed=length(tangent);
 if(tanSpeed<1e-9)return;
 const friction=Math.sqrt((a.def.physics?.friction??.6)*(b?.def.physics?.friction??.6));
 const magnitude=Math.min(tanSpeed/sum,normalImpulse*friction),impulse=mul(tangent,-magnitude/tanSpeed);
 a.velocity=add(a.velocity,mul(impulse,ia));
 if(b)b.velocity=sub(b.velocity,mul(impulse,ib));
}
function advanceDiscrete(defs:BodyDefinition[],states:Map<string,State>,from:number,to:number,sample:Sampler<Pose>){
 const dt=to-from;if(dt<1e-10)return;
 const previous=new Map(sample(from).map(p=>[p.id,p])),poses=new Map(sample(to).map(p=>[p.id,p]));
 for(const [id,s] of states)previous.get(id)!.position=copy(s.position);
 applyContacts(previous,defs,from);
 for(const def of defs){
  const s=states.get(def.id);if(!s)continue;
  const pose=poses.get(def.id)!;
  // During a pin the kinematic target determines position/velocity. Upon
  // release the dynamic body inherits the immediately previous pin velocity.
  if(active(def,to)){pose.position=copy(s.position);continue;}
  s.velocity=add(s.velocity,v(0,-GRAVITY*dt,0));
  pose.position=add(s.position,mul(s.velocity,dt));
 }
 applyContacts(poses,defs,to);
 const bodies=defs.map(d=>bodyAt(d,poses,previous,states,to,dt));
 const byId=new Map(defs.map(d=>[d.id,d]));
 const connected=(id:string)=>{
  let root=id,contact=active(byId.get(root)!,to);
  while(contact){root=contact.target_id;contact=active(byId.get(root)!,to);}
  return root;
 };
 const contactGroups=new Map(defs.map(d=>[d.id,connected(d.id)]));
 for(let k=0;k<ITERATIONS;k++){
  for(const a of bodies)if(a.invMass&&a.shape&&a.shape.min[1]<0)impact(a,null,{normal:v(0,1,0),depth:-a.shape.min[1]});
  for(let i=0;i<bodies.length;i++)for(let j=i+1;j<bodies.length;j++){
   const a=bodies[i]!,b=bodies[j]!;
   if(!(a.invMass||b.invMass)||!a.shape||!b.shape||contactGroups.get(a.id)===contactGroups.get(b.id))continue;
   const hit=intersection(a.shape,b.shape);if(hit)impact(a,b,hit);
  }
  // A dynamic parent can move after collision correction. Its pinned child
  // remains anchored. Recompute proxy and kinematic point velocity each pass.
  applyContacts(poses,defs,to);
  for(const b of bodies)if(active(b.def,to)){
   b.shape=shapeFor(b.pose,b.def);
   b.velocity=kinematicVelocity(b.def,b.pose,previous,to,dt);
  }
 }
 for(const b of bodies){
  const state=states.get(b.id);if(state){state.position=copy(b.pose.position);state.velocity=copy(b.velocity);}
 }
}
// Deterministic bounded microsteps: preserve 120 Hz checkpoint timing while
// limiting travel relative to the smallest supported collider. This is not
// swept mesh CCD; the cap deliberately bounds cost on dense/fast stages.
const MAX_MICROSTEPS=32;
function advance(defs:BodyDefinition[],states:Map<string,State>,from:number,to:number,sample:Sampler<Pose>){
 const dt=to-from;if(dt<1e-10)return;
 const before=new Map(sample(from).map(p=>[p.id,p])),after=new Map(sample(to).map(p=>[p.id,p]));
 for(const [id,state] of states)before.get(id)!.position=copy(state.position);
 applyContacts(before,defs,from);applyContacts(after,defs,to);
 let minFeature=Infinity,maxDynamic=0,maxOther=0;
 for(const def of defs){
  const a=before.get(def.id)!,b=after.get(def.id)!,shape=shapeFor(a,def),nextShape=shapeFor(b,def);
  if(!shape||!nextShape)continue;
  // Local minimum half extent, not the broadened rotated AABB dimension.
  const half=(s:Shape)=>s.kind==="sphere"?s.radius:Math.min(...s.half);
  minFeature=Math.min(minFeature,half(shape),half(nextShape));
  const dyn=states.get(def.id);
  if(dyn&&!active(def,from)&&!active(def,to)){
   maxDynamic=Math.max(maxDynamic,length(dyn.velocity)*dt+GRAVITY*dt*dt);
  }else{
   const radius=length(sub(shape.max,shape.min))*.5;
   const turn=length(sub(a.rotation,b.rotation))*Math.PI/180;
   maxOther=Math.max(maxOther,length(sub(shape.center,nextShape.center))+radius*turn);
  }
 }
 const budget=Number.isFinite(minFeature)?Math.max(.0001,minFeature*.7):Infinity;
 // Two dynamics approaching each other can close twice the maximum individual travel.
 const subdivisions=Math.max(1,Math.min(MAX_MICROSTEPS,Math.ceil((2*maxDynamic+maxOther)/budget)));
 // Respect explicitly authored pin start/end boundaries between 120Hz ticks.
 const times=[...new Set([...Array.from({length:subdivisions-1},(_,i)=>from+(i+1)*dt/subdivisions),
  ...defs.flatMap(d=>d.contact?[d.contact.start,d.contact.end].filter(x=>x>from+1e-10&&x<to-1e-10):[]),to])].sort((a,b)=>a-b);
 let previous=from;for(const end of times){advanceDiscrete(defs,states,previous,end,sample);previous=end;}
}
function simulatedState(definition:Definitions,defs:BodyDefinition[],at:number,sample:Sampler<Pose>){
 // Scene edits usually replace the object, but callers can also mutate in
 // place. Detect both: don't replay an earlier version's cached simulation.
 const signature=JSON.stringify([definition.duration,definition.objects]);
 let cache=caches.get(definition);
 if(!cache||cache.signature!==signature){cache=makeCache(definition,signature,sample);caches.set(definition,cache);}
 const target=Math.floor(at/DT+1e-9);
 let step:number,states:Map<string,State>;
 if(cache.lastStep<=target){step=cache.lastStep;states=cloneStates(cache.lastState);}
 else{
  step=Math.floor(target/CHECKPOINT)*CHECKPOINT;
  while(!cache.checkpoints.has(step))step-=CHECKPOINT;
  states=cloneStates(cache.checkpoints.get(step)!);
 }
 for(;step<target;step++){
  advance(defs,states,step*DT,(step+1)*DT,sample);
  if((step+1)%CHECKPOINT===0)cache.checkpoints.set(step+1,cloneStates(states));
 }
 cache.lastStep=step;cache.lastState=cloneStates(states);
 if(at>step*DT+1e-10)advance(defs,states,step*DT,at,sample);
 return states;
}
/** The only integration point: old authored scenes return the same objects;
 * opt-in dynamic bodies and pins affect the evaluated pose only. */
export function evaluateStoryPhysics<T extends Pose>(definition:Definitions,at:number,sample:Sampler<T>):{objects:T[];diagnostics:StoryStagePhysicsDiagnostics}{
 const defs=[...definition.objects].sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 const objects=sample(at),poses=new Map(objects.map(p=>[p.id,p as Pose]));
 if(defs.some(d=>d.physics?.mode==="dynamic")){
  const states=simulatedState(definition,defs,at,sample);
  for(const [id,s] of states)poses.get(id)!.position=copy(s.position);
 }
 applyContacts(poses,defs,at);
 const diagnostics:StoryStagePhysicsDiagnostics={penetrations:[],contacts:[],unsupported:[]};
 const supported: {id:string;shape:Shape}[]=[];
 for(const d of defs){
  const pose=poses.get(d.id)!,shape=shapeFor(pose,d);
  if(shape){
   supported.push({id:d.id,shape});
   const depth=-shape.min[1];
   if(depth>TOL*2)diagnostics.penetrations.push({a:d.id,b:"$floor",depth,approximate:shape.approximate});
  }else diagnostics.unsupported.push({object_id:d.id,reason:"角色或导入模型未指定盒形代理；不代表没有穿模。"});
  const contact=active(d,at);
  if(contact){
   const parent=poses.get(contact.target_id)!;
   diagnostics.contacts.push({object_id:d.id,target_id:parent.id,error:length(sub(worldAnchor(pose,contact.anchor),targetAnchor(parent,contact,at)))});
  }
 }
 for(let i=0;i<supported.length;i++)for(let j=i+1;j<supported.length;j++){
  const a=supported[i]!,b=supported[j]!,hit=intersection(a.shape,b.shape);
  if(hit&&hit.depth>TOL*2)diagnostics.penetrations.push({a:a.id,b:b.id,depth:hit.depth,approximate:a.shape.approximate||b.shape.approximate});
 }
 return {objects,diagnostics};
}
