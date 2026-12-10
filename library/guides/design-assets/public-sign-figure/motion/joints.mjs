// Shared Canvas contour for a shoulder–elbow–wrist chain (also usable for a knee).
const jointDistance=(a,b)=>Math.hypot(b[0]-a[0],b[1]-a[1]);
const validJoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);

/**
 * Paint one path, without separate, overlapping end caps at the joint.
 * @param {any} ctx Canvas-like context
 * @param {{shoulder:number[],elbow:number[],wrist:number[]}} limb
 * @param {{stroke?:string|CanvasGradient|CanvasPattern,width?:number,rounding?:number,highlight?:{dx?:number,dy?:number,width:number,stroke:string}}} [style]
 */
export function drawJointChain(ctx,{shoulder:a,elbow:b,wrist:d},{stroke='#079646',width=14.7,rounding=2.25,highlight}={}){
 if(![a,b,d].every(validJoint)||!Number.isFinite(width)||width<=0||!Number.isFinite(rounding)||rounding<0)
  throw new RangeError('Invalid public figure joint chain');
 const up=jointDistance(a,b),lo=jointDistance(b,d),q=Math.min(rounding,up*.32,lo*.32);
 const trace=()=>{
  ctx.beginPath();ctx.moveTo(...a);
  if(q>0){
   ctx.lineTo(b[0]+(a[0]-b[0])*q/up,b[1]+(a[1]-b[1])*q/up);
   ctx.quadraticCurveTo(...b,b[0]+(d[0]-b[0])*q/lo,b[1]+(d[1]-b[1])*q/lo);
  }else ctx.lineTo(...b);
  ctx.lineTo(...d);
 };
 ctx.save();
 try{
  ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=width;ctx.strokeStyle=stroke;
  trace();ctx.stroke();
  if(highlight){
   ctx.translate(highlight.dx??0,highlight.dy??0);ctx.lineWidth=highlight.width;
   ctx.strokeStyle=highlight.stroke;trace();ctx.stroke();
  }
 }finally{ctx.restore();}
}

/** Project equal-length arm links. A bend of zero is a side-on bend plane, not a wrist move. */
export function solveProjectedArm(shoulder,target,length,bend){
 if(![shoulder,target].every(validJoint)||!Number.isFinite(length)||length<=0||
    !Number.isFinite(bend)||Math.abs(bend)>1)throw new RangeError('Invalid public figure arm target');
 const requested=jointDistance(shoulder,target), d=Math.min(requested,2*length);
 const dx=requested?(target[0]-shoulder[0])/requested:1;
 const dy=requested?(target[1]-shoulder[1])/requested:0;
 const wrist=requested<=2*length?[...target]:[shoulder[0]+dx*d,shoulder[1]+dy*d];
 const height=Math.sqrt(Math.max(0,length*length-(d*.5)**2))*bend;
 return {shoulder:[...shoulder],elbow:[shoulder[0]+dx*d*.5-dy*height,shoulder[1]+dy*d*.5+dx*height],wrist,reachError:requested-d};
}

/** Move the bend plane between the two sides without a one-frame flip. */
export function armBendDuringTurn(progress,facing=1){
 if(!Number.isFinite(progress)||![-1,1].includes(facing))throw new RangeError('Invalid public figure turn');
 const u=Math.max(0,Math.min(1,progress));
 return facing*Math.cos(Math.PI*u*u*(3-2*u));
}
