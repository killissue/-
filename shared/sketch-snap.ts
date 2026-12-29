import type {SketchShape} from "./design-sketch";

export type Guide={axis:"x"|"y";at:number;gap?:number};
export function snapMotion(shapes:SketchShape[],ids:string[],dx:number,dy:number,width:number,height:number){
 const moving=shapes.filter(s=>ids.includes(s.id)),others=shapes.filter(s=>!ids.includes(s.id));
 const guides:Guide[]=[];
 function axis(key:"x"|"y",delta:number,pixels:number){
  const size=key==="x"?"w":"h";
  const start=Math.min(...moving.map(s=>s[key])),end=Math.max(...moving.map(s=>s[key]+s[size]));
  const limit=5/Math.max(1,pixels)*100;
  let best=limit,result=delta,marks:Guide[]=[];
  function tryAt(next:number,lines:Guide[]){
   const distance=Math.abs(next-delta);
   if(distance>=best||start+next<0||end+next>100)return;
   best=distance;result=next;marks=lines;
  }
  const targets=[0,50,100,...others.flatMap(s=>[s[key],s[key]+s[size]/2,s[key]+s[size]])];
  for(const target of targets)for(const edge of [start,(start+end)/2,end])
   tryAt(target-edge,[{axis:key,at:target}]);
  const left=Math.max(...others.map(s=>s[key]+s[size]).filter(n=>n<=start+delta));
  const right=Math.min(...others.map(s=>s[key]).filter(n=>n>=end+delta));
  if(Number.isFinite(left)&&Number.isFinite(right)){
   const gap=(right-left-end+start)/2;
   tryAt(left+gap-start,[{axis:key,at:left+gap,gap},{axis:key,at:right-gap,gap}]);
  }
  guides.push(...marks);
  return result;
 }
 return {dx:axis("x",dx,width),dy:axis("y",dy,height),guides};
}
