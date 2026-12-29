import {expect,test} from "bun:test";
import {blank} from "../client/src/sketch/canvas-helpers";
import {sketchImageByteLimit,sketchImageSrcSchema,sketchShapeSchema} from "../shared/design-sketch";
import {previewLayers} from "../shared/sketch-batch";
import {sketchWriteDocumentSchema,sketchWriteShapeSchema} from "../shared/sketch-write-validation";

const png="data:image/png;base64,iVBORw0KGgo=";
const jpeg="data:image/jpeg;base64,/9j/4AAQ";
const webp="data:image/webp;base64,UklGRg==";
const shape={
 id:"photo",kind:"rect" as const,name:"图片",x:10,y:10,w:20,h:20,rotation:0,
 fill:"#56BBA6",stroke:"#151C2D",border:false,shadow:false,opacity:100,text:"",note:"",
 locks:{position:false,color:false,order:false},
 image:{src:png,ratio:1,zoom:1,x:50,y:50,mask:"rect" as const},
};
const paper=(src:string)=>({
 ...blank(),
 keyframes:[{id:"frame-0",frame:0,background:"#f6efe1",lockBackground:false,note:"",shapes:[{...shape,image:{...shape.image,src}}]}],
});

test("sketch image src accepts only embedded png jpeg webp data urls within the byte limit",()=>{
 for(const src of [png,jpeg,webp]){
  expect(sketchImageSrcSchema.safeParse(src).success).toBe(true);
  expect(sketchWriteShapeSchema.safeParse({...shape,image:{...shape.image,src}}).success).toBe(true);
 }
 for(const src of [
  "data:image/svg+xml;base64,PHN2Zy8+",
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==",
  "https://example.com/a.png",
  "data:image/png;base64,@@@",
  "data:text/plain;base64,aaaa",
 ]){
  expect(sketchImageSrcSchema.safeParse(src).success).toBe(false);
  expect(sketchShapeSchema.safeParse({...shape,image:{...shape.image,src}}).success).toBe(false);
  expect(sketchWriteShapeSchema.safeParse({...shape,image:{...shape.image,src}}).success).toBe(false);
 }
 const allowed="data:image/png;base64,"+Buffer.alloc(sketchImageByteLimit).toString("base64");
 const oversized="data:image/png;base64,"+Buffer.alloc(sketchImageByteLimit+1).toString("base64");
 expect(sketchImageSrcSchema.safeParse(allowed).success).toBe(true);
 expect(sketchImageSrcSchema.safeParse(oversized).success).toBe(false);
 expect(sketchWriteDocumentSchema.safeParse(paper(png)).success).toBe(true);
 expect(sketchWriteDocumentSchema.safeParse(paper("data:image/svg+xml;base64,PHN2Zy8+")).success).toBe(false);
 expect(sketchWriteDocumentSchema.safeParse(paper(oversized)).success).toBe(false);
});

test("batch json cannot bypass server image src checks",()=>{
 const empty=blank().keyframes[0]!;
 const create=(src:string)=>[{op:"create",id:"photo",set:{image:{src,ratio:1,x:50,y:50,zoom:1,mask:"rect"}}}];
 expect(previewLayers(empty,create(png)).shapes[0]?.image?.src).toBe(png);
 expect(()=>previewLayers(empty,create("data:image/svg+xml;base64,PHN2Zy8+"))).toThrow();
 expect(()=>previewLayers(empty,create("https://example.com/a.png"))).toThrow();
 expect(()=>previewLayers(empty,create("data:image/png;base64,"+Buffer.alloc(sketchImageByteLimit+1).toString("base64")))).toThrow();
});
