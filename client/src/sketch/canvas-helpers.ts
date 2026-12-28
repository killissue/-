import { sketchBlankBackground } from "../../../shared/sketch-playback";
import type { SketchDocument, SketchShape } from "../../../shared/design-sketch";

export const names = { rect:"矩形", ellipse:"圆形", line:"线条", arrow:"箭头", text:"文字", figure:"基础人物" } as const;
export const flatKinds = Object.keys(names) as (keyof typeof names)[];
export const colors = ["#F5EAD2","#EB5F48","#E8B553","#56BBA6","#37779C","#151C2D","#FFFFFF"];
export const projectAspects = { wide:"16:9 横屏", portrait:"9:16 竖屏", square:"1:1 方形" };
export const clamp = (value:number,min:number,max:number) => Math.max(min,Math.min(value,max));
export const round = (value:number) => Math.round(value*100)/100;
export const frameId = () => crypto.randomUUID();
export const secondsLabel = (frame:number,fps:number) => `${Number((frame/fps).toFixed(2))} 秒`;
export const moveShape = (shape:SketchShape,x:number,y:number) => ({
  ...shape, x:round(clamp(x,0,100-shape.w)), y:round(clamp(y,0,100-shape.h)),
});
export const defaultSketchBackground = sketchBlankBackground;
export function blank(): SketchDocument {
  return {title:"未命名草图",anchor:null,aspect:"wide",fps:30,frames:150,
    keyframes:[{id:frameId(),frame:0,background:defaultSketchBackground,lockBackground:false,note:"",shapes:[]}]};
}
