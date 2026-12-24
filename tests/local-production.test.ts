import {expect,test} from "bun:test";
import {mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {cacheKind,resourceMaintenance} from "../runtime/resource-maintenance";
import {analyzeSamples,sheetName} from "../server/src/reverse-analysis";
import {renderPlan,outputRef} from "../scripts/lib/auto-production.mjs";
import {testDir} from "../scripts/lib/test-work.mjs";

test("自动取样保留明确切点、实际颜色和可复查的代表帧，静止画面不报运动",()=>{
  const rgb=Buffer.alloc(20*96*54*3);
  for(let i=0;i<rgb.length;i+=3)rgb[i+(i>=rgb.length/2?2:0)]=255;
  const {report,sheet}=analyzeSamples(rgb,2);
  expect(report.shots.map(s=>[s.start,s.end,s.palette[0]])).toEqual([[0,1,"#ff0000"],[1,2,"#0000ff"]]);
  expect(report.changes).toHaveLength(1);
  expect(sheet.length).toBe(12*96*54*3);
  expect(analyzeSamples(rgb.subarray(0,rgb.length/2),1).report.changes).toHaveLength(0);
  expect(()=>analyzeSamples(Buffer.alloc(4),1)).toThrow();
  expect(()=>sheetName("../source")).toThrow();
});

test("工程资料仅处理可识别产物，保留来源和原始文件",()=>{
  expect(cacheKind("a/video.mp4")).toBe("reference");
  expect(cacheKind("a/theme.OPUS")).toBe("sound");
  expect(cacheKind("a/source.zip")).toBe("local");
  expect(cacheKind("a/model.glb")).toBe("model");
  expect(cacheKind("a/分镜表.md")).toBe("recipe");
  expect(cacheKind("a/verification.json")).toBeNull();
  expect(cacheKind("a/notes.md")).toBeNull();
  expect(()=>outputRef(resolve("work","outside.mp4"))).toThrow("deliverables");
});

test("后台巡检发现缺失和空附件，检查归档哈希，不修改资料库",async()=>{
  const dir=testDir("maintenance"),library=resolve(dir,"library"),assets=resolve(library,"guides/design-assets");
  await mkdir(assets,{recursive:true});
  const archive="/guides/design-assets/x.zip", archiveSha256="0".repeat(64);
  const resources=[{id:"a",poster:"/guides/missing.png",archive,archiveSha256},
    {id:"b",poster:"/guides/design-assets/empty.png",archive,archiveSha256}];
  await writeFile(resolve(assets,"catalog.json"),JSON.stringify({resources}));
  await writeFile(resolve(assets,"x.zip"),"modified");
  await writeFile(resolve(assets,"empty.png"),"");
  let writes=0;
  const m=resourceMaintenance(dir,library,async()=>{writes++});
  await m.check();
  expect(m.status().report).toMatchObject({state:"ready",entries:2,paths:3,changed:["a","b"],same_archive_hash:[["a","b"]]});
  expect(m.status().report["issues"]).toHaveLength(2);
  expect(writes).toBe(0);
});

test("渲染之前和登记前核实领取时间、工程快照、文案版本和实际镜头范围",async()=>{
  const project={latest_version_no:5,fps:30};
  const run={id:4,status:"running",claimed_at:"current",project_id:1,drift:"same",batches:[{id:"b1"}],
    task_pack_json:JSON.stringify({project:{version:5},fps:30,scenes:[{id:"s1",dur:30},{id:"s2",dur:33}]})};
  const planning={current_scenes:2,frozen_scenes:2,changed:false};
  const call=async(name:string)=>name==="listRuns"?{runs:[run]}:name==="getProject"?{project}:{planning};
  const plan=(scene?:string,claim="current")=>renderPlan(call,4,scene,claim);
  expect(await plan()).toMatchObject({frames:63,previous:"b1",covers:["s1","s2"]});
  expect(await plan("s2")).toMatchObject({frames:33,covers:["s2"]});
  await expect(plan("other")).rejects.toThrow("镜头");
  await expect(plan("s1","earlier")).rejects.toThrow("移交");
  run.drift="drifted";
  await expect(plan()).rejects.toThrow("分镜");
  run.drift="same";project.latest_version_no++;
  await expect(plan()).rejects.toThrow("文案");
  project.latest_version_no--;planning.changed=true;
  await expect(plan()).rejects.toThrow("分镜");
});
