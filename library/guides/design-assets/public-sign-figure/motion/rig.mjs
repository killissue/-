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
export function solvePose(p){
 const body=[8.6*p.weight,1.7+4*p.guard+1.5*Math.abs(p.weight)], tilt=.23*p.lean+.18*p.weight-.10*p.guard, seg=[], contact=[], joints=[], limbs={};
 const add=(id,a,b,q)=>seg.push({id,a,b,q});
 const map=(s,kind)=>{
  const sign=s==='R'?1:-1,{leg,arm}=A[s];
  const [a,b,c]=kind==='leg'?leg:arm, l1=dist(a,b),l2=dist(b,c);
  const lift=s==='R'?p.rightLift:p.leftLift;
  const start=kind==='leg'?body:rot(body,...a,tilt);
  const end=kind==='leg'?[sign*12,65]:[
    start[0]+(s==='R'?17+30*p.reach-21*p.guard:-17-8*p.leftLift+10*p.guard),
    start[1]+54-45*lift-12*p.guard
  ];
  let solved;
  if (kind==='arm'&&s==='L'){
   // Inner arm is a supporting gesture rather than a reach target. Author in the
   // body's forward plane: the upper arm stays near the torso and the forearm
   // folds forward about the elbow. Do not select a mirrored IK branch here.
   const support=Math.max(0,Math.min(1,lift));
   const guard=Math.max(0,Math.min(1,p.guard));
   const upper=.12-.19*support+.035*guard;
   const flex=.095+1.44*support+.48*guard;
   const hinge=rot(start,0,l1,upper);
   solved={joint:hinge,end:rot(hinge,0,l2,upper-flex),reachError:0};
  } else solved=solve(start,end,l1,l2,kind==='leg'?(s==='R'?-1:1):1);
  if(kind==='arm')limbs[s]={shoulder:start,elbow:solved.joint,wrist:solved.end};
  const names=kind==='leg'?['thigh','shin']:['upper','forearm'];
  if(kind==='leg')contact.push({intended:end,actual:solved.end,error:solved.reachError});
  joints.push({l1,l2,actual1:dist(start,solved.joint),actual2:dist(solved.joint,solved.end)});
  add(kind+s+'-'+names[0],a,start,ang(start,solved.joint)-ang(a,b));
  add(kind+s+'-'+names[1],b,solved.joint,ang(solved.joint,solved.end)-ang(b,c));
 };
 map('L','leg');map('L','arm');
 for(const id of trunk)add(id,[0,0],body,tilt);
 const neck=[0,-55],headBase=rot(body,...neck,tilt);
 add('head',neck,[headBase[0]+2.0*p.gaze,headBase[1]],tilt+.32*p.nod-.23*p.gaze);
 map('R','leg');map('R','arm');
 return {segments:seg,contact,joints,limbs};
}
// Draw one skin contour through the elbow. A short rounded transition changes
// the displayed silhouette only, not the IK endpoints or the limb lengths.
function drawArm(ctx,limb,side){
 const {shoulder:a,elbow:b,wrist:d}=limb;
 const up=dist(a,b), lo=dist(b,d);
 const q=2.25;
 const t=[b[0]+(a[0]-b[0])*q/up,b[1]+(a[1]-b[1])*q/up];
 const u=[b[0]+(d[0]-b[0])*q/lo,b[1]+(d[1]-b[1])*q/lo];
 const fill=ctx.createLinearGradient(-22,-51,35,18);
 fill.addColorStop(0,side==='R'?'#14a253':'#087941');
 fill.addColorStop(.57,side==='R'?'#079646':'#087d40');
 fill.addColorStop(1,side==='R'?'#088c43':'#06733b');
 const trace=()=>{ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...t);ctx.quadraticCurveTo(b[0],b[1],u[0],u[1]);ctx.lineTo(...d)};
 ctx.save();ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=14.7;ctx.strokeStyle=fill;trace();ctx.stroke();
 // One uninterrupted, very soft surface highlight. No edge line across the hinge.
 if(side==='R'){
  ctx.translate(-1.10,-.33);ctx.lineWidth=9.9;
  ctx.strokeStyle='rgba(93,213,137,0.095)';trace();ctx.stroke();
 }
 ctx.restore();
}
export function drawFigure(ctx,parts,pose,{x,y,scale}){
 const m=solvePose(pose);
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
