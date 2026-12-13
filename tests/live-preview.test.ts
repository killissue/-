import { expect,test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile,mkdtemp,rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { previewRevision } from "../runtime/live-preview";
import { requestedFrames } from "../shared/frame-preview";
import { around,checkSpan,defaults,checkedValues } from "../shared/live-preview";

test("源帧率与区间的两端精确对齐，旧取帧请求仍限制在镜头内",()=>{
  expect(around(198,288,24)).toEqual({start:174,end:222});
  expect(around(0,12,24)).toEqual({start:0,end:12});
  expect(requestedFrames(12,0,12,84,24,72).at(-1)).toBe(83);
  expect(requestedFrames(12,6,12,84,24)).toHaveLength(7);
  expect(()=>requestedFrames(13,0,12,84,24,72)).toThrow();
  expect(()=>checkSpan({start:0,end:73},288,24)).toThrow();
  expect(()=>checkSpan({start:2,end:2},288,24)).toThrow();
});

test("试验只接受完整且符合步长的场景参数",()=>{
  const meta={title:"小样",width:400,height:400,frames:72,fps:24,
    controls:[{key:"damp",label:"阻尼",initial:.3,min:0,max:1,step:.1}]};
  expect(defaults(meta)).toEqual({damp:.3});
  expect(()=>checkedValues(meta,{damp:.21})).toThrow();
  expect(()=>checkedValues(meta,{damp:.2,extra:0})).toThrow();
  expect(()=>checkedValues(meta,{})).toThrow();
  expect(()=>defaults({...meta,controls:[{...meta.controls[0]!,from:72}]})).toThrow();
});

test("试演源码与版本分开保存，过期窗口不可覆盖，新执行单不继承旧基准",async()=>{
  const root=join(import.meta.dir,"..");
  const data=await mkdtemp(join(tmpdir(),"live-"));
  let token="original";
  const ctx={root,data,identity:(id:number)=>id===7?token:null};
  const source=await readFile(join(root,"client/src/live/scenes/fiber.live.ts"),"utf8");
  const hash=createHash("sha256").update(source).digest("hex");
  const receipt={source,hash,environment:"test",assets:[],fps:24,frames:144,start:44,end:92,
    base:{fibers:40},values:{fibers:54}};
  const info={run_id:7,scene:"fiber"}, save={...info,action:"save",expected:0,receipt};
  const read={...info,action:"read"};
  try {
    await expect(previewRevision({...read,scene:"../fiber"},ctx)).rejects.toThrow();
    await expect(previewRevision({...read,run_id:6},ctx)).rejects.toThrow();
    await expect(previewRevision({...save,receipt:{...receipt,source:"changed"}},ctx)).rejects.toThrow();
    const writes=await Promise.allSettled([previewRevision(save,ctx),previewRevision(save,ctx)]);
    expect(writes.filter(s=>s.status==="fulfilled")).toHaveLength(1);
    await expect(previewRevision(save,ctx)).rejects.toThrow("更新");
    expect((await previewRevision(read,ctx)).receipt).toEqual(receipt);
    await previewRevision({...save,expected:1,receipt:{...receipt,start:46}},ctx);
    expect((await previewRevision({...read,revision:1},ctx)).receipt?.start).toBe(44);
    expect((await previewRevision(read,ctx)).receipt?.start).toBe(46);
    token="restored-different-run";
    expect((await previewRevision(read,ctx)).latest).toBe(0);
  } finally {await rm(data,{recursive:true,force:true});}
});
