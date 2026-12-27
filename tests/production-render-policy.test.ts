import { test, expect } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { chooseProductionRenderer,validateProductionRenderer } from "../shared/production-render-policy.mjs";

async function runNode(args:string[],env=process.env){
  const node=Bun.which("node");
  if(!node)throw new Error("Node.js not found");
  const child=Bun.spawn([node,...args],{cwd:resolve(import.meta.dir,".."),env,
    stdout:"pipe",stderr:"pipe",signal:AbortSignal.timeout(10000)});
  const [status,stdout,stderr]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
  return {status,stdout,stderr};
}

test("SVG is the flat default; footage and particles have a separate compositing route",()=>{
  expect(chooseProductionRenderer({}).primary).toBe("svg");
  expect(chooseProductionRenderer({raster_content:true})).toMatchObject({mode:"composite",primary:"raster",overlay:"svg",model_required:false});
});
test("Any actual depth requirement takes precedence over preferred styles or raster layers",()=>{
  for(const name of ["solid_subject","viewpoint_change","depth_relationships","spatial_lighting"]){
    const intent={[name]:true,raster_content:true};
    expect(chooseProductionRenderer(intent)).toMatchObject({mode:"model3d",primary:"three",overlay:"svg",model_required:true});
    expect(()=>validateProductionRenderer({intent,engine:"svg"})).toThrow("必须以三维模型制作");
    for(const engine of ["three","blender","mesh"] as const)expect(validateProductionRenderer({intent,engine}).engine).toBe(engine);
  }
  expect(()=>chooseProductionRenderer({solid_subject:"false"})).toThrow();
  expect(()=>chooseProductionRenderer({sideways:true})).toThrow();
});
test("CLI exposes the production policy and executor rejects an invalid declared job before it starts",async()=>{
  const plan=await runNode(["scripts/director.mjs","render-stack","--intent",'{"solid_subject":true}']);
  expect(plan.status,plan.stderr).toBe(0);
  expect(JSON.parse(plan.stdout).primary).toBe("three");
  const root=testDir("reject-faux-3d"),spec=resolve(root,"spec.json"),ran=resolve(root,"ran");
  writeFileSync(spec,JSON.stringify({run_id:1,key:"fake",tool:"node",note:"test",result:"test",cwd:root,
    command:["node","-e",`require("fs").writeFileSync(${JSON.stringify(ran)},"started")`],
    rendering:{intent:{solid_subject:true},engine:"svg"}}));
  const response=await runNode(["scripts/execute-goal.mjs",spec],{...process.env,DIRECTOR_URL:"http://127.0.0.1:1"});
  expect(response.status).not.toBe(0);
  expect(response.stderr).toContain("必须以三维模型制作");
  expect(existsSync(ran)).toBe(false);
});
