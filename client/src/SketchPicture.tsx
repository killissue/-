import { useId, type PointerEvent, type KeyboardEvent, type Ref } from "react";
import { sketchHeights, sketchPoseFiles, type SketchDocument, type SketchKeyframe, type SketchShape } from "../../shared/design-sketch";

type Props = {
  frame: SketchKeyframe;
  aspect: SketchDocument["aspect"];
  selected?: string;
  selectedIds?: readonly string[];
  liveIds?:readonly string[];
  liveRevision?:number;
  marquee?: {x:number;y:number;w:number;h:number} | null;
  route?: {from:{x:number;y:number};to:{x:number;y:number};lift:number};
  canvasRef?: Ref<SVGSVGElement>;
  select?: (event: PointerEvent<SVGGElement>, shape: SketchShape) => void;
  resize?: (event: PointerEvent<SVGRectElement>, shape: SketchShape) => void;
  rotate?: (event: PointerEvent<SVGGElement>, shape: SketchShape) => void;
  keyShape?: (event: KeyboardEvent<SVGGElement>, shape: SketchShape) => void;
  move?: (event: PointerEvent<SVGSVGElement>) => void;
  finish?: (event: PointerEvent<SVGSVGElement>, cancelled: boolean) => void;
  clear?: (event:PointerEvent<SVGRectElement>) => void;
  characterSource?: (pose: keyof typeof sketchPoseFiles) => string;
};

export function SketchPicture({ frame, aspect, selected, selectedIds, liveIds, liveRevision, marquee, route, canvasRef, select, resize, rotate, keyShape, move, finish, clear,
  characterSource = pose => sketchPoseFiles[pose] }: Props) {
  const id = useId();
  const height = sketchHeights[aspect];
  const scale = height / 100;
  const selection = frame.shapes.find(shape => shape.id === selected);
  return <svg ref={canvasRef} className="sketch-picture" viewBox={`0 0 1000 ${height}`}
    role={select ? "group" : "img"} aria-label={select ? "关键帧画布" : "关键帧缩略图"}
    onPointerMove={move} onPointerUp={event => finish?.(event,false)}
    onPointerCancel={event => finish?.(event,true)} onLostPointerCapture={event => finish?.(event,true)}>
    <defs>
      <filter id={`${id}-shadow`} x="-55%" y="-60%" width="220%" height="230%">
        <feDropShadow dx="4" dy="8" stdDeviation="6" floodColor="#120f18" floodOpacity=".52" />
      </filter>
    </defs>
    <rect width={1000} height={height} fill={frame.background} onPointerDown={clear} />
    {frame.shapes.map(shape => {
      const { x,y,w,h } = {x:shape.x*10,y:shape.y*scale,w:shape.w*10,h:shape.h*scale};
      const active = shape.id === selected || !!selectedIds?.includes(shape.id);
      const color = { fill:shape.fill, stroke:shape.border ? shape.stroke : "none", strokeWidth:2 };
      const bar = Math.max(3, Math.min(18,h*.18));
      const pose = shape.pose ?? "front";
      const image = characterSource(pose);
      const mask = `${id}-${shape.id}`;
      return <g key={shape.id} data-shape={shape.id} transform={`translate(${x} ${y})`}
        role={select ? "button" : undefined} aria-label={select ? shape.name + "，方向键移动" : undefined}
        aria-pressed={select ? active : undefined} tabIndex={select ? 0 : undefined}
        onKeyDown={event => keyShape?.(event,shape)} onPointerDown={event => select?.(event,shape)}>
        <g transform={`rotate(${shape.rotation} ${w/2} ${h/2})`}>
          {select ? <rect width={w} height={h} fill="transparent" /> : null}
          <g opacity={shape.opacity / 100} filter={shape.shadow ? `url(#${id}-shadow)` : undefined}>
            {shape.kind === "rect" ? <rect width={w} height={h} rx={Math.min(w,h,11)} {...color} /> : null}
            {shape.kind === "ellipse" ? <ellipse cx={w/2} cy={h/2} rx={w/2} ry={h/2} {...color} /> : null}
            {shape.kind === "line" || shape.kind === "arrow" ? <>
              <path d={`M 0 ${h/2} H ${shape.kind === "arrow" ? Math.max(0,w-bar*1.1) : w}`} stroke={shape.fill} strokeWidth={bar} strokeLinecap="round" />
              {shape.kind === "arrow" ? <path d={`M ${w-bar*2.4} ${h/2-bar*1.6} L ${w} ${h/2} L ${w-bar*2.4} ${h/2+bar*1.6} Z`} fill={shape.fill} /> : null}
            </> : null}
            {shape.kind === "text" ? <text x={0} y={h*.7} fontSize={Math.min(h*.65,w/Math.max(1,shape.text.length)*1.55)} fontWeight={650} fill={shape.fill}>
              {shape.text}
            </text> : null}
            {shape.kind === "figure" ? <>
              <mask id={mask} x={0} y={0} width={w} height={h} maskUnits="userSpaceOnUse" style={{maskType:"alpha"}}>
                <image href={image} width={w} height={h} />
              </mask>
              <rect width={w} height={h} fill={shape.fill} mask={`url(#${mask})`} />
              <image href={image} width={w} height={h} opacity=".18" />
            </> : null}
          </g>
          {liveIds?.includes(shape.id)?<rect key={liveRevision} className="cds-live-mark" x={-3} y={-3} width={w+6} height={h+6} rx="5"
            vectorEffect="non-scaling-stroke" pointerEvents="none" />:null}
          {select && shape.note ? <circle cx={Math.max(8,w-10)} cy="11" r="7" className="sketch-pin"><title>{shape.note}</title></circle> : null}
          {select && active && shape.id !== selected ? <rect className="sketch-multi-outline" width={w} height={h} rx="4" vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null}
        </g>
      </g>;
    })}
    {selection ? <Selection shape={selection} height={height} resize={resize} rotate={rotate}/> : null}
    {route ? <g pointerEvents="none" aria-hidden="true" data-motion-route>
      {([["#2c211d",4],["#f8c789",2]] as const).map(([color,width])=><path key={color}
        d={`M ${route.from.x*10} ${route.from.y*scale} Q ${(route.from.x+route.to.x)*5} ${((route.from.y+route.to.y)/2-2*route.lift)*scale} ${route.to.x*10} ${route.to.y*scale}`}
        fill="none" stroke={color} strokeWidth={width} strokeDasharray="6 4" vectorEffect="non-scaling-stroke"/>)}
      <circle cx={route.to.x*10} cy={route.to.y*scale} r="6" stroke="#2c211d" strokeWidth="2" fill="#f8c789"/>
    </g>:null}
    {marquee ? <rect className="sketch-marquee" x={marquee.x*10} y={marquee.y*scale} width={marquee.w*10} height={marquee.h*scale} vectorEffect="non-scaling-stroke" pointerEvents="none" /> : null}
  </svg>;
}

function Selection({ shape, height, resize, rotate }: { shape:SketchShape; height:number } & Pick<Props,"resize"|"rotate">) {
  const x = shape.x*10, y = shape.y*height/100, w = shape.w*10, h = shape.h*height/100;
  const cx = x+w/2, cy = y+h/2, angle = shape.rotation*Math.PI/180;
  const ux = Math.sin(angle), uy = -Math.cos(angle);
  const handleX = Math.max(25,Math.min(975,cx+ux*(h/2+39)));
  const handleY = Math.max(25,Math.min(height-25,cy+uy*(h/2+39)));
  return <g className="sketch-selection">
    <g transform={`rotate(${shape.rotation} ${cx} ${cy})`}>
      <rect x={x} y={y} width={w} height={h} rx="4" vectorEffect="non-scaling-stroke" fill="none" pointerEvents="none" />
      <rect className="sketch-resize" x={x+w-14} y={y+h-14} width="24" height="24" rx="4"
        vectorEffect="non-scaling-stroke" onPointerDown={event => resize?.(event,shape)} />
    </g>
    <line x1={cx+ux*h/2} y1={cy+uy*h/2} x2={handleX} y2={handleY} vectorEffect="non-scaling-stroke" pointerEvents="none" />
    <g data-rotate-handle className="sketch-rotate" transform={`translate(${handleX} ${handleY})`}
      role="img" aria-label="拖动旋转" onPointerDown={event => rotate?.(event,shape)}>
      <title>拖动旋转，按 Shift 每次对齐 15°</title>
      <circle r="22" vectorEffect="non-scaling-stroke" />
      <path d="M 8 -7 A 10 10 0 1 0 9 5 M 8 -13 V -6 H 1" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  </g>;
}
