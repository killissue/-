import * as T from "three";
import type {StoryStageObject} from "../../../shared/story-stage";
type Graphic=NonNullable<StoryStageObject["graphic"]>;
// Generate only the filled spans. The particle sampler never sees the transparent rectangle.
export function glyphMesh(g:Graphic){
 if(g.kind==="text"){
  const canvas=document.createElement("canvas"),w=canvas.width=1024,h=canvas.height=256;
  const ctx=canvas.getContext("2d",{willReadFrequently:true})!;
  ctx.fillStyle="white";ctx.textAlign="center";ctx.textBaseline="alphabetic";
  ctx.font='bold 212px "Noto Sans CJK SC","Microsoft YaHei",sans-serif';
  const metrics=ctx.measureText(g.text);
  ctx.fillText(g.text,w/2,h/2+(metrics.actualBoundingBoxAscent-metrics.actualBoundingBoxDescent)/2,w-12);
  const pixels=ctx.getImageData(0,0,w,h).data,spans:number[][]=[];
  let min=w,max=0,top=h,bottom=0;
  for(let y=0;y<h;y++){
   let start=-1;
   for(let x=0;x<=w;x++){
    const filled=x<w&&pixels[4*(y*w+x)+3]!>=100;
    if(filled&&start<0)start=x;
    if(!filled&&start>=0){
     spans.push([start,x,y]);min=Math.min(min,start);max=Math.max(max,x);
     top=Math.min(top,y);bottom=Math.max(bottom,y+1);start=-1;
    }
   }
  }
  const points:number[]=[];
  for(const span of spans){
   const x=(span[0]!-min)/(max-min)-.5,r=(span[1]!-min)/(max-min)-.5;
   const y=(bottom-span[2]!)/(bottom-top),b=y-1/(bottom-top);
   points.push(x,b,0,r,b,0,r,y,0,x,b,0,r,y,0,x,y,0);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute(points,3));
  geometry.computeVertexNormals();return geometry;
 }
 const path=new T.Shape();
 if(g.kind==="ring"){
  path.absarc(0,.5,.5,0,2*Math.PI,false);
  const hole=new T.Path();hole.absarc(0,.5,.33,0,2*Math.PI,true);path.holes.push(hole);
 }else{
  const n=g.kind==="star"?10:4;
  for(let i=0;i<n;i++){
   const r=i%2&&n===10?.22:.5,a=i*2*Math.PI/n;
   const x=r*Math.sin(a),y=.5+r*Math.cos(a);
   if(!i)path.moveTo(x,y);else path.lineTo(x,y);
  }
  path.closePath();
 }
 return new T.ExtrudeGeometry(path,{depth:.045,bevelEnabled:false,curveSegments:32});
}
export function graphicNode(g:Graphic,color:string){
 const geometry=glyphMesh(g),material=new T.MeshBasicMaterial({color,side:T.DoubleSide});
 const object=new T.Group();object.add(new T.Mesh(geometry,material));
 return {object,kind:"box" as const,material,dispose:()=>geometry.dispose()};
}
