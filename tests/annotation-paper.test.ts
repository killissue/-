import { expect,test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { testDir } from "../scripts/lib/test-work.mjs";
import type { SketchDocument, SketchShape } from "../shared/design-sketch";
import type { AnnotationPaper } from "../shared/annotation-paper";

const shape:SketchShape={id:"ball",name:"小球",kind:"ellipse",x:4,y:5,w:15,h:20,rotation:0,
  fill:"#aabbcc",stroke:"#101010",border:false,shadow:false,opacity:100,text:"",note:"",
  locks:{position:false,color:false,order:false}};
const first={id:"start",frame:0,background:"#f1e8dc",lockBackground:false,note:"",shapes:[shape]};
const sketch:SketchDocument={title:"弧线设计",anchor:null,aspect:"wide",fps:24,frames:33,
  keyframes:[first,{...first,id:"end",frame:24,shapes:[{...shape,x:60}]}]};
type Design={revision:number};
type Notes={annotations:{design_paper?:AnnotationPaper;req_version:number;comments:{design_paper?:AnnotationPaper}[]}[]};

test("design paper attachments are project-local, pinned, passed to AI and preserved in history/backup",async()=>{
  const app=await createApplication(resolve(import.meta.dir,".."),testDir("annotation-paper"),false);
  const call=async<T>(action:string,args:unknown)=>(await app.call(action,args)).data as T;
  const project=async(name:string)=>(await call<{id:number}>("createProject",{name,goal:"",script:""})).id;
  const save=(project_id:number,expected_revision:number,doc=sketch,sketch_id="arc")=>
    call<Design>("applyDesignSpace",{project_id,expected_revision,operation:{kind:"sketch",sketch_id,sketch:doc}});
  try{
    const project_id=await project("纸稿批注"), foreign=await project("另外的项目");
    const design=await save(project_id,0);
    const other=await save(foreign,0,sketch,"private");
    await call("upsertScene",{project_id,slug:"current",title:"画面",intent:"改路线",dur_frames:48});
    const {id:run_id}=await call<{id:number}>("createRun",{project_id});
    await call("claimRun",{id:run_id,claimed_by:"local"});
    await call("startRun",{id:run_id});
    const input={project_id,run_id,kind:"change",text:"参考纸稿动作"};
    const pointer={sketch_id:"arc",design_revision:design.revision,motion:{shape_id:"ball",end_id:"end"}};
    await expect(call("createAnnotation",{...input,design_paper_source:{sketch_id:"private",design_revision:other.revision}})).rejects.toThrow("指定版本");
    await expect(call("createAnnotation",{...input,design_paper_source:{...pointer,motion:{shape_id:"unknown",end_id:"end"}}})).rejects.toThrow("指定动作");
    const {id}=await call<{id:number}>("createAnnotation",{...input,design_paper_source:pointer});
    const list=async()=> (await call<Notes>("listAnnotations",{run_id})).annotations[0]!;
    const pinned=(await list()).design_paper!;
    expect(pinned).toEqual({...pointer,title:"弧线设计",motion:{...pointer.motion,name:"小球",start:0,end:24,fps:24}});
    const latest=await save(project_id,design.revision,{...sketch,title:"新稿"});
    expect((await list()).design_paper).toEqual(pinned);
    expect((await call<{sketch:SketchDocument}>("getDesignPaperRevision",{project_id,sketch_id:"arc",design_revision:design.revision})).sketch).toEqual(sketch);
    expect((await call<{annotation:{design_paper:AnnotationPaper}}>("getRunFocus",{run_id,annotation_id:id})).annotation.design_paper).toEqual(pinned);
    expect((await call<{annotations:{design_paper:AnnotationPaper}[]}>("getRunBrief",{run_id})).annotations[0]!.design_paper).toEqual(pinned);
    await expect(call("updateAnnotationRequirement",{id,design_paper_source:pointer,expected_req_version:1})).rejects.toThrow("没有实际变化");
    await call("updateAnnotationRequirement",{id,design_paper_source:{sketch_id:"arc",design_revision:latest.revision},expected_req_version:1});
    const revised=await list();
    expect(revised.design_paper?.title).toBe("新稿");
    expect(revised.comments[0]?.design_paper).toEqual(pinned);
    const {json}=await call<{json:string}>("exportAll",{include_logs:false});
    await call("importAll",{json});
    expect(await list()).toEqual(revised);
    await call("updateAnnotationRequirement",{id,design_paper_source:null,expected_req_version:2});
    expect((await list()).design_paper).toBeUndefined();
    expect((await list()).comments[0]?.design_paper).toEqual(pinned);
  }finally{app.raw.close();}
});

test("physical upgrade retains annotation rows and existing reference data",async()=>{
  const root=resolve(import.meta.dir,".."),directory=testDir("annotation-paper-upgrade");
  const db=await createApplication(root,directory,false);
  const call=async<T>(action:string,args:unknown)=>(await db.call(action,args)).data as T;
  let run_id=0;
  try{
    const {id:project_id}=await call<{id:number}>("createProject",{name:"旧版本项目",goal:"",script:""});
    await call("upsertScene",{project_id,slug:"one",title:"旧镜头",intent:"兼容",dur_frames:24});
    run_id=(await call<{id:number}>("createRun",{project_id})).id;
    await call("claimRun",{id:run_id,claimed_by:"local"});
    const {id}=await call<{id:number}>("createAnnotation",{project_id,run_id,kind:"keep",text:"保留旧批注"});
    await call("addAnnotationComment",{annotation_id:id,req_version:1,body:"旧跟进"});
    db.raw.query("UPDATE annotations SET design_resources_json=? WHERE id=?").run('[{"id":"motion-old","title":"以前的设计资源"}]',id);
    db.raw.exec(`ALTER TABLE annotations DROP COLUMN design_paper_json;
      ALTER TABLE annotation_comments DROP COLUMN design_paper_json;
      DELETE FROM __local_migrations WHERE name='0041_annotation_design_papers.sql';`);
  }finally{db.raw.close();}
  const upgraded=await createApplication(root,directory,false);
  try{
    const list=(await upgraded.call("listAnnotations",{run_id})).data as {
      annotations:{text:string;design_resources:{id:string}[];design_paper?:AnnotationPaper;comments:{body:string}[]}[]
    };
    const row=list.annotations[0]!;
    expect(row.text).toBe("保留旧批注");
    expect(row.design_resources[0]?.id).toBe("motion-old");
    expect(row.design_paper).toBeUndefined();
    expect(row.comments[0]?.body).toBe("旧跟进");
  }finally{upgraded.raw.close();}
});
