import { useMemo, type ReactNode } from "react";
import { defaultSketchSurface, type SketchShape, type SketchSurface } from "../design-sketch";
import {sketchRoughPaths} from "./rough-sketch";
import { measureSketchText } from "../sketch-typography";
import { mixSketchColor, projectSketchPrimitive } from "./sketch-primitive";

type PaintProps = { shape: SketchShape; w: number; h: number; id: string; image: string };
const ink = "#22202b";
const light = "#fff8e9";

function FinishGradient({ id, surface, fill }: {id:string;surface:SketchSurface;fill:string}) {
  if (surface.material==="flat") return null;
  const r=surface.roughness;
  const glow=(amount:number)=>mixSketchColor(fill,light,amount);
  const shade=(amount:number)=>mixSketchColor(fill,"#171d29",amount);
  if (surface.material==="matte") return <linearGradient id={id} x1="12%" y1="0%" x2="86%" y2="100%">
    <stop offset="0" stopColor={glow(.22-.14*r)} />
    <stop offset=".55" stopColor={fill} />
    <stop offset="1" stopColor={shade(.35-.18*r)} />
  </linearGradient>;
  if (surface.material==="gloss") return <linearGradient id={id} x1="12%" y1="0%" x2="78%" y2="100%">
    <stop offset="0" stopColor={shade(.14)} />
    <stop offset={.20-.08*r} stopColor={glow(.86-.51*r)} />
    <stop offset={.28+.15*r} stopColor={glow(.33-.2*r)} />
    <stop offset=".59" stopColor={fill} />
    <stop offset="1" stopColor={shade(.52-.19*r)} />
  </linearGradient>;
  return <linearGradient id={id} x1="24%" y1="0%" x2="70%" y2="100%">
    <stop offset="0" stopColor={shade(.40-.13*r)} />
    <stop offset={.27-.14*r} stopColor={glow(.56-.23*r)} />
    <stop offset={.345+.11*r} stopColor={glow(.91-.44*r)} />
    <stop offset=".51" stopColor={shade(.50-.18*r)} />
    <stop offset=".67" stopColor={glow(.36-.15*r)} />
    <stop offset="1" stopColor={shade(.57-.18*r)} />
  </linearGradient>;
}

function TexturePattern({ id, surface, angle=0 }: {id:string;surface:SketchSurface;angle?:number}) {
  const texture=surface.texture;
  if(texture==="none") return null;
  const dims=texture==="brushed" ? [40,12] : texture==="grid" ? [22,22] : texture==="grain" ? [29,23] : [44,35];
  return <pattern id={id} patternUnits="userSpaceOnUse" width={dims[0]} height={dims[1]}
    patternTransform={`rotate(${angle}) scale(${surface.textureScale})`}>
    {texture==="brushed"?<>
      <path d="M0 1H32m4 0h4M7 3h33M0 5.5h23M2 7h38M0 9h15m5 0h20M10 11h30"
        fill="none" stroke={light} strokeOpacity=".70" strokeWidth=".60" />
      <path d="M0 2.5h27m6 0h7M0 6.3h40M0 9.8h40M4 11.7h36"
        fill="none" stroke={ink} strokeOpacity=".76" strokeWidth=".48" />
    </>:texture==="grid"?<>
      <path d="M.55 22V.55H22" fill="none" stroke={ink} strokeOpacity=".72" strokeWidth="1.1" />
      <path d="M2 22V2H22" fill="none" stroke={light} strokeOpacity=".57" strokeWidth=".70" />
    </>:texture==="grain"?<>
      <path d="M1 2h.15M14 3h.9M22 1h.15M7 7h.45M20 12h.9M3 18h.2m0-6h.2M10 20h.4M17 16h.14M25 22h.16M9 14h.8M17 8h.32M25 7h.50M28 16h.24"
        fill="none" stroke={ink} strokeOpacity=".73" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M6 4h.8M13 7h.3M19 19h.7M5 21h.2M24 15h.6M10 17h.5M2 10h.25M20 6h.12M27 2h.3M26 10h.55M12 13h.36M1 14.5h.15"
        fill="none" stroke={light} strokeOpacity=".8" strokeWidth="1.1" strokeLinecap="round" />
    </>:<>
      <path d="M2 2l2 .5m7 5l3 .8m7-5l3 .7m9 1l4 .3M4 17l2 .4m9-4l5 .4m8 4l2 .3m3-4l.9 1m6 5l2 .7M1 26l5 .5m8-4l4 .8m7 2l.7 .7m3 6l4-.4m6-3l3 .4M8 33l1.2 .4m9-2l4 .6"
        fill="none" stroke={ink} strokeOpacity=".66" strokeWidth=".64" strokeLinecap="round" />
      <path d="M3 6l5 1m15-5l2 .6m10 4l4 .2M4 12l1.2 .7m5 5l3 .3m4 1l4 .4m8-6l3 .9m3 9l4-.3M2 31l2 .3m8-5l2 .5m6 8l4-.4m8-8l2 .55"
        fill="none" stroke={light} strokeOpacity=".78" strokeWidth=".78" strokeLinecap="round" />
    </>}
  </pattern>;
}

function layerArt({shape,w,h,id,image}:PaintProps, fill:string, mask=false): ReactNode {
  const color={fill,stroke:!mask&&shape.border ? shape.stroke : "none",strokeWidth:2};
  switch(shape.kind) {
    case "rect": return <rect width={w} height={h} rx={Math.min(w,h,11)} {...color} />;
    case "ellipse": return <ellipse cx={w/2} cy={h/2} rx={w/2} ry={h/2} {...color} />;
    case "line":
    case "arrow": {
      const bar=Math.max(3,Math.min(18,h*.18)), mid=h/2, arrow=shape.kind==="arrow";
      return <>
        <path d={`M 0 ${mid} H ${arrow ? Math.max(0,w-bar*1.1) : w}`} stroke={fill} strokeWidth={bar} strokeLinecap="round" />
        {arrow?<path d={`M ${w-bar*2.4} ${mid-bar*1.6} L ${w} ${mid} L ${w-bar*2.4} ${mid+bar*1.6} Z`} fill={fill}/>:null}
      </>;
    }
    case "text": {
      const text=measureSketchText(shape,w,h);
      const authored=shape.font!==undefined||shape.fontSize!==undefined||shape.fontWeight!==undefined||
        shape.letterSpacing!==undefined||shape.textAlign!==undefined;
      return <text x={text.x} y={text.baseline} fontSize={text.fontSize} fontWeight={text.fontWeight} fill={fill}
        fontFamily={shape.font} letterSpacing={shape.letterSpacing} textAnchor={shape.textAlign?text.textAnchor:undefined}
        xmlSpace={authored?"preserve":undefined}>{shape.text}</text>;
    }
    case "figure":
      return mask ? <image href={image} width={w} height={h}/> : <>
        <mask id={id} x={0} y={0} width={w} height={h} maskUnits="userSpaceOnUse" style={{maskType:"alpha"}}>
          <image href={image} width={w} height={h} />
        </mask>
        <rect width={w} height={h} fill={fill} mask={`url(#${id})`} />
        <image href={image} width={w} height={h} opacity=".18" />
      </>;
    default: return null;
  }
}

function SolidPaint({shape,w,h,id}:PaintProps) {
  const {primitive, fill}=shape, surface=shape.surface??defaultSketchSurface;
  const mesh=useMemo(()=>primitive ? projectSketchPrimitive(primitive,surface,fill,w,h) : null,[primitive,surface,fill,w,h]);
  if(!mesh||!primitive) return null;
  const textured=surface.texture!=="none"&&surface.textureStrength>0;
  // Texture marks follow the object as it turns. Curved shapes additionally use model-space shading.
  const radians=Math.PI/180;
  const orientation=-primitive.rotationZ + 24*(Math.sin(primitive.rotationY*radians)+Math.sin(primitive.rotationX*radians));
  return <g data-sketch-primitive={primitive.kind}>
    {mesh.fills.map(([paint,d])=><path key={paint} fill={paint} stroke={paint} strokeWidth=".65" d={d}/>)}
    {textured ? <>
      <defs aria-hidden="true">
        <TexturePattern id={id+"-tex"} surface={surface} angle={orientation}/>
        <clipPath id={id+"-solid"}><path d={mesh.outline}/></clipPath>
      </defs>
      <rect width={w} height={h} fill={`url(#${id}-tex)`} opacity={surface.textureStrength*.76} clipPath={`url(#${id}-solid)`}/>
    </>:null}
    {shape.border ? <path d={mesh.outline} fill="none" stroke={shape.stroke} strokeWidth="2" strokeLinejoin="round"/> : null}
  </g>;
}

function RoughPaint({shape,w,h}:PaintProps){
 const strokes=useMemo(()=>sketchRoughPaths(shape,w,h),[shape,w,h]);
 return <g data-sketch-rough="true">{strokes.map((p,i)=><path key={i} d={p.d} fill={p.fill} stroke={p.stroke} strokeWidth={p.strokeWidth} strokeLinecap="round" strokeLinejoin="round"/>)}</g>;
}

export function SketchSurfacePicture(props: PaintProps) {
  const {shape,w,h,id}=props, surface=shape.surface??defaultSketchSurface;
  if(shape.image){
    const img=shape.image;
    const width=Math.max(w,h*img.ratio)*img.zoom,height=width/img.ratio;
    const clip=id+"-mask";
    return <g>
      <defs><clipPath id={clip}>{img.mask==="ellipse"
        ? <ellipse cx={w/2} cy={h/2} rx={w/2} ry={h/2}/>
        : <rect width={w} height={h} rx={img.mask==="round"?Math.min(w,h)*.16:0}/>}</clipPath></defs>
      <image href={img.src} clipPath={"url(#"+clip+")"} preserveAspectRatio="none"
        x={(w-width)*img.x/100} y={(h-height)*img.y/100} width={width} height={height}/>
    </g>;
  }
  if(shape.vector){
    const {points,smooth,closed,width}=shape.vector;
    const path=points.map(([x,y])=>[x*w/100,y*h/100] as const);
    let d="M"+path[0]!.join(",");
    for(let i=1;i<path.length;i++){
      const p=path[i]!,next=path[i+1];
      d+=smooth&&next?" Q"+p.join(",")+" "+(p[0]+next[0])/2+","+(p[1]+next[1])/2:" L"+p.join(",");
    }
    return <path d={d+(closed?" Z":"")} fill={closed?shape.fill:"none"} stroke={shape.stroke}
      strokeWidth={width} strokeLinejoin="round" strokeLinecap="round"/>;
  }
  if(shape.ink){
    const {points,width}=shape.ink;
    const [x,y]=points[0]!;
    return points.length===1 ? <circle cx={x*w/100} cy={y*h/100} r={width/2} fill={shape.fill}/> :
      <polyline points={points.map(([u,v])=>[u*w/100,v*h/100].join(",")).join(" ")}
        fill={shape.ink.paint??"none"} stroke={shape.fill} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round"/>;
  }
  if(shape.rough)return <RoughPaint {...props}/>;
  if(shape.kind==="primitive3d") return <g data-sketch-surface={surface.material} data-sketch-texture={surface.texture}><SolidPaint {...props}/></g>;
  if(surface.material==="flat" && surface.texture==="none") return layerArt(props,shape.fill);
  const textured=surface.texture!=="none"&&surface.textureStrength>0;
  const frame={x:-24,y:-24,width:w+48,height:h+48};
  // A horizontal stroke has a zero-height geometry bounding box, so explicitly use user units.
  const standAloneLine=(shape.kind==="line"||shape.kind==="arrow")&&surface.material!=="flat";
  return <g data-sketch-surface={surface.material} data-sketch-texture={surface.texture}>
    <defs aria-hidden="true">
      <FinishGradient id={id+"-paint"} surface={surface} fill={shape.fill}/>
      {standAloneLine ? <linearGradient id={id+"-stroke"} href={`#${id}-paint`} gradientUnits="userSpaceOnUse"
        x1={0} y1={h*.5-8} x2={w*.08} y2={h*.5+8}/> : null}
      {textured?<><TexturePattern id={id+"-tex"} surface={surface}/>
        <mask {...frame} id={id+"-mask"} maskUnits="userSpaceOnUse" style={{maskType:"alpha"}}>{layerArt(props,"#ffffff",true)}</mask>
      </>:null}
    </defs>
    {layerArt(props,surface.material==="flat"?shape.fill:`url(#${id}-${standAloneLine?"stroke":"paint"})`)}
    {textured ? <rect {...frame} fill={`url(#${id}-tex)`} opacity={surface.textureStrength}
      mask={`url(#${id}-mask)`} pointerEvents="none"/> : null}
  </g>;
}
