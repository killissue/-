import {drawJointChain} from './joints.mjs';

const dist=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const ang=(a,b)=>Math.atan2(b[1]-a[1],b[0]-a[0]);
const rot=(o,x,y,a)=>[o[0]+x*Math.cos(a)-y*Math.sin(a),o[1]+x*Math.sin(a)+y*Math.cos(a)];
const A={
 L:{leg:[[0,0],[-4,32.5],[-8,65]],arm:[[-4,-46],[-12.5,-19],[-21,8]]},
 R:{leg:[[0,0],[4,32.5],[8,65]],arm:[[-4,-46],[4.5,-19],[13,8]]}
};
const trunk=['neck','spine-pelvis','spine-waist','spine-chest','spine-belt'];
function solve(start,wanted,l1,l2,pole){
 const d0=dist(start,wanted), phi=ang(start,wanted), d=Math.max(Math.abs(l1-l2)+.0001,Math.min(d0,l1+l2-.0001));
 const delta=Math.acos(Math.max(-1,Math.min(1,(d*d+l1*l1-l2*l2)/(2*d*l1))))*pole;
 return {joint:rot(start,l1,0,phi+delta),end:rot(start,d,0,phi),reachError:Math.abs(d0-d)};
}
// Sole reference vertices are from the unmodified standing SVG shin paths.
const soleRest=Object.freeze({L:Object.freeze([-8.98,72.94]),R:Object.freeze([8.98,72.94])});
const profileSoles=Object.freeze({L:Object.freeze([-6.48,70.19]),R:Object.freeze([5.18,73.19])});
function solvePlantedLeg(side,hip,l1,l2,b,c){
 const anchor=profileSoles[side],ref=soleRest[side],offset=[ref[0]-c[0],ref[1]-c[1]];
 let ankle=[anchor[0]-offset[0],anchor[1]-offset[1]];
 let solved,sole;
 for(let i=0;i<48;i++){
  solved=solve(hip,ankle,l1,l2,-1);
  const rotZ=ang(solved.joint,solved.end)-ang(b,c);
  sole=rot(solved.end,...offset,rotZ);
  const ex=anchor[0]-sole[0],ey=anchor[1]-sole[1];
  if(Math.hypot(ex,ey)<1e-9)break;
  ankle=[ankle[0]+.72*ex,ankle[1]+.72*ey];
 }
 return {...solved,sole,intended:anchor};
}
const isPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
export function solvePose(p,{stance='legacy',farHandTarget,nearHandTarget}={}){
 if(stance!=='legacy'&&stance!=='profile')throw new RangeError('Unknown public figure stance: '+stance);
 const profile=stance==='profile';
 const legs={};
 const handTargets={L:farHandTarget,R:nearHandTarget};
 for(const side of ['L','R'])if(handTargets[side]!==undefined&&(!profile||!isPoint(handTargets[side])))
  throw new RangeError('Expected a finite local hand target for profile stance: '+side);
 const handContacts={};
 const body=[8.6*p.weight,1.7+4*p.guard+1.5*Math.abs(p.weight)], tilt=.23*p.lean+.18*p.weight-.10*p.guard, seg=[], contact=[], joints=[], limbs={};
 const add=(id,a,b,q)=>seg.push({id,a,b,q});
 const map=(s,kind)=>{
  const sign=s==='R'?1:-1,{leg,arm}=A[s];
  const [a,b,c]=kind==='leg'?leg:arm, l1=dist(a,b),l2=dist(b,c);
  const lift=s==='R'?p.rightLift:p.leftLift;
  // Side projection: the near sole is the primary support; the far sole
  // is slightly behind and higher in the picture. Both remain fixed.
  const rootHeight=.23+1.66*Math.max(0,Math.min(1,p.guard))+.50*Math.min(1,Math.abs(p.weight));
  const profileHip=[Math.max(-5.8,Math.min(6.4,body[0]))+(sign===1?.68:-.62),rootHeight+(sign===1?.25:-2.75)];
  const start=kind==='leg'?(profile?profileHip:body):rot(body,...a,tilt);
  const end=kind==='leg'?[sign*12,65]:[
    start[0]+(s==='R'?17+30*p.reach-21*p.guard:-17-8*p.leftLift+10*p.guard),
    start[1]+54-45*lift-12*p.guard
  ];
  let solved;
  if(kind==='leg'&&profile){
   solved=solvePlantedLeg(s,start,l1,l2,b,c);
  }else if(kind==='arm'&&handTargets[s]!==undefined){
   const target=handTargets[s];
   solved=solve(start,target,l1,l2,1);
   handContacts[s]={intended:[...target],actual:solved.end,error:dist(target,solved.end)};
  }else if (kind==='arm'&&s==='L'){
   // Inner arm is a supporting gesture rather than a reach target. Author in the
   // body's forward plane: the upper arm stays near the torso and the forearm
   // folds forward about the elbow. Do not select a mirrored IK branch here.
   const support=Math.max(0,Math.min(1,lift));
   const guard=Math.max(0,Math.min(1,p.guard));
   const upper=.12-.19*support+.035*guard;
   const flex=.095+1.44*support+.48*guard;
   const hinge=rot(start,0,l1,upper);
   solved={joint:hinge,end:rot(hinge,0,l2,upper-flex),reachError:0};
  } else solved=solve(start,end,l1,l2,kind==='leg'?(profile||s==='R'?-1:1):1);
  if(kind==='arm')limbs[s]={shoulder:start,elbow:solved.joint,wrist:solved.end};
  const names=kind==='leg'?['thigh','shin']:['upper','forearm'];
  if(kind==='leg'){
   contact.push(profile?{intended:[...solved.intended],actual:solved.sole,error:dist(solved.intended,solved.sole)}:{intended:end,actual:solved.end,error:solved.reachError});
   if(profile)legs[s]={hip:start,knee:solved.joint,ankle:solved.end,sole:solved.sole,support:s==='R'?'primary':'secondary'};
  }
  joints.push({l1,l2,actual1:dist(start,solved.joint),actual2:dist(solved.joint,solved.end)});
  add(kind+s+'-'+names[0],a,start,ang(start,solved.joint)-ang(a,b));
  add(kind+s+'-'+names[1],b,solved.joint,ang(solved.joint,solved.end)-ang(b,c));
 };
 map('L','leg');map('L','arm');
 for(const id of trunk)add(id,[0,0],body,tilt);
 const neck=[0,-55],headBase=rot(body,...neck,tilt);
 add('head',neck,[headBase[0]+2.0*p.gaze,headBase[1]],tilt+.32*p.nod-.23*p.gaze);
 map('R','leg');map('R','arm');
 return {segments:seg,contact,joints,limbs,...(profile?{legs}: {}),...(handContacts.L?{farHandContact:handContacts.L}:{}),...(handContacts.R?{nearHandContact:handContacts.R}:{})};
}
function drawArm(ctx,limb,side){
 const near=side==='R',fill=ctx.createLinearGradient(-22,-51,35,18);
 fill.addColorStop(0,near?'#14a253':'#087941');
 fill.addColorStop(.57,near?'#079646':'#087d40');
 fill.addColorStop(1,near?'#088c43':'#06733b');
 drawJointChain(ctx,limb,{stroke:fill,highlight:near?{
  dx:-1.10,dy:-.33,width:9.9,stroke:'rgba(93,213,137,0.095)'
 }:undefined});
}
// Scene anchors live in the same coordinate space as the figure origin, before a shared camera transform.
export function solveProfileGrips(pose,{x,y,scale,grips,strictGripTolerance}){
 if(![x,y,scale].every(Number.isFinite)||scale<=0||![1,-1].includes(pose.facing))
  throw new RangeError('Profile grips need finite x/y, positive scale and facing ±1');
 const sides=grips&&typeof grips==='object'&&!Array.isArray(grips)?Object.keys(grips):[];
 if(!sides.length||sides.some(side=>!['L','R'].includes(side)||!isPoint(grips[side])))
  throw new RangeError('Expected at least one finite scene grip: L (far), R (near)');
 if(strictGripTolerance!==undefined&&(!Number.isFinite(strictGripTolerance)||strictGripTolerance<0))
  throw new RangeError('Expected a nonnegative grip tolerance in scene units');
 const sx=scale*pose.facing;
 const local=side=>sides.includes(side)?[(grips[side][0]-x)/sx,(grips[side][1]-y)/scale]:undefined;
 const solved=solvePose(pose,{stance:'profile',farHandTarget:local('L'),nearHandTarget:local('R')});
 const gripContacts={};
 for(const side of sides){
  const intended=[...grips[side]],wrist=solved.limbs[side].wrist;
  const actual=[x+wrist[0]*sx,y+wrist[1]*scale],error=dist(actual,intended);
  gripContacts[side]={intended,actual,error};
  if(strictGripTolerance!==undefined&&!(error<=strictGripTolerance))
   throw new RangeError(`Grip ${side} missed its anchor: ${error.toFixed(3)} scene units (limit ${strictGripTolerance})`);
 }
 return {...solved,gripContacts};
}

export function drawFigure(ctx,parts,pose,{x,y,scale,stance='legacy',farHandTarget,grips,strictGripTolerance}){
 if((grips!==undefined&&(stance!=='profile'||farHandTarget!==undefined))||
    (strictGripTolerance!==undefined&&grips===undefined))
  throw new RangeError('Scene grips require profile stance and cannot be mixed with a local target');
 const m=grips===undefined?solvePose(pose,{stance,farHandTarget}):
  solveProfileGrips(pose,{x,y,scale,grips,strictGripTolerance});
 ctx.save();ctx.translate(x,y);ctx.scale(scale*pose.facing,scale);
 for(const z of m.segments){
  if(z.id==='armL-upper'||z.id==='armR-upper'){drawArm(ctx,m.limbs[z.id[3]],z.id[3]);continue;}
  if(z.id==='armL-forearm'||z.id==='armR-forearm')continue;
  const im=parts[z.id];
  if(!im)throw Error('missing sprite '+z.id);
  ctx.save();ctx.translate(...z.b);ctx.rotate(z.q);ctx.translate(-z.a[0],-z.a[1]);
  ctx.drawImage(im,-76,-96,152,184);ctx.restore();
 }
 ctx.restore();
 return m;
}
