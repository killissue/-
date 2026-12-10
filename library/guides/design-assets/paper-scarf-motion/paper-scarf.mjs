/**
 * A six-span laminated paper ribbon. Bake once from the existing card-space
 * shoulder and body-x tracks. The result is frame-addressable, with no runtime state.
 */
const DT=1/120;
export const starter=Object.freeze({
  root:[156,435], rest:[[-22,3],[-24,10],[-22,16],[-17,20],[-11,23],[-8,25]],
  halfWidths:[15,15,15,14,13,12,11], stiffness:42, damping:4.2,
  anchorClearance:6, sweepX:43,
});
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const sub=(a,b)=>[a[0]-b[0],a[1]-b[1]], add=(a,b)=>[a[0]+b[0],a[1]+b[1]];
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
export function bakePaperScarf(bodyX,{deform=true,fps=24,config=starter}={}){
  if(!Array.isArray(bodyX)||!bodyX.length||bodyX.length>14400||!bodyX.every(Number.isFinite)||
    !Number.isInteger(fps)||fps<1||120%fps!==0)throw Error("需要有限的逐帧位移和能整除120的帧率");
  const {root,rest,halfWidths,stiffness,damping,anchorClearance,sweepX}=config;
  if(!root.every(Number.isFinite)||!rest.length||halfWidths.length!==rest.length+1||
      ![stiffness,damping,anchorClearance,sweepX,...halfWidths].every(x=>Number.isFinite(x)&&x>0) ||
      rest.some(k=>!k.every(Number.isFinite)||Math.hypot(...k)<1)) throw Error("无效围巾规格");
  const neutral=[root.slice()];
  rest.forEach(span=>neutral.push(add(neutral.at(-1),span)));
  const len=rest.map(r=>Math.hypot(...r));
  const steps=120/fps;
  const at=x=>bodyX[clamp(x,0,bodyX.length-1)];
  const restAt=x=>neutral.map(n=>[n[0]+x,n[1]]);
  let prevX=at(0), nodes=restAt(prevX), last=nodes.map(p=>p.slice());
  const lerp=(a,b,t)=>a+(b-a)*t;
  const mesh=points=>points.map((p,i)=>{
    const t=sub(points[Math.min(i+1,points.length-1)],points[Math.max(0,i-1)]);
    const length=Math.hypot(...t), h=halfWidths[i], perp=[-t[1]*h/length,t[0]*h/length];
    return [sub(p,perp),add(p,perp)];
  });
  return bodyX.map((x,f)=>{
    if(deform&&f>0)for(let k=1;k<=steps;k++){
      const xk=lerp(prevX,x,k/steps), targets=restAt(xk), old=nodes.map(p=>p.slice());
      nodes[0]=targets[0];
      nodes[1]=targets[1]; // taped-in attachment span doesn't slide under the collar
      for(let i=2;i<nodes.length;i++){
        const drag=Math.exp(-damping*DT);
        nodes[i]=[0,1].map(a=>nodes[i][a]+(nodes[i][a]-last[i][a])*drag+
          (targets[i][a]-nodes[i][a])*stiffness*DT*DT);
      }
      for(let k=0;k<12;k++){
        for(let i=2;i<nodes.length;i++){
          const a=nodes[i-1], b=nodes[i], d=sub(b,a), l=Math.hypot(...d)||1e-9, delta=(l-len[i-1])/l;
          const share=i===2?0:0.45;
          for(let j=0;j<2;j++){a[j]+=d[j]*delta*share;b[j]-=d[j]*delta*(1-share);}
          // The outer ribbon can leave the shoulder to the left/down, never back up into the head.
          b[0]=clamp(b[0],targets[i][0]-sweepX, Math.min(targets[i][0]+sweepX,targets[1][0]+4));
          b[1]=Math.max(b[1],root[1]+anchorClearance);
        }
      }
      last=old;
    }
    prevX=x;
    const points=deform?nodes.map(([px,py])=>[px-x,py]):neutral.map(p=>p.slice());
    return {points,edges:mesh(points)};
  });
}
export function auditRibbon(frames,neutral){
  if(!frames.length)throw Error("没有烘焙帧");
  const ref=neutral.points;
  let stretchMax=0, inverted=0, intersections=0, minArea=Infinity;
  const touches=(a,b,c,d)=> cross(a,b,c)*cross(a,b,d)<-1e-8&&cross(c,d,a)*cross(c,d,b)<-1e-8;
  frames.forEach(({points,edges})=>{
    for(let i=1;i<points.length;i++){
      const ratio=distance(points[i-1],points[i])/distance(ref[i-1],ref[i]);
      stretchMax=Math.max(stretchMax,Math.abs(ratio-1));
      const [a,b]=edges[i-1],[d,c]=edges[i], p=cross(a,b,c),q=cross(a,c,d);
      minArea=Math.min(minArea,Math.abs(p),Math.abs(q));
      if(p>=0||q>=0)inverted++;
    }
    const poly=[...edges.map(p=>p[0]),...edges.map(p=>p[1]).reverse()];
    for(let i=0;i<poly.length;i++)for(let j=i+2;j<poly.length;j++){
      if(i===0&&j===poly.length-1)continue;
      if(touches(poly[i],poly[(i+1)%poly.length],poly[j],poly[(j+1)%poly.length]))intersections++;
    }
  });
  return {stretchMax,inverted,intersections,minArea};
}
