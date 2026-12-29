import {test,expect} from "bun:test";
import {mkdtempSync,writeFileSync,readFileSync,rmSync,existsSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {spawnSync} from "node:child_process";
const root=resolve(import.meta.dir,".."), cli="integrations/reference-toon/cli.py";
const python=process.env.FORMA_PYTHON_BIN || (process.platform==="win32"?"python":"python3");
const execute=(args,env=process.env)=>spawnSync(python,[cli,...args],{cwd:root,encoding:"utf8",env,timeout:15000});
test("reference drawing route validates bounded data, keeps creative choices voluntary, never auto-installs",()=>{
 const dir=mkdtempSync(join(tmpdir(),"forma-reference-toon-"));
 try{
  writeFileSync(join(dir,"pose.png"),"structural fixture, media headers are checked at render");
  const asset={id:"p",file:"pose.png",kind:"pose",character:"hero",source:"test fixture",license:"test"};
  const plan={schema:"forma-reference-toon/v1",frames:24,assets:[asset],shots:[{at:0,background:"#FAFAFA",poses:[{at:0,asset:"p"}]}]};
  const path=join(dir,"plan.json");
  function validate(data){writeFileSync(path,JSON.stringify(data));return execute(["validate","--input",path]);}
  const valid=validate(plan);
  expect(valid.status).toBe(0);expect(JSON.parse(valid.stdout)).toEqual({valid:true,frames:24,assets:1});
  expect(validate({...plan,frames:481}).status).not.toBe(0);
  expect(validate({...plan,assets:[{...asset,file:"../pose.png"}]}).status).not.toBe(0);
  expect(validate({...plan,shots:[{...plan.shots[0],poses:[{at:1,asset:"p"}]}]}).status).not.toBe(0);
  expect(validate({...plan,shots:[{...plan.shots[0],poses:[{at:0,asset:"p",settle:[[80,80,12,39,39]]}]}]}).status).not.toBe(0);
  expect(validate({...plan,shots:[{...plan.shots[0],poses:[{at:0,asset:"p",script:"arbitrary.py"}]}]}).status).not.toBe(0);
  expect(validate({...plan,mouth_events:[{at:3,shape:"wrong"}]}).status).not.toBe(0);
  expect(validate({...plan,blinks:[{at:22}]}).status).not.toBe(0);
  // Probe with the upstream location explicitly not configured.
  const env={...process.env};delete env.FORMA_TOON_ROOT;
  const probe=execute(["probe"],env);expect(probe.status).toBe(0);expect(JSON.parse(probe.stdout).ready).toBe(false);
  const output=join(dir,"out");
  validate(plan);
  expect(execute(["render","--input",path,"--output",output],env).status).not.toBe(0);
  expect(existsSync(output)).toBe(false);
  expect(readFileSync(join(root,"shared/capabilities/forma-route-reference-toon-2d.json"),"utf8")).toBe(readFileSync(join(root,"scripts/capabilities/forma-route-reference-toon-2d.json"),"utf8"));
 }finally{rmSync(dir,{recursive:true,force:true})}
});
