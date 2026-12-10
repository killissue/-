import assert from 'node:assert/strict';
import test from 'node:test';
import {V} from '../integrations/humanoid-rig/rig.mjs';
import {auditCarry,findBendFlips} from '../integrations/humanoid-rig/carry-action.mjs';

const make=(i,b)=>({index:i,bend:[b,0,0],armLength:1});
test('接近伸直时的微小反向不误判为内翻',()=>{
 const r=findBendFlips([make(0,.001),make(1,-.001)]);
 assert.deepEqual(r.failures,[]);
 assert.deepEqual(r.weak,[0,1]);
});
test('真实内翻不能借伸直一帧逃过检查',()=>{
 const r=findBendFlips([make(0,.28),make(1,.001),make(2,-.28)]);
 assert.equal(r.failures[0].kind,'elbow-flip');
 assert.equal(r.failures[0].index,2);
 assert.equal(r.failures[0].prior,0);
});
function fixture(){
 return Array.from({length:5},(_,i)=>{
   const table=V(.31,.8,.31),palm=table.clone().add(V(0,Math.max(0,i-2)*.02,0));
   return {time:i/24,owner:i<2?'table':'hand',cup:(i<2?table:palm).clone(),palm,table,reached:[true,true,true,true],
     feet:[1,-1].map(sign=>({actual:V(sign*.12,0,0),goal:V(sign*.12,0,0),planted:true})),
     elbows:[make(i,.12),make(i,.12)]};
 });
}
test('连续动作一次交接，两侧支撑目标稳定',()=>{
 const r=auditCarry(fixture());assert.equal(r.ok,true);assert.equal(r.handoffs,1);
});
test('报告具体坏帧，不让脚滑、杯提前动、拿起跳变或握点偏移静默通过',()=>{
 const f=fixture();
 f[1].cup.y+=.027; f[2].cup.y+=.052; f[3].feet[0].actual.x+=.025;
 const r=auditCarry(f);assert.equal(r.ok,false);
 for(const [frame,kind] of [[1,'table-drift'],[2,'handoff'],[2,'grip-slip'],[3,'support-slide']]){
   assert.ok(r.failures.some(x=>x.index===frame&&x.kind===kind),kind);
 }
});
test('交接前没站稳或缺失交接不通过',()=>{
 const f=fixture();f[2].feet[0].planted=false;
 assert.ok(auditCarry(f).failures.some(x=>x.kind==='handoff-without-stop'));
 assert.ok(auditCarry(f.slice(2)).failures.some(x=>x.kind==='expected-one-handoff'));
});

test('低于桌面安全抬升时不允许转身',()=>{
 const f=fixture();
 assert.ok(auditCarry(f,{minLift:.035,turnStart:.08}).failures.some(x=>x.index===2&&x.kind==='turn-before-lift'));
});
