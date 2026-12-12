/** Pure spatial rehearsal, deterministic for arbitrary timeline seeks. */
export function createPublicSignMotion(THREE) {
const {Vector3:V,Quaternion:Q}=THREE;
const p=(x=0,y=0,z=0)=>new V(x,y,z);
const Y=p(0,1,0);
const clamp=x=>Math.max(0,Math.min(1,x));
const sm=x=>{x=clamp(x);return x*x*(3-2*x);};
const ramp=(t,a,b)=>sm((t-a)/(b-a));
const mix=(a,b,u)=>a+(b-a)*u;
const radians=a=>Math.PI*a/180;
const yaw=a=>new Q().setFromAxisAngle(Y,a);
const local=(x,y,z,a)=>p(x,y,z).applyQuaternion(yaw(a));
const add=(a,b)=>a.clone().add(b);
const target=p(-.278,1.064,.49);
const beats= {stop:2.48,reach:2.75,grip:3.39,lift:3.53,lookBack:4.28,turn:4.41,duration:6.74};
const feet={
 N:[[-.108,-1.64,0],[0,.46,-.108,-1.07,0],[.91,1.36,-.108,-.51,0],[1.81,2.28,-.108,.01,0],
   [5.13,5.80,.045,-.114,-151]],
 F:[[.108,-1.44,0],[.46,.91,.108,-.80,0],[1.36,1.81,.108,-.24,0],[2.28,2.55,.108,.115,0],
   [4.48,5.13,-.163,.166,-86],[5.80,6.35,-.183,.041,-154]]
};
function footAt(t,steps){
 let [x,z,a]=steps[0];
 for(const [start,end,nx,nz,na] of steps.slice(1)){
   if(t<=start)break;
   if(t<end){
    let u=clamp((t-start)/(end-start)),w=sm(u),s=Math.sin(u*Math.PI)**2;
    // One swing passes around, not through, the stance ankle.
    const arc=na===-86?.105*s:na===-151?-.057*s:0;
    const pitch=.17*Math.sin(2*Math.PI*u)*s;
    return {sole:p(mix(x,nx,w),.073*s,mix(z,nz,w)+arc),az:radians(mix(a,na,w)),pitch,planted:false};
   } x=nx;z=nz;a=na;
 }
 return {sole:p(x,0,z),az:radians(a),pitch:0,planted:true};
}
const HIPS=.112,UPPER=.425,LOWER=.419,ARM1=.262,ARM2=.251;
// Plane is projected in world coordinates, independent of camera.
function limb(from,goal,a,b,pole){
 const delta=goal.clone().sub(from),distance=delta.length();
 if(!(distance>Math.abs(a-b)+.00001&&distance<a+b-.000001))
   throw new RangeError('Unreachable anchor: '+distance.toFixed(4)+' / '+(a+b));
 const dir=delta.divideScalar(distance);
 const n=pole.clone().addScaledVector(dir,-pole.dot(dir));
 if(n.lengthSq()<1e-7)throw new Error('Bend pole is parallel to chain');
 n.normalize();
 const along=(a*a-b*b+distance*distance)/(2*distance),depth=Math.sqrt(Math.max(0,a*a-along*along));
 return {joint:from.clone().addScaledVector(dir,along).addScaledVector(n,depth),bend:n,from,end:goal,lengths:[a,b]};
}
function rootWalk(t){
 const u=clamp(t/2.50);
 // Constant middle pace with soft acceleration and braking over the first/last 18%.
 return -1.522+1.569*(u<.18 ? (u*u/.36)/.82 : u>.82 ? 1-((1-u)**2/.36)/.82 : (u-.09)/.82);
}
function sampleCarry(input){
 if(!Number.isFinite(input))throw new Error('Expected finite seconds');
 const t=Math.max(0,Math.min(beats.duration,input)),walking=ramp(t,0,.27)*(1-ramp(t,2.08,2.52));
 const turn=radians(-151)*ramp(t,4.43,6.14),chestYaw=radians(-154)*ramp(t,4.34,5.91),headYaw=radians(-160)*ramp(t,4.18,5.70);
 const grasp=t>=beats.grip;
 const reach=ramp(t,beats.reach,beats.grip);
 const lift=ramp(t,beats.lift,4.23);
 const lean=.055*reach*(1-lift);
 const x=.022*walking*Math.sin((t-.12)*Math.PI/.45)-.044*ramp(t,4.23,4.54)-.123*ramp(t,4.72,5.22)+.046*ramp(t,5.42,5.94)-.022*ramp(t,5.96,6.32);
 const z=rootWalk(t)+.046*ramp(t,4.54,5.08)-.094*ramp(t,5.34,6.16);
 const legs={};let hipY=.916-.011*lean/.055+.014*walking*Math.cos(t*Math.PI/.225);
 const tracks=Object.fromEntries(Object.entries(feet).map(([k,v])=>[k,footAt(t,v)]));
 for(const [s,k] of [['N',-1],['F',1]]){
  const tr=tracks[s],hip=add(p(x,0,z),local(k*HIPS,0,0,turn));
  const a=add(tr.sole,local(0,.085,-.034,tr.az));
  const horizontal=Math.hypot(a.x-hip.x,a.z-hip.z);
  const bound=Math.sqrt((UPPER+LOWER-.011)**2-horizontal**2);
  if(!Number.isFinite(bound))throw Error('Foot is too far from pelvis');
  hipY=Math.min(hipY,a.y+bound);
 }
 const root=p(x,hipY,z);
 for(const [s,k] of [['N',-1],['F',1]]){
  const tr=tracks[s],hip=add(root,local(k*HIPS,0,0,turn));
  const ankle=add(tr.sole,local(0,.085,-.034,tr.az));
  const delta=radians(s==='N'?11:-9);
  const bend=local(0,0,1,tr.az+delta);
  const l=limb(hip,ankle,UPPER,LOWER,bend);
  legs[s]={...l,pole:bend,sole:tr.sole,heading:tr.az,pitch:tr.pitch,planted:tr.planted};
 }
 const shoulder=add(root,local(0,.48,lean,chestYaw));
 const neck=add(shoulder,local(0,.037,.008,chestYaw));
 const head=add(neck,local(0,.142,.032+lean*.14,headYaw));
 const arms={};const carry=add(shoulder,local(-.245,-.255,.295,chestYaw));
 const omega=Math.sin(Math.PI*(t/.45-.15))*walking;
 for(const [s,k] of [['N',-1],['F',1]]){
  const start=add(shoulder,local(k*.174,-.012,0,chestYaw));
  // Natural swing is FK. The unloaded arm never solves against a free-floating wrist.
  const upperAngle=k*omega*.39-.145*lean/.055;
  const lowerAngle=upperAngle+.16+.11*walking;
  const dir=a=>local(k*.078,-Math.cos(a),Math.sin(a),chestYaw).normalize();
  const e=add(start,dir(upperAngle).multiplyScalar(ARM1));
  const w=add(e,dir(lowerAngle).multiplyScalar(ARM2));
  if(s==='F'){
    arms[s]={from:start,joint:e,end:w,lengths:[ARM1,ARM2],bow:.008+walking*.012};continue;
  }
  const wrist=grasp?target.clone().lerp(carry,lift):w.clone().lerp(target,reach);
  const pole=local(-.77,-.25,-.39,chestYaw);
  const l=limb(start,wrist,ARM1,ARM2,pole);
  arms[s]={...l,pole,bow:.012+.038*reach*(1-reach)*4+.018*lift*(1-lift)*4};
 }
 return {t,root,shoulder,neck,head,headYaw,turn,chestYaw,legs,arms,grasp,
         carton:grasp?arms.N.end.clone():target.clone(),cartonYaw:chestYaw*lift,stage: t<2.48?'走近':t<2.75?'停稳':t<3.39?'伸手':t<4.4?'拿起':'转身'};
}

return Object.freeze({sampleCarry, solveTwoBone:limb, beats});
}
