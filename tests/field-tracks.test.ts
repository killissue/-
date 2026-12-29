import {test,expect} from "bun:test";
import {createDemoStoryStage,applyStoryStageOperations,storyStageSchema} from "../shared/story-stage";
import {sampleTracks} from "../shared/spatial-field";
const scene=applyStoryStageOperations(createDemoStoryStage(),[
 {kind:"update_field",changes:{mode:"横扫",noise:0,end:1}},
 {kind:"set_field_track",id:"road",changes:{target:"街道",exit:true,options:{start:.1,end:.55}}},
 {kind:"set_field_track",id:"land",changes:{target:"溪谷",options:{start:.4,end:.95}}},
 {kind:"update_object",id:"actor",changes:{field_track:"road",field_response:"聚合"}}
]);
test("双轨起止独立，倒拖可复现，表演与镜头不变",()=>{
 const actor=scene.objects.find(o=>o.id==="actor")!;
 expect(sampleTracks(scene,0).amount(actor)).toBe(1);
 const mid=sampleTracks(scene,scene.duration*.5).tracks.map(t=>t.progress);
 expect(mid[0]).toBeCloseTo(1/9);expect(mid[1]).toBeCloseTo(2/11);
 expect(sampleTracks(scene,scene.duration).amount(actor)).toBe(0);
 expect(sampleTracks(scene,scene.duration*.5).tracks.map(t=>t.progress)).toEqual(mid);
 expect(scene.camera).toEqual(createDemoStoryStage().camera);
 expect(actor.keys).toEqual(createDemoStoryStage().objects.find(o=>o.id==="actor")!.keys);
});
test("轨道单字段编辑保留其他参数，禁止悬空引用与重复绑定",()=>{
 const edit=applyStoryStageOperations(scene,[{kind:"set_field_track",id:"road",changes:{options:{width:3}}}]);
 expect(edit.field_tracks![0]!.options).toEqual({width:3,start:.1,end:.55});
 expect(()=>applyStoryStageOperations(scene,[{kind:"remove_field_track",id:"road"}])).toThrow();
 expect(()=>applyStoryStageOperations(scene,[{kind:"set_field_track",id:"bad",changes:{target:"街道"}}])).toThrow();
 expect(()=>applyStoryStageOperations(scene,[{kind:"set_field_track",id:"road",changes:{options:{end:.2,start:.3}}}])).toThrow();
 const next=applyStoryStageOperations(scene,[{kind:"remove_field_track",id:"road"},{kind:"update_object",id:"actor",changes:{field_track:null}}]);
 expect(storyStageSchema.parse(next).field_tracks).toHaveLength(1);
});
