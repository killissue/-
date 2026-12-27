import {test,expect} from "bun:test";
import {clipSpan,decideLocal,localLessonEvidence} from "../scripts/lib/local-comparison.mjs";
import {mkdir,mkdtemp,writeFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";

test("局部候选按冻结帧边界对齐，拒绝越界、空区间和缺失时间",()=>{
  const scene={start:7314,end:9934};
  expect(clipSpan(scene,30,258.233333,266.166667).frames).toBe(238);
  for(const [a,b] of [[1,260],[250,250],[260,400],[NaN,260]] as const)
    expect(()=>clipSpan(scene,30,a,b)).toThrow();
});

test("选择绑定原片、候选和预览，文件更换后拒绝采用，记录不能覆盖",async()=>{
  const root=await mkdtemp(join(tmpdir(),"forma-compare-"));
  try{
    await mkdir(join(root,"work"));
    const file=join(root,"work","local.json");
    const proof={run:2,scene:"s",before:{hash:"a"},candidate:{path:"work/b",hash:"b"},preview:"work/c",previewHash:"c"};
    await writeFile(file,JSON.stringify(proof));
    for(const f of ["b","c"])await writeFile(join(root,"work",f),f);
    const args={root,id:2,v:{decision:file,scene:"s",pick:"candidate",reason:"保持主体连续"},source:async()=>({hash:"a"}),run:{},digest:async(path:string)=>path.slice(-1)};
    await expect(decideLocal({...args,source:async()=>({hash:"changed"})})).rejects.toThrow("媒体已变化");
    await expect(decideLocal({...args,digest:async()=>"wrong"})).rejects.toThrow("媒体已变化");
    const evidence={...args,scene:"s",path:file};
    await expect(localLessonEvidence(evidence)).rejects.toThrow();
    expect((await decideLocal(args)).published).toBe(false);
    await expect(decideLocal(args)).rejects.toThrow("EEXIST");
    expect((await localLessonEvidence(evidence)).note).toContain("保持主体连续");
    await expect(localLessonEvidence({...evidence,scene:"other"})).rejects.toThrow();
    await expect(localLessonEvidence({...evidence,digest:async()=>"changed"})).rejects.toThrow();
    const record=file+".decision.json";
    const choice={run:2,scene:"s",proof:file,hash:"n",reason:"不合适",pick:"neither"};
    await writeFile(record,JSON.stringify(choice));
    await expect(localLessonEvidence(evidence)).rejects.toThrow("未选定版本");
    await writeFile(record,JSON.stringify({...choice,pick:"original",hash:"stale"}));
    await expect(localLessonEvidence(evidence)).rejects.toThrow("选择记录");
  }finally{await rm(root,{recursive:true,force:true});}
});
