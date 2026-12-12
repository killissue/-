import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import type { CollectionView } from "../shared/collection";
import { type SketchDocument, type SketchShape } from "../shared/design-sketch";
import { placeSketchShapes, sketchBox, sketchIdsInBox } from "../shared/sketch-selection";

test("collection copies survive project deletion and identical media share a single file", async () => {
  const root=resolve(import.meta.dir,".."), temp=resolve(tmpdir());
  const fixture=mkdtempSync(resolve(temp,"director-collection-tests-"));
  const app=await createApplication(root,fixture,false);
  try {
    const call=async<T>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
    const {id:project}=await call<{id:number}>("createProject",{name:"收藏隔离测试",goal:"收藏独立于项目",script:"画面"});
    const {id:run}=await call<{id:number}>("createRun",{project_id:project});
    await call("claimRun",{id:run,claimed_by:"fixture"});
    await call("startRun",{id:run});
    const ref="viz3d-run/trial/look-hero.png";
    const {batch_id}=await call<{batch_id:string}>("addRunBatch",{run_id:run,outputs:[{label:"历史验证静帧",ref}]});
    const capture={run_id:run,batch_id,ref,title:"留下的静帧",tags:["光影"],note:"轮廓"};
    const first=await call<{id:string}>("collectReviewMedia",capture);
    const second=await call<{id:string}>("collectReviewMedia",{...capture,title:"不同用途"});
    await expect(call("collectReviewMedia",{...capture,ref:"viz3d-run/trial/render-hero4.png"})).rejects.toThrow("此批次");
    const store=resolve(fixture,"collection-media");
    const [asset]=readdirSync(store);
    expect(readdirSync(store).length).toBe(1);
    await call("deleteProject",{id:project});
    const {items}=await call<{items:CollectionView[]}>("listCollections",{query:"光影 轮廓",kind:"image"});
    expect(items.map(item=>item.available)).toEqual([true,true]);
    const backup=JSON.parse((await call<{json:string}>("exportAll",{include_logs:false})).json);
    expect(backup.collections.length).toBe(2);
    const {file_retained}=await call<{file_retained:boolean}>("removeCollection",first);
    expect(file_retained).toBe(true);
    expect(existsSync(resolve(store,asset!))).toBe(true);
    await call("removeCollection",second);
    expect(existsSync(resolve(store,asset!))).toBe(false);
    await call("importAll",{json:JSON.stringify(backup)});
    expect((await call<CollectionView>("getCollection",first)).available).toBe(false);
  } finally {
    app.raw.close();
  }
});

test("canvas collection and frozen render request preserve each element's references independently", async () => {
  const app=await createApplication(resolve(import.meta.dir,".."),mkdtempSync(resolve(tmpdir(),"director-shape-refs-")),false);
  try {
    const call=async<T>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
    const {id:project}=await call<{id:number}>("createProject",{name:"逐元素参考",goal:"验证收藏",script:""});
    const base:SketchShape={id:"left",kind:"rect",name:"卡片",x:8,y:12,w:14,h:18,rotation:0,fill:"#ddeeff",stroke:"#000000",
      border:true, shadow:false, opacity:100, text:"",note:"",locks:{position:false,color:false,order:false}};
    const shapes:SketchShape[]=[
      {...base,references:{resources:[{id:"public-sign-figure",title:"公共标志小人"}],skills:[]}},
      {...base,id:"right",name:"人物",x:54,references:{resources:[],skills:["example-layout-skill"]}},
    ];
    const frame={id:"zero",frame:0,background:"#263B52",lockBackground:false,note:"",shapes};
    const sketch:SketchDocument={title:"元素小样",anchor:null,aspect:"wide",fps:30,frames:60,keyframes:[frame]};
    const {revision}=await call<{revision:number}>("applyDesignSpace",{project_id:project,expected_revision:0,
      operation:{kind:"sketch",sketch_id:"shape-study",sketch}});
    const {run_id,key}=await call<{run_id:number;key:string}>("queueSketchRender",{project_id:project,sketch_id:"shape-study",design_revision:revision});
    expect(await call("getRunBrief",{run_id})).toMatchObject({master_review:{skill:"the-master-prompt",phase:"sample"}});
    const frozen=await call<{sketch:SketchDocument}>("getSketchRenderRequest",{run_id,key});
    expect(frozen.sketch.keyframes[0]?.shapes).toEqual(shapes);
    const {id}=await call<{id:string}>("collectSketchShapes",{project_id:project,title:"卡片和人物",tags:[],note:"",design:{
      aspect:"wide",frame:0,sketch_id:"shape-study",shapes,
    }});
    const {json}=await call<{json:string}>("exportAll",{include_logs:false});
    await call("deleteProject",{id:project});
    async function stored() {
      const result=await call<CollectionView>("getCollection",{id});
      if(result.kind!=="shapes") throw Error("expected a canvas collection");
      return result.design.shapes;
    }
    expect(await stored()).toEqual(shapes);
    await call("importAll",{json});
    expect(await stored()).toEqual(shapes);
    const moved=placeSketchShapes(shapes,{x:96,y:95});
    expect((moved[1]?.x??0)-(moved[0]?.x??0)).toBe(46);
    expect(moved.map(shape=>shape.references)).toEqual(shapes.map(shape=>shape.references));
    expect(sketchIdsInBox(shapes,sketchBox({x:5,y:10},{x:70,y:34}),"wide")).toEqual(["left","right"]);
    expect(sketchIdsInBox(shapes,sketchBox({x:5,y:10},{x:30,y:34}),"wide")).toEqual(["left"]);
  } finally { app.raw.close(); }
});
