import { test, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { testDir } from "../scripts/lib/test-work.mjs";
import { chooseProductionRenderer,validateProductionRenderer } from "../shared/production-render-policy.mjs";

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
test("CLI exposes the production policy and executor rejects an invalid declared job before it starts",()=>{
  const plan=spawnSync("node",["scripts/director.mjs","render-stack","--intent",'{"solid_subject":true}'],{encoding:"utf8",timeout:10000});
  expect(plan.status).toBe(0);
  expect(JSON.parse(plan.stdout).primary).toBe("three");
  const root=testDir("reject-faux-3d"),spec=resolve(root,"spec.json"),ran=resolve(root,"ran");
  writeFileSync(spec,JSON.stringify({run_id:1,key:"fake",tool:"node",note:"test",result:"test",cwd:root,
    command:["node","-e",`require("fs").writeFileSync(${JSON.stringify(ran)},"started")`],
    rendering:{intent:{solid_subject:true},engine:"svg"}}));
  const response=spawnSync("node",["scripts/execute-goal.mjs",spec],{encoding:"utf8",timeout:10000,
    env:{...process.env,DIRECTOR_URL:"http://127.0.0.1:1"}});
  expect(response.status).not.toBe(0);
  expect(response.stderr).toContain("必须以三维模型制作");
  expect(existsSync(ran)).toBe(false);
});
