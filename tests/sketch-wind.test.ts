import {test,expect} from "bun:test";
import {simulateWindTitle,defaultWind} from "../shared/sketch-wind";
test("wind title preserves the source's coupled spring trajectory and acceleration limit",()=>{
 const spacing=880/4.85,x=Array.from({length:5},(_,i)=>540+(i-2)*spacing),y=Array(5).fill(760);
 const frames=Array.from({length:145},(_,f)=>simulateWindTitle(x,y,f/30,defaultWind));
 let min=Infinity,max=0,velocityJump=0;
 frames.forEach((p,f)=>{
  for(let i=0;i<4;i++){const gap=(p.x[i+1]!-p.x[i]!)/spacing;min=Math.min(min,gap);if(f>=35&&f<=84)max=Math.max(max,gap);}
  if(f)for(let i=0;i<5;i++)velocityJump=Math.max(velocityJump,Math.abs(p.v[i]!-frames[f-1]!.v[i]!));
 });
 expect(min).toBeCloseTo(.6107653989527658,8);
 expect(max).toBeCloseTo(1.0831712584432347,8);
 expect(velocityJump).toBeCloseTo(148.37939882624903,6);
 expect(frames[144]!.x[2]).toBeCloseTo(539.96029885,6);
});
