import { expect, test } from "bun:test";
import { buildReverseSkill, skillCover, packageSummary, validSkillName, type ReversePacket } from "../shared/reverse-package";

const source={id:"f".repeat(64),start:0,end:2};
const mark={id:source.id,basis:"media" as const,second:1};
const rule="变化时保留同一个参照物";
function packet():ReversePacket {
  return {
    schema:"director-reverse-distillation/v1",title:"对比演示",roi_format:"比例",script:"可选文稿",
    references:[{id:source.id,title:"样本.mp4",duration:2}],studies:[],
    scenes:[{id:"a",title:"大小",source,style_goals:{keep:rule,intent:"比较大小",camera:"",style:"",material:"",avoid:""},
      production:{motion:"",sound:""},focus:[
        {name:"a",frame:30,in_source_range:true,source_mark:mark,note:"参照物",prompt:"关注位置"},
        {name:"b",frame:90,in_source_range:false,source_mark:{...mark,second:3},note:"已失效",prompt:""},
      ]}],
  };
}

test("一条手法可追溯到多段，排除失效标记和未勾选的文稿",()=>{
  const p=packet();
  p.scenes.push({...p.scenes[0]!,id:"b",focus:[]});
  const summary=packageSummary(p);
  expect(summary.candidates.length).toBe(1);
  expect(summary.candidates[0]!.scenes.length).toBe(2);
  expect(summary.prompts).toBe(1);
  expect(()=>buildReverseSkill(p,"demo","visual")).toThrow();
});

test("剧本和画面的导出彼此隔离，原片语句、标注和镜头顺序不作为创作模版",()=>{
  const p=packet();
  const profile=(kind:"script"|"visual",title:string)=>({
    kind,clipId:source.id,name:title,description:"跨题材示例",rules:[{
      group:"示例",title,when:"需要比较",apply:"使用清楚的参照",avoid:"照搬",check:"对照",times:[[0,1] as [number,number]],
    }],
  });
  p.styles={visual:profile("visual","轮廓层次"),script:profile("script","短句节奏")};
  for(const kind of ["visual","script"] as const) {
    const files=buildReverseSkill(p,"demo-"+kind,kind).files;
    const other=kind==="script"?"轮廓层次":"短句节奏";
    expect(JSON.stringify(files)).not.toContain(other);
    expect(JSON.stringify(files)).not.toContain(p.script);
    expect(JSON.stringify(files)).not.toContain(rule);
    expect(JSON.stringify(files)).not.toContain("关注位置");
    expect(files["references/skill-map.html"]).toContain(p.styles[kind]!.name);
    expect(files["references/methods.md"]).toContain(p.styles[kind]!.name);
    expect(JSON.parse(files["references/evidence.json"]).rules[0].ranges).toEqual([[0,1]]);
  }
});

test("封面选取本片证据中的有效标注，缺少标注时使用手法区间中点",()=>{
  const p=packet();
  p.styles={visual:{kind:"visual",clipId:source.id,name:"试验",description:"片段",rules:[{
    group:"画面",title:"明暗",when:"开头",apply:"显形",avoid:"重复",check:"色差",times:[[.2,1.6]]
  }]}};
  const focus=p.scenes[0]!.focus;
  const marked={...focus[0]!,source_mark:{...mark,roi:[0,0,1,1] as [number,number,number,number]}};
  focus.push(marked,{...marked,source_mark:{...marked.source_mark,second:.9,id:"0".repeat(64)}},
    {...marked,in_source_range:false,source_mark:{...marked.source_mark,second:.9}});
  expect(skillCover(p,"visual")?.second).toBe(1);
  expect(skillCover(p,"script")).toBeUndefined();
  p.scenes=[];
  expect(skillCover(p,"visual")?.second).toBeCloseTo(.9);
  expect(buildReverseSkill(p,"demo","visual",true).files["SKILL.md"]).not.toContain("preview.jpg");
});

test("只有已确认、有对照试验且证据可核对的研究可标为已验证",()=>{
  const p=packet();
  p.studies.push({
    id:1,title:"保持参照",status:"verified",evidence:{available:false},observations:[],strengths:null,
    trial:{run_id:2,source,mark,outputs:[],trial:{
      stage:"visual",rule,check:"对比前后位置",scene_id:"a",transfer_scene_id:"z",
      source_mark_name:"a",baseline_batch_id:"a",accepted_batch_id:"b",transfer_baseline_batch_id:"c",
      transfer_batch_id:"d",variable:"背景",held_constant:["主体"],original_subject:"车",transfer_subject:"船",
    }},
  });
  const study=p.studies[0]!;
  expect(packageSummary(p).verified.length).toBe(0);
  expect(packageSummary(p).candidates.length).toBe(1);
  study.evidence={available:true};
  study.status="draft";
  expect(packageSummary(p).verified.length).toBe(0);
  study.status="verified";
  expect(packageSummary(p).verified.length).toBe(1);
  expect(packageSummary(p).candidates.length).toBe(0);
  expect(()=>buildReverseSkill(p,"demo","script")).toThrow();
  delete study.trial;
  expect(packageSummary(p).verified.length).toBe(0);
});

test("拒绝空项目和不安全的包名",()=>{
  const p=packet();
  for(const name of ["","../demo","a--b","-test","a/b","con","a".repeat(64)]) {
    expect(validSkillName(name)).toBe(false);
    expect(()=>buildReverseSkill(p,name,"visual")).toThrow();
  }
  p.scenes=[];
  expect(()=>buildReverseSkill(p,"demo","visual")).toThrow();
});
