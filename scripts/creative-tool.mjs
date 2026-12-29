#!/usr/bin/env node
// Allowlisted explicit dispatch. Existing capability registry + evidence flow
// remains the source of truth. Do not execute arbitrary manifest commands.
import {spawnSync} from "node:child_process";
import {resolve,dirname,isAbsolute} from "node:path";
import {fileURLToPath} from "node:url";
const root=resolve(dirname(fileURLToPath(import.meta.url)),"..");
const [slug,action,...args]=process.argv.slice(2);
const entries={
 roughjs:["node","integrations/roughjs/cli.mjs"],manim:["node","integrations/manim/cli.mjs"],
 effectcraft:["node","integrations/effectcraft/cli.mjs"],"matter-js":["node","integrations/matter-js/cli.mjs"],
 "tone-js":["node","integrations/tone-js/cli.mjs"],"procedural-raster":["python","integrations/procedural-raster/cli.py"],
 "forma-route-reference-toon-2d":["python","integrations/reference-toon/cli.py"],
 "rhythm-metronome":["node","integrations/rhythm-metronome/adapter.mjs"],"glslify-paper-shader":["node","integrations/paper-shader/cli.mjs"],
};
const valid=Object.hasOwn(entries,slug)&&((action==="probe"&&args.length===0)||(action==="render"&&args[0]==="--input"&&typeof args[1]==="string"&&args[2]==="--output"&&typeof args[3]==="string"&&(args.length===4||(slug==="effectcraft"&&args.length===5&&args[4]==="--lottie"))));
if(!valid){console.error("usage: node scripts/creative-tool.mjs <"+Object.keys(entries).join("|")+"> probe | render --input plan.json --output NEW_DIR [--lottie (EffectCraft)]");process.exit(2)}
const [kind,file]=entries[slug];const chosen=process.env.FORMA_PYTHON_BIN;
if(kind==="python"&&chosen&&!isAbsolute(chosen)){console.error("FORMA_PYTHON_BIN must be absolute");process.exit(2)}
const command=kind==="node"?process.execPath:chosen||(process.platform==="win32"?"python":"python3");
const result=spawnSync(command,[resolve(root,file),action,...args],{stdio:"inherit",shell:false,env:process.env});
if(result.error){console.error(result.error.message);process.exitCode=1}else process.exitCode=result.status??1;
