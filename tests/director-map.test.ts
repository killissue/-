import {test,expect} from "bun:test";
import {directorMap} from "../shared/director-map";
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
