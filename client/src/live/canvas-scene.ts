import {defaults,type LiveScene,type SceneInfo,type Values} from "../../../shared/live-preview";

type Paint=(ctx:CanvasRenderingContext2D,seconds:number,scale:number,values:Readonly<Values>,frame:number)=>void;

// Supply a factory so each side of a comparison owns its own procedural assets.
// Coordinates use the design dimensions. Sampler already scales the drawing context.
export function canvasScene(info:SceneInfo, createPaint:()=>Paint):()=>LiveScene<null> {
  defaults(info);
  return ()=>{
    const paint=createPaint();
    return {...info,initial:()=>null,draw(ctx,frame,values){
      ctx.save();
      try {
        const scale=ctx.canvas.width/info.width;
        paint(ctx,frame/info.fps,scale,values,frame);
      } finally {ctx.restore();}
    }};
  };
}
