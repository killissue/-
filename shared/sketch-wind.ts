// Wind title reference: independent glyph masses, smooth gust, neighbor springs.
// 1080-wide reference units, semi-implicit Euler at 480 Hz, sampled at the
// actual playback time. No keyframe interpolation or phase splice.
import type {SketchDocument,SketchShape} from "./design-sketch";
export type WindOptions={wind:number;overlap:number;shadowDepth:number;fade:number};
export const defaultWind:WindOptions={wind:.85,overlap:.65,shadowDepth:.85,fade:.8};
export type WindState={x:number[];v:number[];y:number[]};
export function simulateWindTitle(X:number[],Y:number[],seconds:number,options:WindOptions=defaultWind):WindState{
 const n=X.length,dt=1/480,grad=.4*options.overlap,windF=2600*options.wind/.85;
 let x=X.map((v,i)=>v-980-(n-1-i)*16),v=Array<number>(n).fill(0),y=Y.map((c,i)=>c+90+14*i),vy=Array<number>(n).fill(-150);
 const steps=Math.max(0,Math.min(2304,Math.round(seconds/dt)));
 for(let s=0;s<steps;s++){
  const t=s*dt,g=t<1.6?windF*Math.sin(Math.PI*Math.min(1,t/1.6))**2:0;
  const a:number[]=[],ay:number[]=[];
  for(let i=0;i<n;i++){
   const sg=1/(1+Math.exp(-(x[i]!-(X[i]!-260))/90));
   let f=(3+26*sg)*(X[i]!-x[i]!)-(2.6+2.2*sg)*v[i]!+g*(1-grad*i);
   if(i<n-1)f+=30*((x[i+1]!-x[i]!)-(X[i+1]!-X[i]!))+.35*(v[i+1]!-v[i]!);
   if(i>0)f-=30*((x[i]!-x[i-1]!)-(X[i]!-X[i-1]!))+.35*(v[i]!-v[i-1]!);
   a.push(f);ay.push(16*(Y[i]!-y[i]!)-3.4*vy[i]!-.35*g/2600*220);
  }
  for(let i=0;i<n;i++){v[i]=v[i]!+a[i]!*dt;x[i]=x[i]!+v[i]!*dt;vy[i]=vy[i]!+ay[i]!*dt;y[i]=y[i]!+vy[i]!*dt;}
 }
 return {x,v,y};
}
const referenceH={wide:607.5,portrait:1920,square:1080} as const;
// Expand only evaluated frames. Anchor glyphs remain ordinary editable text.
// The generated glyph shadows and extrusion share the same rotation and pose.
export function windTitlePoses(doc:SketchDocument,glyphs:SketchShape[],seconds:number,options:WindOptions=defaultWind){
 const H=referenceH[doc.aspect],X=glyphs.map(g=>(g.x+g.w/2)*10.8),Y=glyphs.map(g=>(g.y+g.h/2)*H/100);
 const state=simulateWindTitle(X,Y,seconds,options),out=new Map<string,SketchShape[]>(),n=glyphs.length;
 const floor=Math.exp(-1.8*options.shadowDepth);
 for(let i=0;i<n;i++){
  const g=glyphs[i]!,span=n>1?(n-1-i)/(n-1):0;
  const gap=i<n-1?(state.x[i+1]!-state.x[i]!)/Math.max(1,X[i+1]!-X[i]!):1,comp=Math.max(0,1-gap);
  const s=Math.min(1.05,.60+.42*Math.tanh(comp*2.4)+.16*Math.tanh(Math.abs(state.v[i]!)/900));
  const rot=state.v[i]!*.0055+comp*9*span,theta=rot*Math.PI/180;
  const depthF=floor+(1-floor)*span**1.3,offF=depthF**.78;
  const font=(g.fontSize??171.2962963)*1.08;
  const dx=font*(.10+.42*s)*offF,dy=font*(.14+.34*s)*offF,op=(.3+.45*s)*(.22+.78*depthF**1.1);
  const layers:SketchShape[]=[];
  // Source Canvas offsets are local to the rotating glyph, not global.
  const at=(ox:number,oy:number)=>({x:(state.x[i]!+ox*Math.cos(theta)-oy*Math.sin(theta))/10.8-g.w/2,y:(state.y[i]!+ox*Math.sin(theta)+oy*Math.cos(theta))*100/H-g.h/2,rotation:g.rotation+rot});
  const opacity=g.opacity/100;
  for(const [j,f] of [1,.8,.55,.3].entries()){
   const a=op*(1-options.fade*f)*.9,blur=font*.16*s*(.7+.6*f)*(.45+.75*depthF)/1.08;
   // In the native SVG renderer these are separate soft projected glyphs.
   layers.push({...g,...at(dx*f,dy*f),id:`wind-${i}-shadow-${j}`,name:g.name+" · 投影",fill:"#0a1014",opacity:opacity*a*100,border:false,shadow:true,cast:{enabled:true,distance:0,strength:Math.min(4,.78/(doc.light?.opacity||.52)),blur:Math.min(4,blur/Math.max(1,doc.light?.blur??6))}});
  }
  // Fixed fine strata avoid a visible thickness pop when the reference's
  // rounded depth-count changes; physical thickness tracks the same s.
  for(let j=12;j>0;j--){
   const d=j/12*(s*12);
   layers.push({...g,...at(d*s*1.5,d*s*2.1),id:`wind-${i}-depth-${j}`,name:g.name+" · 厚度",fill:"#786040",opacity:g.opacity,border:false,shadow:false,cast:{enabled:false}});
  }
  layers.push({...g,...at(0,0),shadow:false,cast:{enabled:false}});
  out.set(g.id,layers);
 }
 return out;
}
