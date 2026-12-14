import {expect,test} from "bun:test";
import {anchor,commands,parse,resolveProgram,rebaseProgram,completions,programSchema} from "../client/src/script-program";
import {reviewTextLocally,reviewText} from "../server/src/text-assist";
import {textAssistRequestSchema} from "../shared/text-assist";

const at=anchor("甲乙丙",{start:1,end:2});
const change={id:"1",code:"@改 #记录 精简",at};
const source={id:"2",code:"#记录 现场原话",at:null};
test("指令与资料名分开，批注和引用的文本不解析成动作",()=>{
  expect(new Set(commands.map(c=>c.ink)).size).toBe(commands.length);
  expect(parse("// @改 #记录 不执行")).toMatchObject({action:"comment",refs:[]});
  expect(parse("@执行 删除").error).toBeTruthy();
  expect(parse("#记录 @查 #别处")).toMatchObject({action:"source",refs:[]});
  expect(parse("@改 #记录 #记录 精简")).toMatchObject({refs:["#记录"],message:"精简"});
});
test("改稿后原句迁移，缺资料、歧义或删除原文时提示重挂",()=>{
  expect(resolveProgram(rebaseProgram([change,source],"甲乙丙","前言甲乙丙"),"前言甲乙丙")[0]).toMatchObject({span:{start:3,end:4},refs:[source.code],error:""});
  expect(resolveProgram([change],"甲乙丙")[0]?.error).toContain("缺少");
  for(const text of ["甲乙丙甲乙丙","甲丙"]) expect(resolveProgram([change,source],text)[0]?.error).toBe("待重新关联");
});
test("改掉一处重句不会把 @保留 或 @查 转绑到另一处，保留手动重挂和精确撤销",()=>{
  const before="甲说：信号还在。乙问：信号还在？";
  const after="甲说：已经收到了。乙问：信号还在？";
  const bind=anchor(before,{start:3,end:7});
  const entries=[{id:"1",code:"@保留",at:bind},{id:"2",code:"@查 核对",at:bind}];
  expect(resolveProgram(entries,before).map(row=>row.span?.start)).toEqual([3,3]);
  const persisted=programSchema.parse(JSON.parse(JSON.stringify(rebaseProgram(entries,before,after))));
  expect(resolveProgram(persisted,after).map(({span,error})=>[span,error])).toEqual([
    [null,"待重新关联"],[null,"待重新关联"],
  ]);
  expect(resolveProgram(persisted,before).map(row=>row.span?.start)).toEqual([3,3]);
  const {document:_legacy,...legacy}=bind;
  expect(resolveProgram([{...entries[0]!,at:legacy}],after)[0]?.span).toBeNull();
});
test("相邻同句删掉一个，不能假定保留下来的是受保护的那个",()=>{
  const before="信号还在。信号还在。", after="信号还在。";
  const entries=[{id:"1",code:"@保留",at:anchor(before,{start:0,end:4})}];
  expect(resolveProgram(rebaseProgram(entries,before,after),after)[0]?.error).toBe("待重新关联");
});
test("在选段外编辑会跟随移动；选段内部改字则需重挂",()=>{
  const original="前文。信号还在。后文。";
  const entries=[{id:"1",code:"@保留",at:anchor(original,{start:3,end:7})}];
  const withPrefix="标题。"+original;
  const moved=rebaseProgram(entries,original,withPrefix);
  expect(resolveProgram(moved,withPrefix)[0]?.span).toEqual({start:6,end:10});
  const revised=withPrefix.replace("还在","已断");
  expect(resolveProgram(rebaseProgram(moved,withPrefix,revised),revised)[0]?.span).toBeNull();
});
test("保护范围阻止相交改写，仍可查证",()=>{
  const lock={id:"3",code:"@保留",at:anchor("甲乙丙",{start:0,end:2})};
  const rows=resolveProgram([change,source,lock,{...change,id:"4",code:"@查 #记录 核对"}],"甲乙丙");
  expect(rows[0]?.error).toContain("保护");expect(rows[3]?.error).toBe("");
});
test("定向处理传入要求与引用，离线时不冒充执行成功",async()=>{
  const request=textAssistRequestSchema.parse({mode:"diagnose",selected:"乙",before:"甲",after:"丙",style:"",
    direction:{instruction:"核对采访",materials:[source.code]}});
  let seen="";
  await reviewText(request,new AbortController().signal,[],async prompt=>{seen=prompt;return {notice:"offline"};});
  expect(seen).toContain("核对采访");expect(seen).toContain(source.code);
  expect(reviewTextLocally(request).notice).toContain("未执行");
  expect(reviewTextLocally({...request,mode:"rewrite"}).rewrite).toBeNull();
});
test("补全仅显示已注册的命令和本项目资料",()=>{
  const rows=resolveProgram([source],"");
  expect(completions("@",rows).map(r=>r.label)).toEqual(["@查","@改","@保留"]);
  expect(completions("@查 #记",rows)[0]?.value).toBe("@查 #记录 ");
  expect(completions("// #",rows)).toHaveLength(0);
});
