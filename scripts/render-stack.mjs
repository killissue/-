#!/usr/bin/env node
import { chooseProductionRenderer,validateProductionRenderer } from "../shared/production-render-policy.mjs";

const [flag,raw,...rest]=process.argv.slice(2);
try {
  if(!["--intent","--validate"].includes(flag)||!raw||rest.length) throw Error(
    '用法：node scripts/render-stack.mjs --intent \'{"solid_subject":true}\' 或 --validate \'{"engine":"three","intent":{"solid_subject":true}}\'');
  const input=JSON.parse(raw);
  const plan=flag==="--intent"?chooseProductionRenderer(input):validateProductionRenderer(input);
  console.log(JSON.stringify(plan,null,2));
} catch(error){
  console.error(error instanceof Error?error.message:String(error));
  process.exitCode=1;
}
