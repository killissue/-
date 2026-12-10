import {expect,test} from "bun:test";
import {jointDecision,jointLoopCommand,jointLoopSpec,type JointMetrics} from "../shared/joint-debug-loop";
import {JointDebugLoop} from "../runtime/joint-debug-loop";

const m=(missed:number,extra:Partial<JointMetrics>={}):JointMetrics=>({
  samples:100,missed,poseChanged:0,contactDrift:0,outsideReference:0,...extra,
});
test("只在证据同口径且保护项没有退步时保留试验结果",()=>{
  expect(jointDecision(m(12),null)).toBe("improved");
  expect(jointDecision(m(9),m(12))).toBe("improved");
  expect(jointDecision(m(9),m(9))).toBe("unchanged");
  expect(jointDecision(m(11),m(9))).toBe("regressed");
  expect(jointDecision(m(0,{contactDrift:.2}),m(9))).toBe("regressed");
  expect(jointDecision(m(0,{outsideReference:1}),m(9))).toBe("regressed");
  expect(jointDecision(m(0,{poseChanged:1}),m(9))).toBe("regressed");
  expect(jointDecision(m(0,{samples:0}),null)).toBe("unverified");
  expect(jointDecision(m(0,{samples:95}),m(9))).toBe("unverified");
  expect(jointDecision(m(0),m(9))).toBe("goal");
});
test("循环上限不是生产模式的重试次数，且不能提交任意命令",()=>{
  expect(jointLoopSpec.maxRounds).toBe(3);
  expect(jointLoopCommand.safeParse({action:"start",run_id:1,baseline:"fault",command:["echo"]}).success).toBe(false);
  expect(jointLoopCommand.safeParse({action:"stop",run_id:1,id:"../out"}).success).toBe(false);
});
test("正式或已结束的执行单不会开始试验",async()=>{
  for(const [mode,active] of [["production",true],["debug",false]] as const) {
    const loop=new JointDebugLoop({root:"",data:"",state:async()=>({mode,active,token:"a"})});
    await expect(loop.command({action:"start",run_id:1,baseline:"fault"})).rejects.toThrow("只有未结束的调试执行单");
  }
});
