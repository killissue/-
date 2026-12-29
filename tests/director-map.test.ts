import {test,expect} from "bun:test";
import {directorMap,directorMapCoverage,preflight,compareIdeas,handoffs} from "../shared/director-map";
test("分镜与冻结场景共用时间，复用不阻断",()=>{
 const items=directorMap([
 {id:1,slug:"a",title:"起",camera:"推",material:"树",dur_frames:25},
 {id:"b",title:"转",camera:"拉",sound:"通过变化形成",dur:50},
 {id:"c",title:"合",material:"树",dur:25}
 ],25);
 expect(items.map(x=>x.start)).toEqual([0,25,75]);
 expect(items[1]!.neighbors).toEqual(["a","c"]);
 expect(items[1]!.changes).toEqual(["机位"]);
 expect(items[1]!.question).toContain("起因");
 expect(items[2]!.echoes).toEqual(["素材同第 1 场"]);
 expect(items[2]).not.toHaveProperty("checks");
 expect(directorMap([],30)).toEqual([]);
});

test("预检按句隔离构思、保留疑问与多种可能，不生成验收项",()=>{
 const scene=Object.freeze({id:3,title:"样本",sound:"“是不是？”五枚硬币的数量保持不变。共享记录便能够协作。"});
 const result=preflight(scene);
 expect(result.beats.map(b=>b.quote)).toEqual(["“是不是？”","五枚硬币的数量保持不变。","共享记录便能够协作。"]);
 expect(result.beats[2]?.ideas).toHaveLength(2);
 expect(preflight(scene,2,"左右并排").beats[0]?.ideas[0]?.risk).toContain("不同样本");
 expect(preflight(scene,2,"连续移动，有编号").beats[0]?.ideas[0]?.risk).toContain("身份线索");
 expect(result).not.toHaveProperty("checks");
 expect(()=>preflight(scene,0)).toThrow();
 expect(()=>preflight(scene,4)).toThrow();
 expect(()=>preflight(scene,undefined,"分屏")).toThrow();
});
test("没有声音栏可用意图，无内容不编造台词",()=>{
 const scene={id:"s",title:"风"};
 expect(preflight(scene).beats).toEqual([]);
 expect(preflight({...scene,sound:"有没有一种可能，环境塑造了我们？"}).beats[0]?.ideas).toHaveLength(2);
 expect(preflight({...scene,why:"是否有风？"}).beats[0]?.ideas[0]?.risk).toContain("假设");
 expect(preflight({...scene,sound:"两个孩子不会游泳。"}).beats[0]?.ideas).toEqual([]);
});

test("多方案支持暂缓、合并和放弃，不替模型评分或自动采用",()=>{
 const input={id:1,title:"果实",sound:"五枚果实的数量保持不变。"};
 const routes=["两组并排","逐个编号"].map(concept=>({name:concept,concept,strength:"可比",risk:"混淆",probe:"静音"}));
 const opts={quote:input.sound,routes};
 const result=compareIdeas(input,1,opts);
 expect(result.selection).toBeNull();
 expect(result.routes[0]?.hints).not.toEqual(result.routes[1]?.hints);
 expect(result.routes[0]).not.toHaveProperty("score");
 for(const names of [[],["两组并排"],["逐个编号","两组并排"]]){
   const selection={names,reason:"测试"};
   expect(compareIdeas(input,1,{...opts,selection}).selection?.next).toHaveLength(names.length);
 }
 expect(()=>compareIdeas(input,1,{...opts,quote:"其他句子"})).toThrow();
 expect(()=>compareIdeas(input,1,{...opts,selection:{names:["未知"],reason:"测试"}})).toThrow();
 expect(()=>compareIdeas(input,1,{...opts,routes:[...routes,...routes]})).toThrow();
});

test("衔接预检覆盖前后场景与句内指代，保留原句与来源",()=>{
 const rows=[{id:1,slug:"a",title:"起",sound:"旧句。五枚果实。"},
 {id:"b",title:"承",sound:"而当这种数量被记录下来。于是可以复核。"},
 {id:3,title:"转",why:"对照账页。"}];
 const all=handoffs(rows,"b");
 expect(all.cuts.map(c=>c.crossScene)).toEqual([true,false,true]);
 expect(all.cuts[0]?.from.quote).toBe("五枚果实。");
 expect(all.cuts[0]?.prompts[0]).toContain("这种");
 expect(all.cuts[2]?.to.source).toBe("分镜意图");
 expect(handoffs(rows,"b",1).cuts).toHaveLength(2);
 expect(handoffs(rows,"a",1).cuts).toHaveLength(1);
 expect(()=>handoffs(rows,"a",3)).toThrow();
 expect(()=>handoffs(rows,"missing")).toThrow();
 expect(handoffs([rows[0]!,{id:"empty",title:"空镜"},rows[2]!],"empty").cuts).toEqual([]);
});

test("覆盖标注区分未填写与没有，只计数不打分",()=>{
 const rows=Array.from({length:6},(_,i)=>({id:i+1,title:"场"+(i+1),why:"意图",dur:90}));
 const coverage=directorMapCoverage(rows);
 expect(coverage.scenes).toBe(6);
 expect(coverage.fields.intent).toEqual({label:"意图",filled:6,total:6});
 expect(coverage.fields.sound.filled).toBe(0);
 expect(coverage.fields.duration.filled).toBe(6);
 expect(coverage.empty_fields).toEqual(["声音","机位","动作","素材"]);
 expect(coverage.note).toContain("不表示成片没有");
 expect(coverage).not.toHaveProperty("score");
 const mixed=directorMapCoverage([{id:1,title:"a",sound:"词",camera:" 推 "},{id:2,title:"b",sound:"  ",dur_frames:0}]);
 expect(mixed.fields.sound.filled).toBe(1);
 expect(mixed.fields.camera.filled).toBe(1);
 expect(mixed.fields.duration.filled).toBe(0);
 expect(directorMapCoverage([]).empty_fields).toEqual([]);
});
