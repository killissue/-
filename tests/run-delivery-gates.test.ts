import { testDir } from "../scripts/lib/test-work.mjs";
import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { createApplication } from "../runtime/application";
import { assertFrozenVideoCoverage } from "../scripts/lib/video-output.mjs";
import type { RunStep } from "../shared/execution";
import { stepPools } from "../shared/design-pools";

const root = resolve(import.meta.dir, "..");
const temp = () => testDir("workflow-gates");

test("explicit frozen checks cannot be replaced by a summary or bypassed by a historical terminal status", async () => {
  const app = await createApplication(root, temp(), false);
  try {
    const call = async (action: string, args: unknown) => (await app.call(action,args)).data;
    const { id: project_id } = await call("createProject", {name:"gate",goal:"gate",script:""}) as { id: number };
    const { id: run_id } = await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id,acceptance_checks:["帧数对账"]}) as { id: number };
    await call("claimRun",{id:run_id,claimed_by:"A"});
    await call("startRun",{id:run_id});
    const outputs=[{label:"证据",ref:"deliverables/proof.json"}];
    const batch=async () => (await call("addRunBatch",{run_id,outputs}) as {batch_id:string}).batch_id;
    let batch_id=await batch();
    const record=(result:string) => call("recordBatchChecks",{run_id,batch_id,
      checks:[{check:"帧数对账",result,note:"合成验收夹具",evidence:outputs[0]!.ref}]});
    const close=(result:string, files=outputs) => call("completeRun",{id:run_id,summary:"已完成",outputs:files,
      check_results:[{check:"帧数对账",result,note:"合成验收夹具"}]});
    const accept=() => call("acceptRunBatch",{run_id,batch_id});
    await expect(close("pass")).rejects.toThrow("缺少通过");
    await expect(accept()).rejects.toThrow("缺少通过");
    await record("manual");
    await expect(accept()).rejects.toThrow("缺少通过");
    await record("fail");
    await expect(close("pass")).rejects.toThrow("检查未通过");
    await expect(accept()).rejects.toThrow("检查未通过");
    // Reproduce the state left by the old completion route without weakening today's write rules.
    app.raw.query("UPDATE runs SET status='done' WHERE id=?").run(run_id);
    await expect(accept()).rejects.toThrow("检查未通过");
    app.raw.query("UPDATE runs SET status='running' WHERE id=?").run(run_id);
    batch_id=await batch();
    await record("pass");
    await expect(close("fail")).rejects.toThrow("检查未通过");
    await expect(close("pass",[{label:"别的成品",ref:"deliverables/other.json"}])).rejects.toThrow("与最新验收批次一致");
    await close("pass");
    await accept();
  } finally {app.raw.close();}
});

test("full coverage checks actual decoded frames and exact duration, but allows aligned export FPS", () => {
  const timeline={fps:30,scenes:[{dur:5},{dur:7}]};
  expect(() => assertFrozenVideoCoverage(timeline,{fps:30,frames:11,duration_seconds:11/30,start_seconds:0})).toThrow("帧数对账失败");
  expect(() => assertFrozenVideoCoverage(timeline,{fps:30,frames:12,duration_seconds:0.4,start_seconds:0})).not.toThrow();
  expect(() => assertFrozenVideoCoverage(timeline,{fps:60,frames:24,duration_seconds:0.4,start_seconds:0})).not.toThrow();
  expect(() => assertFrozenVideoCoverage(timeline,{fps:60,frames:24,duration_seconds:0.5,start_seconds:0})).toThrow("帧数对账失败");
});

test("both pools survive restart, and handoff preserves evidence while rejecting stale transfer and pinned writes", async () => {
  const directory=temp();
  let app=await createApplication(root,directory,false);
  try {
    const call=async (action:string,args:unknown) => (await app.call(action,args)).data;
    const {id:project_id}=await call("createProject",{name:"handoff",goal:"handoff",script:""}) as {id:number};
    const {id:run_id}=await call("createRun",{ scene_skip_reason: "仅测试执行单流程，无需制作画面",project_id}) as {id:number};
    const key="work";
    await call("planRunSteps",{run_id,steps:[{key,title:"双池交接"}]});
    await call("claimRun",{id:run_id,claimed_by:"A"});
    await call("startRun",{id:run_id});
    const read=async () => (await call("listRuns",{run_id}) as {runs:{steps:RunStep[];claimed_at:string;claimed_by:string;status:string}[]}).runs[0]!;
    const epoch=(await read()).claimed_at;
    const update=(status:string,extra={})=>call("updateRunStep",{run_id,key,status,note:"原始进度",evidence:"proof",...extra});
    await update("running");
    const activate={run_id,key,task:"qzvx-no-match"};
    await call("activateRunPool",{...activate,pool:"imagination"});
    await call("recordRunPoolResult",{run_id,key,result:{pool:"imagination",hypotheses:[],conclusion:"无召回"}});
    const {batch_id}=await call("addRunBatch",{run_id,outputs:[{label:"原件",ref:"deliverables/first.html"}]}) as {batch_id:string};
    await call("activateRunPool",{...activate,pool:"review",batch_id});
    await expect(update("completed")).rejects.toThrow("双池的实际结果");
    const transfer={run_id,expected_claimed_by:"A",expected_claimed_at:epoch,claimed_by:"B",reason:"前进程已退出"};
    await expect(call("handoffRun",transfer)).rejects.toThrow("小目标在执行");
    const next=await call("handoffRun",{...transfer,interrupt_running:true}) as {claimed_at:string};
    await expect(call("handoffRun",{...transfer,claimed_by:"C"})).rejects.toThrow("领取记录已变化");
    await expect(update("running",{expected_claimed_at:epoch})).rejects.toThrow("领取记录已变化");
    app.raw.close(); app=await createApplication(root,directory,false);
    const resumed=await read();
    expect(resumed).toMatchObject({status:"running",claimed_by:"B"});
    expect(resumed.steps[0]).toMatchObject({status:"waiting",evidence:"proof"});
    expect(stepPools(resumed.steps[0]!).map(pool=>[pool.activation.pool,pool.activation.batch?.id])).toEqual([["imagination",undefined],["review",batch_id]]);
    await update("running",{expected_claimed_at:next.claimed_at});
    await call("recordRunPoolResult",{run_id,key,result:{pool:"review",findings:[],conclusion:"已复查"}});
    await update("completed",{expected_claimed_at:next.claimed_at});
  } finally {app.raw.close();}
});
