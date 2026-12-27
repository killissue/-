import {expect,test} from "bun:test";
import {acceptanceBlocker,deliveryOutputs} from "../client/src/review/delivery-state";

test("latest preview never borrows older media or final attachments",()=>{
 const old={outputs:["old.mp4","poster.png"]},current={outputs:["index.html"]};
 expect(deliveryOutputs([old,current],["final.mp4"])).toEqual(current.outputs);
 expect(deliveryOutputs([old,{outputs:[]}],old.outputs)).toEqual([]);
 expect(deliveryOutputs([],old.outputs)).toEqual(old.outputs);
});

test("delivery prompts distinguish missing evidence, annotation replies and superseded batches",()=>{
 type Run=Parameters<typeof acceptanceBlocker>[0];
 const run={status:"running",steps:[],check_results:[],checks:["画面检查"],check_scope:"run",
   workflow:{phase:"review"},batches:[{id:"b2",outputs:[{ref:"clip.mp4"}],checks:[]}]} as unknown as Run;
 const batch=run.batches[0]!;
 expect(acceptanceBlocker(run,{...batch,id:"b1"})).toContain("历史");
 expect(acceptanceBlocker(run,batch)).toContain("必验依据");
 const verified={...batch,checks:[{check:"画面检查",result:"pass" as const,note:"已核对",evidence:"clip.mp4"}]};
 expect(acceptanceBlocker(run,verified)).toBeNull();
 expect(acceptanceBlocker({...run,addressed_annotation_count:1},verified)).toContain("确认批注");
 expect(acceptanceBlocker({...run,status:"done",outputs:[]},verified)).toContain("不一致");
 expect(acceptanceBlocker(run,{...verified,checks:[{...verified.checks[0]!,evidence:""}]})).toContain("必验依据");
});
