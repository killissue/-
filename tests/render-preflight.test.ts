import {expect,test} from "bun:test";
import {freezeRenderRelations} from "../server/src/actions/lib/render-relations";
import {checkRenderReadiness} from "../server/src/actions/lib/render-preflight";

const frozen=freezeRenderRelations({
  graph_revision:1,script_version:1,
  nodes:[{id:"roof_panel",label:"屋架",kind:"object"},{id:"beam",label:"顶梁",kind:"object"}],
  edges:[{id:"seat_on_beam",kind:"bound_to",from:"roof_panel",to:"beam",
    scope:{scene_id:"roof",start_frame:60,end_frame:96},anchors:{child:"seat",parent:"bearing",max_error_px:1,max_handoff_px:2}}],
},1,24,[{id:"roof",dur:96}])!.roof!;
const row=(id:string,start_frame:number,end_frame:number,...anchors:string[])=>({id,start_frame,end_frame,anchors});
const fixture={digest:frozen.digest,supports:["bound_to" as const],
  objects:[row("roof_panel",59,96,"seat"),row("beam",0,96,"bearing")]};

test("先核对冻结镜头与能力；没有预检的路径不能被解释为通过",()=>{
  expect(checkRenderReadiness(frozen,fixture)).toEqual({status:"ready",issues:[]});
  expect(checkRenderReadiness(frozen,{...fixture,digest:"0".repeat(64)}).issues).toEqual([{code:"stale_graph",scene_id:"roof"}]);
  expect(checkRenderReadiness(frozen,{...fixture,supports:[]}).issues).toEqual([
    {code:"unsupported_relation",scene_id:"roof",relation_id:"seat_on_beam",start_frame:60,end_frame:96}]);
});

test("缺梁顶锚点：返回镜头、关系、对象、锚点和首个缺失帧段",()=>{
  expect(checkRenderReadiness(frozen,{...fixture,objects:[fixture.objects[0]!,row("beam",0,96)]})).toEqual({
    status:"blocked",issues:[{code:"missing_anchor",scene_id:"roof",relation_id:"seat_on_beam",
      object_id:"beam",anchor:"bearing",start_frame:60,end_frame:96}]});
  expect(checkRenderReadiness(frozen,{...fixture,objects:[fixture.objects[0]!,row("beam",0,75,"bearing"),
    row("beam",75,78),row("beam",78,96,"bearing")]}).issues[0]).toMatchObject({code:"missing_anchor",start_frame:75,end_frame:78});
});

test("范围准确：可拼接，不回填漏帧，交接前一帧不能缺子物体",()=>{
  expect(checkRenderReadiness(frozen,{...fixture,objects:[fixture.objects[0]!,row("beam",60,75,"bearing"),row("beam",75,96,"bearing")]}).status).toBe("ready");
  expect(checkRenderReadiness(frozen,{...fixture,objects:[row("roof_panel",60,96,"seat"),fixture.objects[1]!]}).issues[0])
    .toMatchObject({code:"missing_object",object_id:"roof_panel",start_frame:59,end_frame:60});
  expect(checkRenderReadiness(frozen,{...fixture,objects:[...fixture.objects,row("beam",3,4,"bearing")]}).issues[0])
    .toMatchObject({code:"ambiguous_object",object_id:"beam"});
  expect(checkRenderReadiness(frozen,{...fixture,objects:[...fixture.objects,row("outside",9,97)]}).issues[0])
    .toMatchObject({code:"invalid_range",object_id:"outside"});
});
