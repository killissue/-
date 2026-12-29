import {test,expect} from "bun:test";
import {spatialField} from "../shared/spatial-field";
import {springDefault,storyStageSchema,createDemoStoryStage,applyStoryStageOperations} from "../shared/story-stage";
for(const mode of ["圆形","方形","横扫"] as const){
 test(mode+"边界、反播和确定性",()=>{
  const s={...springDefault,mode,start:0,end:1,x:4,z:-5,noise:1};
  for(const x of [-5,0,5])for(const z of [-5,0,5]){
   expect(spatialField(s,0,5).sample(x,z)).toBe(0);
   expect(spatialField(s,5,5).sample(x,z,.35)).toBeCloseTo(1);
   expect(spatialField(s,2,5).sample(x,z)).toBeCloseTo(spatialField({...s,reverse:true},3,5).sample(x,z));
  }
  expect(spatialField(s,0,5).sample(6,0)).toBe(1);
 });
}
test("v2 文档保持可读，响应可独立编辑，非法枚举拒绝",()=>{
 const prev={...createDemoStoryStage(),spring:{...springDefault,mode:"圆形" as const}};
 expect(storyStageSchema.parse(prev).spring?.set).toBeUndefined();
 const changed=applyStoryStageOperations(prev,[{kind:"update_scene",changes:{spring:{...prev.spring,set:"街道"}}},{kind:"update_object",id:"actor",changes:{field_response:"旋入"}}]);
 expect(changed.objects.find(o=>o.id==="actor")?.field_response).toBe("旋入");
 expect(changed.objects.find(o=>o.id==="actor")?.keys).toEqual(prev.objects.find(o=>o.id==="actor")?.keys);
 expect(storyStageSchema.safeParse({...changed,spring:{...prev.spring,set:"错误"}}).success).toBe(false);
});
test("AI 进度轨支持暂停回退，局部修改不替换其它属性",()=>{
 const scene=createDemoStoryStage();
 const next=applyStoryStageOperations(scene,[
  {kind:"update_field",changes:{mode:"横扫",style:"晚霞",end:1}},
  {kind:"update_field",changes:{progress:[{at:0,value:0},{at:.2,value:.7,ease:"hold"},{at:.6,value:.4},{at:1,value:1}]}}
 ]);
 expect(next.spring?.style).toBe("晚霞");
 expect(spatialField(next.spring!,4,10).progress).toBe(.7);
 expect(spatialField(next.spring!,6,10).progress).toBe(.4);
 expect(next.objects).toEqual(scene.objects);
 expect(()=>applyStoryStageOperations(next,[{kind:"update_field",changes:{progress:[{at:.7,value:.5},{at:.6,value:.3}]}}])).toThrow();
});
