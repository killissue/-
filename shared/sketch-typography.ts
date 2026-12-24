import { z } from "zod";
import { sketchAspectSchema,sketchFontSchema,sketchFontSizeSchema,sketchFontWeightSchema,sketchLetterSpacingSchema,sketchTextAlignSchema,
  sketchHeights,sketchShapeSchema,type SketchShape } from "./design-sketch";

type Typography=Pick<SketchShape,"text"|"font"|"fontSize"|"fontWeight"|"letterSpacing"|"textAlign">;
export function splitSketchGraphemes(text:string):string[]{
 // Grapheme segmentation handles ZWJ / accent combinations when the host
 // supports Intl.Segmenter. A code-point fallback never splits surrogate pairs.
 const segmenter=typeof Intl.Segmenter==="function"?new Intl.Segmenter(undefined,{granularity:"grapheme"}):undefined;
 return segmenter?Array.from(segmenter.segment(text),item=>item.segment):Array.from(text);
}

/** Deliberately heuristic advance widths, not a font shaper or browser text
 * measurement. The renderer uses actual installed fonts/fallbacks. */
export function estimatedGlyphAdvance(glyph:string):number{
 if(/^\s+$/u.test(glyph))return .34;
 if(/^[ilI1.,'\x60:;!|]+$/u.test(glyph))return .30;
 if(/^[mwMW@%&]+$/u.test(glyph))return .87;
 if(/^[A-Z]+$/u.test(glyph))return .66;
 if(/^[\u0020-\u007e]+$/u.test(glyph))return .55;
 if(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}\u3000-\u303f\uff00-\uffef]/u.test(glyph))return 1;
 return .65;
}
export function measureSketchText(shape:Typography,w:number,h:number){
 const text=shape.text;
 const glyphs=splitSketchGraphemes(text);
 // The fallback expression and baseline match the original SketchSurfacePicture.
 const fontSize=shape.fontSize??Math.min(h*.65,w/Math.max(1,text.length)*1.55);
 const fontWeight=shape.fontWeight??650,letterSpacing=shape.letterSpacing??0;
 const textAlign=shape.textAlign??"left";
 const width=Math.max(0,glyphs.reduce((sum,glyph)=>sum+estimatedGlyphAdvance(glyph)*fontSize,0)+
   Math.max(0,glyphs.length-1)*letterSpacing);
 const height=text.length?fontSize:0;
 const x=textAlign==="center"?w/2:textAlign==="right"?w:0;
 const baseline=h*.7;
 return {method:"heuristic" as const,width,height,fontSize,fontWeight,letterSpacing,textAlign,x,baseline,
  textAnchor:textAlign==="center"?"middle" as const:textAlign==="right"?"end" as const:"start" as const,
  overflowX:width>w+1e-7,overflowY:height>0&&(baseline-fontSize*.8<0||baseline+fontSize*.2>h+1e-7)};
}

const region=z.strictObject({x:z.number().min(0).max(98),y:z.number().min(0).max(98),w:z.number().min(2).max(100),h:z.number().min(2).max(100)})
 .refine(v=>v.x+v.w<=100.000001&&v.y+v.h<=100.000001,"文字区域超出0–100画布百分比");
export const sketchTextLayoutSchema=z.strictObject({
 text:z.string().min(1).max(150).refine(v=>!!v.trim(),"文字不能为空"),
 region,aspect:sketchAspectSchema,
 idPrefix:z.string().regex(/^[a-z0-9_-]{1,70}$/i),
 mode:z.enum(["line","glyphs"]).default("line"),
 align:sketchTextAlignSchema.default("left"),
 fill:z.string().regex(/^#[a-f0-9]{6}$/i).default("#ffffff"),
 font:sketchFontSchema.optional(),fontSize:sketchFontSizeSchema.optional(),
 fontWeight:sketchFontWeightSchema.optional(),letterSpacing:sketchLetterSpacingSchema.optional(),
 shadow:z.boolean().default(false),
});
export type SketchTextLayoutRequest=z.input<typeof sketchTextLayoutSchema>;
/** Produce ordinary sketch shapes with stable IDs and script-ready target IDs.
 * Inputs describe a region instead of pixel coordinates per character. Each
 * glyph is one element; spaces are advances, not visible dummy elements. */
export function layoutSketchText(input:SketchTextLayoutRequest){
 const args=sketchTextLayoutSchema.parse(input),r=args.region;
 const canvasH=sketchHeights[args.aspect],width=r.w*10,height=r.h*canvasH/100;
 const glyphs=splitSketchGraphemes(args.text),spacing=args.letterSpacing??0;
 // Minimum available shape width is 2% (20 viewBox units). Account for that
 // in the glyph layout rather than allowing invalid or overlapping boxes.
 if(args.mode==="glyphs"&&spacing<0)throw Error("逐字排版字距不能为负；整行排版可指定负字距");
 const advance=(size:number,glyph:string)=>args.mode==="glyphs"&&!/^\s+$/u.test(glyph)?
  Math.max(20,size*estimatedGlyphAdvance(glyph)):Math.max(0,size*estimatedGlyphAdvance(glyph));
 const total=(size:number)=>glyphs.reduce((n,glyph)=>n+advance(size,glyph),0)+Math.max(0,glyphs.length-1)*spacing;
 const maxHeight=height*.65;
 let fontSize=args.fontSize;
 if(fontSize===undefined){
  // Monotone bisection fits content both vertically and horizontally, with
  // explicit glyph box minimum widths. A user-provided size is never altered.
  let low=0,high=Math.min(1000,maxHeight);
  for(let i=0;i<45;i++){const mid=(low+high)/2;if(total(mid)<=width)low=mid;else high=mid;}
  fontSize=Math.floor(low*1000)/1000;
 }
 if(fontSize<1||fontSize>maxHeight+1e-7||total(fontSize)>width+1e-7)throw Error("文字按所选字号或逐字最小元素宽度放不进区域；请增大区域、缩小字号或改整行模式");
 const base={kind:"text" as const,rotation:0,fill:args.fill,stroke:"#000000",border:false,shadow:args.shadow,opacity:100,note:"",locks:{position:false,color:false,order:false},fontSize,
   ...(args.font!==undefined?{font:args.font}:{}),...(args.fontWeight!==undefined?{fontWeight:args.fontWeight}:{})};
 let shapes:SketchShape[];
 if(args.mode==="line"){
  shapes=[sketchShapeSchema.parse({...base,id:args.idPrefix,name:args.text.slice(0,80),text:args.text,
    x:r.x,y:r.y,w:r.w,h:r.h,textAlign:args.align,letterSpacing:spacing})];
 }else{
  const stringWidth=total(fontSize),offset=args.align==="center"?(width-stringWidth)/2:args.align==="right"?width-stringWidth:0;
  let cursor=r.x*10+offset;
  shapes=glyphs.flatMap((glyph,index)=>{
   const slot=advance(fontSize,glyph),x=cursor/10;
   cursor+=slot+spacing;
   if(/^\s+$/u.test(glyph))return [];
   // A stable glyph's center is preserved even when its minimum box is wider.
   return [sketchShapeSchema.parse({...base,id:args.idPrefix+"-"+index,name:"字 · "+glyph,text:glyph,
     x,y:r.y,w:slot/10,h:r.h,textAlign:"center",letterSpacing:0})];
  });
 }
 return {shapes,targets:shapes.map(s=>s.id),fontSize,measurement:"heuristic" as const};
}
