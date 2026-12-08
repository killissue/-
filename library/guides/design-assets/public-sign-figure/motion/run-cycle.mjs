// Screen-space body points in an authored gait. Y is downward, local forward is +X.
// Plant contacts are anchored in world coordinates; the camera follows the pelvis.
export const cycle=.72, stanceFraction=.395, speed=95, legLength=Math.hypot(4,32.5);
const mod=(v,d)=>((v%d)+d)%d;
const lerp=(a,b,u)=>a+(b-a)*u;
const ease=u=>u*u*(3-2*u);
const norm=(x,y)=>Math.hypot(x,y);
export function solveKnee(hip,foot,pole=-1){
 const x=foot[0]-hip[0],y=foot[1]-hip[1],d=Math.hypot(x,y);
 if(d>legLength*2 || d<1e-8)throw new RangeError('ankle target unreachable '+d);
 const phi=Math.atan2(y,x)+pole*Math.acos(d/(2*legLength));
 const knee=[hip[0]+Math.cos(phi)*legLength,hip[1]+Math.sin(phi)*legLength];
 return {hip,knee,foot,angle:180-2*Math.acos(d/(2*legLength))*180/Math.PI,orientation:x*(knee[1]-hip[1])-y*(knee[0]-hip[0])};
}
function footAt(t,phase,previous){
 const offset=phase*cycle, progress=(t+offset)/cycle, k=Math.floor(progress),v=progress-k;
 const anchor=(k*cycle-offset)*speed+13.5;
 if(v<stanceFraction)return {foot:[anchor,0],load:true,v,anchor};
 const u=(v-stanceFraction)/(1-stanceFraction);
 // One high recovery arc after toe-off, taper smoothly to the next planted point.
 const h=(previous?29:23)*Math.sin(Math.PI*u)**1.22*(1+.42*Math.sin(2*Math.PI*u));
 return {foot:[lerp(anchor,anchor+cycle*speed,ease(u)),-h],load:false,v,anchor};
}
export function runPose(time,{legacy=false,previous=false,mirror=false}={}){
 if(!Number.isFinite(time))throw new RangeError('invalid time');
 const htime=mod(time,cycle/2)/cycle;
 const bounce=htime<=stanceFraction?
  (previous?3.6:1.65)*Math.sin(Math.PI*htime/stanceFraction)**1.1:
  -(previous?3.7:1.85)*Math.sin(Math.PI*(htime-stanceFraction)/(.5-stanceFraction))**1.15;
 const hip=[time*speed,-(previous?57:62.4)+bounce], fL=footAt(time,0,previous), fR=footAt(time,.5,previous);
 const solve=(f,pole)=>({...solveKnee(hip,f.foot,pole),...f});
 const L=solve(fL,legacy?1:-1),R=solve(fR,-1);
 return {hip,L,R,phase:!L.load&&!R.load?'air':((L.load?L.v:R.v)<.105?'land':(L.load?L.v:R.v)>.288?'push':'support'),facing:mirror?-1:1};
}
