import {expect,test} from "bun:test";
import {layoutSketchChart,applySketchChartLayouts} from "../shared/sketch-chart";
import {layoutSketchGroup} from "../shared/sketch-group-layout";
import {sketchDocumentSchema,type SketchDocument} from "../shared/design-sketch";
const data=[{label:"A",value:10},{label:"B",value:20},{label:"C",value:0},{label:"D",value:-10}];
const args={idPrefix:"sales",aspect:"wide" as const,region:{x:6,y:10,w:88,h:80},data};
test("柱图数据生成普通元素，正负采用统一零线，零值不伪造柱高",()=>{
 const a=layoutSketchChart(args);
 expect(a.targets).toEqual(["sales-bar-0","sales-bar-1","sales-bar-3"]);
 const bar=a.shapes.find(s=>s.id==="sales-bar-0")!,double=a.shapes.find(s=>s.id==="sales-bar-1")!;
 const negative=a.shapes.find(s=>s.id==="sales-bar-3")!;
 expect(double.h).toBeCloseTo(bar.h*2,7);
 expect(bar.y+bar.h).toBeCloseTo(a.domain.zero,7);
 expect(negative.y).toBeCloseTo(a.domain.zero,7);
 const changed=layoutSketchChart({...args,data:[{label:"A",value:5},...data.slice(1)]});
 expect(changed.shapes.find(s=>s.id===bar.id)?.h).toBeCloseTo(bar.h/2,7);
 const tiny=layoutSketchChart({...args,data:[{label:"A",value:.001},...data.slice(1)]});
 expect(tiny.shapes.find(s=>s.id===bar.id)?.kind).toBe("line");
 expect(tiny.warnings).toHaveLength(1);
 expect(tiny.shapes.find(s=>s.id==="sales-value-0")?.text).toBe("0.001");
 const precise=layoutSketchChart({...args,data:[{label:"A",value:10.012345678},...data.slice(1)]});
 expect(precise.shapes.find(s=>s.id==="sales-value-0")?.text).toBe("10.012345678");
});
test("图表声明只追加到指定关键帧，重复 ID 拒绝，不污染原稿",()=>{
 const doc:SketchDocument={title:"图表",anchor:null,aspect:"wide",fps:30,frames:100,keyframes:[
  {id:"frame-0",frame:0,background:"#101820",lockBackground:false,note:"",shapes:[]} ]};
 const {aspect:_aspect,...layout}=args;
 const result=applySketchChartLayouts(doc,[{frame_id:"frame-0",layout}]);
 expect(sketchDocumentSchema.safeParse(result).success).toBe(true);
 expect(doc.keyframes[0]!.shapes).toHaveLength(0);
 expect(()=>applySketchChartLayouts(result,[{frame_id:"frame-0",layout}])).toThrow("ID 已存在");
});
test("组移动复用画布放置规则并保持相对位置，稳定动作目标，不动锁定元素",()=>{
 const chart=layoutSketchChart(args),group=chart.shapes.filter(s=>chart.targets.includes(s.id));
 const moved=layoutSketchGroup(group,{x:35,y:45});
 expect(moved.targets).toEqual(chart.targets);
 expect(moved.shapes[1]!.x-moved.shapes[0]!.x).toBeCloseTo(group[1]!.x-group[0]!.x,7);
 expect(moved.shapes[1]!.y-moved.shapes[0]!.y).toBeCloseTo(group[1]!.y-group[0]!.y,7);
 expect(()=>layoutSketchGroup([{...group[0]!,locks:{...group[0]!.locks,position:true}}],{x:30,y:30})).toThrow("锁定");
});
