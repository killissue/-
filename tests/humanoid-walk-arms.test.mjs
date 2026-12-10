import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Group } from 'three';
import { V, solveTwoBone, world } from '../integrations/humanoid-rig/rig.mjs';
import { solveWalkArm, sampleWalkArm, checkWalkArm } from '../integrations/humanoid-rig/walk-arms.mjs';

const sides=['left','right'];
const Y=V(0,1,0);
function fixture(yaw=0) {
  const actor=new Group(), torso=new Bone(), bones={};
  actor.position.set(1,0,-2);
  actor.rotation.y=yaw;
  torso.rotation.x=.045;
  actor.add(torso);
  for (const [i,side] of sides.entries()) {
    const sign=i?-1:1, s=new Bone(), e=new Bone(), h=new Bone();
    s.position.set(.30569*sign,.14245,0);
    e.position.x=.19923192*sign; h.position.x=.20369784*sign;
    torso.add(s); s.add(e); e.add(h);
    for (const [k,bone] of [['UpperArm',s],['LowerArm',e],['Hand',h]]) bones[side+k]=bone;
  }
  actor.updateMatrixWorld(true);
  return {actor,torso,bones};
}
function step(f,side,j,old=false) {
  const sign=side==='left'?1:-1;
  const swing=Math.sin(j/24/.65*Math.PI);
  const target=f.actor.localToWorld(V(.332*sign,-.122+.022*Math.cos(j/24/.65*2*Math.PI),.019+sign*.092*swing));
  const keys=['UpperArm','LowerArm','Hand'].map(k=>f.bones[side+k]);
  const status=old?solveTwoBone(...keys,target,V(sign*.10,-1,-.22).applyAxisAngle(Y,f.actor.rotation.y))
    :solveWalkArm(f.bones,f.torso,side,target);
  assert.equal(status.reached,true);
  assert.ok(world(f.bones[side+'Hand']).distanceTo(target)<1e-10);
  return sampleWalkArm(f.bones,f.torso,side);
}
test('旧摆臂在相同目标轨迹上可复现双肘翻向并拒绝验收',()=>{
  const f=fixture(-Math.PI/2);
  for(const side of sides){
    const r=checkWalkArm(Array.from({length:180},(_,i)=>step(f,side,i,true)),{minimumElbowOut:.261});
    assert.equal(r.passed,false);
    assert.ok(r.maxTurn>100);
    assert.ok(r.failures.some(x=>x.kind==='bend-flip'));
  }
});
test('新摆臂在四种朝向下保留手腕到位且不翻向',()=>{
  for(const yaw of [0,-Math.PI/2,Math.PI/2,Math.PI]){
    const f=fixture(yaw);
    for(const side of sides){
      const r=checkWalkArm(Array.from({length:180},(_,i)=>step(f,side,i)),{minimumElbowOut:.261});
      assert.equal(r.passed,true,JSON.stringify(r));
      assert.ok(r.maxTurn<10);
    }
  }
});
test('直接跳帧、倒序后重播，结果不依赖上一帧',()=>{
  const f=fixture(1.2);
  for(const side of sides){
    const a=step(f,side,63);
    for(const frame of [120,14,90,0])step(f,side,frame);
    const b=step(f,side,63);
    assert.ok(V(...a.bend).distanceTo(V(...b.bend))<1e-10);
    assert.ok(Math.abs(a.elbowOut-b.elbowOut)<1e-10);
  }
});
test('拒绝用走路解法处理抬手，验收不会忽略未定义弯向',()=>{
  const f=fixture(), p=f.torso.localToWorld(V(.31,.34,.17));
  assert.throws(()=>solveWalkArm(f.bones,f.torso,'left',p),/抬手/);
  const a=step(f,'left',0), b={...a,bend:[0,0,0]};
  assert.equal(checkWalkArm([a,b]).failures[0].kind,'undefined-bend');
  assert.ok(checkWalkArm([a,{...a,elbowOut:.20}],{minimumElbowOut:.261}).failures.some(x=>x.kind==='torso-clearance'));
});
