import {test} from "bun:test";
import assert from "node:assert/strict";
import {packFingerprint} from "../server/src/actions/lib/hash";
import {routeHistory} from "../server/src/actions/lib/route-history";
import {matchCapabilityNeeds,type CapabilityProvider,type CapabilityQuery} from "../shared/capability-match";

test("规划指纹覆盖意图、明确要求与镜头关系，忽略已消费反馈及无关语义版本",()=>{
  const base={project:{goal:"风"},fps:24,scenes:[{id:"s",dur:24}]};
  const fp=(extra:object)=>packFingerprint({...base,...extra});
  assert.ok(fp({}));
  for(const key of ["creative_intent","creative_requirements","render_relations"]){
    assert.notEqual(fp({[key]:{revision:1,text:"a"}}),fp({[key]:{revision:1,text:"b"}}));
    assert.notEqual(fp({}),fp({[key]:{revision:1}}));
  }
  assert.equal(fp({}),fp({review_feedback:[{review_id:1}]}));
  assert.equal(fp({semantic:{revision:1,label:"风"}}),fp({semantic:{revision:2,label:"风"}}));
});

function sample(digest:string,result:"pass"|"fail",accepted=false) {
  const choice={slug:"g",version:"v1",route:"draw",need:"ink"};
  return {steps:[{key:"scene",status:"completed",usage:[choice],
    capability_plan:{choices:[choice],query:{needs:[{key:"ink"}]}},
    technical_probes:[{digest,review:{result}}]}],
    batches:accepted?[{reviewed_at:"now",capability_evidence:[
      {goal_key:"scene",need:"ink",kind:"visual-review",digest}]}]:[]} as unknown as Parameters<typeof routeHistory>[0][number];
}

test("同一视频不重复加分，跨版本不继承，缺使用回报或混用时保持中性",()=>{
  const samples=["1","2","3"].map(id=>sample(id,"pass"));
  assert.equal(routeHistory([...samples.slice(0,2),samples[0]!])("g","v1").size,0);
  assert.equal(routeHistory(samples)("g","v2").size,0);
  assert.equal(routeHistory(samples)("g","v1").get("draw"),5/7);
  samples[0]!.steps[0]!.usage=[];
  assert.equal(routeHistory(samples)("g","v1").size,0);
  const mixed=sample("4","pass");
  mixed.steps[0]!.capability_plan!.choices.push({...mixed.steps[0]!.capability_plan!.choices[0]!,slug:"other"});
  assert.equal(routeHistory([...samples,mixed])("g","v1").size,0);
});

test("同等条件先排序再截断，硬性约束和用户排除始终优先",()=>{
  const score=routeHistory(["1","2","3"].map(id=>sample(id,"fail",true)));
  const providers:CapabilityProvider[]="abcdefg".split("").map(slug=>({
    slug,name:slug,version:"v1",status:"wired",routeScores:score(slug,"v1"),
    contracts:[{id:"draw",effect:"planar-graphics",dimension:"2d",mode:"authored",
      accepts:[],produces:["svg"],gives:"图",applies_when:"绘图",boundary:"平面",check:"检查"}]
  }));
  const query:CapabilityQuery={exclude:[],needs:[{key:"ink",subject:"墨",effect:"planar-graphics",
    dimension:"2d",mode:"authored",inputs:[],outcome:"绘图",priority:"required"}]};
  const slugs=()=>matchCapabilityNeeds(query,providers).results[0]!.candidates.map(c=>c.slug);
  assert.deepEqual(slugs(),["g","a","b","c","d","e"]);
  query.exclude=["g"];
  assert.ok(!slugs().includes("g"));
  query.exclude=[];
  providers[6]!.contracts[0]!.accepts=["missing"];
  assert.ok(!slugs().includes("g"));
  assert.equal(routeHistory(["a","b","c"].map(id=>sample(id,"fail")))("g","v1").get("draw"),2/7);
});
