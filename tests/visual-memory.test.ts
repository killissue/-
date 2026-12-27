import {test,expect} from "bun:test";
import {visualMemory} from "../shared/visual-memory";
const scenes=[{scene:"a",start:0,end:10},{scene:"b",start:10,end:20}];
function sample(frame:number,extra={},view="front"){
  return {scene:frame<10?"a":"b",frame,view,entities:[{id:"actor",kind:"actor",state:"站立",position:[.4,.6],velocity:[.05,0],...extra}]};
}
const read=(samples:unknown[],focus="b")=>visualMemory({run:2,fps:30,samples},2,30,scenes,focus);
test("视觉记忆按实体预测下一帧位置，跨场可用但不回写未来状态",()=>{
 const frames=[sample(9),sample(10,{position:[.45,.6]}),sample(11,{position:[.9,.6],velocity:[-.1,0],state:"坐下"})];
 const report=read(frames);
 expect(report.comparisons[0]?.changes).toEqual([]);
 expect(report.comparisons[1]?.review).toEqual(["状态变化","位置跳变","运动反向"]);
 expect(read(frames,"a").lastSeen[0]?.frame).toBe(9);
});
test("换机位只比较状态，有意跳切保留变化证据，跨空帧不推断",()=>{
 const edit={position:[.9,.6],velocity:[-.1,0],state:"坐下"};
 expect(read([sample(9),sample(10,edit,"side")]).comparisons[0]?.review).toEqual(["状态变化"]);
 const cut=read([sample(9),sample(10,{...edit,intent:"跳切"})]).comparisons[0];
 expect(cut?.review).toEqual([]);
 expect(cut?.changes).toHaveLength(3);
 expect(read([sample(8),sample(10,edit)]).comparisons[0]?.changes).toEqual([]);
 expect(read([sample(9,{exit:true}),sample(10)]).comparisons).toEqual([]);
});
test("拒绝过期执行单、错误帧、坐标越界及重复标识",()=>{
 const s=sample(10);
 expect(()=>read([s,s])).toThrow();
 expect(()=>read([{...s,scene:"a"}])).toThrow();
 expect(()=>read([sample(10,{position:[-1,0]})])).toThrow();
 expect(()=>read([{...s,entities:s.entities.concat(s.entities)}])).toThrow();
 expect(()=>visualMemory({run:3,fps:30,samples:[s]},2,30,scenes,"a")).toThrow();
});

test("同机位识别可见数量变化，未报告数量不等于零",()=>{
 const group={kind:"group",id:"fruit",count:5};
 const report=read([sample(9,group),sample(10,{...group,count:10}),sample(11,{...group,count:undefined})]);
 expect(report.comparisons[0]?.review).toContain("可见数量变化");
 expect(report.comparisons[1]?.review).not.toContain("可见数量变化");
});
