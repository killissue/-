import {windTitleInfo} from "../../../../shared/wind-title-controls";
import {windShotFrame,windShotGlyphs} from "../../../../shared/wind-title-shot";
import type {LiveScene} from "../../../../shared/live-preview";

// Native wind pose/layer evaluation, displayed via the trusted Canvas2D
// preview. Glyphs are ordinary local-font text, never HTML or external URLs.
export default function create(title?:string):LiveScene<null> {
  const info=windTitleInfo;
  const glyphs=windShotGlyphs(title);
  return {...info,initial:()=>null,draw(ctx,frame,values){
    const result=windShotFrame(glyphs,frame,{wind:values.wind!,overlap:values.overlap!,shadowDepth:values.shadowDepth!,fade:values.fade!});
    const H=1000*info.height/info.width;
    ctx.save();
    try{
      ctx.scale(info.width/1000,info.height/H);
      ctx.fillStyle=result.background;ctx.fillRect(0,0,1000,H);
      for(const shape of result.shapes){
        const x=shape.x*10,y=shape.y*H/100,w=shape.w*10,h=shape.h*H/100;
        ctx.save();
        ctx.translate(x+w/2,y+h/2);ctx.rotate(shape.rotation*Math.PI/180);
        ctx.globalAlpha=shape.opacity/100;
        ctx.textBaseline="alphabetic";ctx.textAlign="center";
        ctx.font=(shape.fontWeight??650)+" "+shape.fontSize+"px "+JSON.stringify(shape.font??"sans-serif")+", sans-serif";
        ctx.fillStyle=shape.fill;
        if(shape.cast?.enabled){
          // Source document has zero offset. Use the same generated cast
          // blur/strength, scaled to actual Canvas pixel coordinates.
          const alpha=Math.min(1,result.light.opacity*(shape.cast.strength??1));
          const blur=result.light.blur*(shape.cast.blur??1)*ctx.canvas.width/1000;
          ctx.filter="drop-shadow(0px 0px "+blur+"px rgba(10,16,20,"+alpha+"))";
        }
        ctx.fillText(shape.text,0,h*.2);
        ctx.restore();
      }
    }finally{ctx.restore();}
  }};
}
