import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { activateDesignPool } from "../server/src/design-pools";
import type { DesignView } from "../shared/design-space";

test("music references keep selected times, reject forged candidates, and convert them to project frames", async () => {
  const root=resolve(import.meta.dir,".."), temp=mkdtempSync(resolve(tmpdir(),"director-music-timing-"));
  const app=await createApplication(root,temp,false);
  try {
    const call=async<T>(name:string,args:unknown={})=>(await app.call(name,args)).data as T;
    const {id:project_id}=await call<{id:number}>("createProject",{name:"节拍验收",goal:"检查",script:"一段参考"});
    await call("setProjectFps",{project_id,fps:24});
    const initial=await call<DesignView>("applyDesignSpace",{project_id,expected_revision:0,operation:{kind:"initialize",from:"script"}});
    const segment_id=initial.state.segments[0]!.id, key="b".repeat(64), media=resolve(temp,"music-media");
    mkdirSync(media);
    writeFileSync(resolve(media,`${key}.m4a`),"test fixture");
    writeFileSync(resolve(media,`${key}.json`),JSON.stringify({key,version:"1.0.1",duration_ms:5000,bpm:120,
      beats:[250,750,1250,1750],onsets:[240,700,760,1750]}));
    const write=(ms:number)=>call<DesignView>("applyDesignSpace",{project_id,expected_revision:initial.revision,
      operation:{kind:"music_reference",segment_id,reference:{key,title:"节拍示例",source_start_ms:2000,start_frame:15,
        marks:[{kind:"beat",ms,use:"transition"},{kind:"onset",ms:700,use:"action"}]}}});
    await expect(write(251)).rejects.toThrow("不属于");
    await write(250);
    const {json}=await call<{json:string}>("getDesignCandidateContext",{project_id,segment_id});
    const result=JSON.parse(json).segment.music_reference;
    expect(result.marks.map((mark:{frame:number})=>mark.frame)).toEqual([21,32]);
    expect(result.source_start_ms).toBe(2000);
    expect(result.beats).toBeUndefined();
  } finally {app.raw.close();}
});

test("the revised dual pools recall motion choreography and a frame-based review under budget",()=>{
  const input={at:new Date().toISOString(),prompt_budget_chars:400};
  const imagine=activateDesignPool({...input,pool:"imagination",task:"动效编舞 缓动 构图 主次 层次"},[]);
  const review=activateDesignPool({...input,pool:"review",task:"动效审查 重复淡入 平铺 边衬线 近似色"},[]);
  expect(imagine.elements[0]?.id).toBe("choreography");
  expect(review.elements[0]?.id).toBe("motion-quality");
  expect(review.prompt_chars).toBeLessThanOrEqual(input.prompt_budget_chars);
});
