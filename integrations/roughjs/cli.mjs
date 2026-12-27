#!/usr/bin/env node
import {readFileSync,mkdirSync,writeFileSync,statSync,existsSync} from "node:fs";
import {resolve,dirname} from "node:path";
import {createRequire} from "node:module";
import {createHash} from "node:crypto";
import {roughSvgPaths,defaultRoughStyle} from "../../shared/rough-paths.mjs";
const require=createRequire(import.meta.url),sha=x=>createHash("sha256").update(x).digest("hex");
const version=()=>JSON.parse(readFileSync(require.resolve("roughjs/package.json"),"utf8")).version;
const esc=x=>String(x).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"}[c]));
function validate(p){
 const keys=["schema","width","height","d","style"];
 if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!keys.includes(k))||p.schema!=="forma-rough-path/v1")throw Error("invalid rough path plan");
 for(const v of [p.width,p.height])if(!Number.isSafeInteger(v)||v<16||v>2048)throw Error("invalid canvas size");
 if(typeof p.d!=="string"||p.d.length<3||p.d.length>4096||!/^\s*[Mm][MmLlHhVvCcSsQqTtAaZz0-9, .+\-\r\n]*$/.test(p.d))throw Error("only bounded SVG path geometry accepted");
 const nums=p.d.match(/[+-]?(?:\d+\.?\d*|\.\d+)/g)||[];
 if(nums.length>400||nums.some(n=>Math.abs(Number(n))>4096))throw Error("path geometry budget exceeded");
 const style=p.style??{};const allowed=["seed","roughness","bowing","fillStyle","fill","stroke","strokeWidth"];
 if(!style||typeof style!=="object"||Array.isArray(style)||Object.keys(style).some(k=>!allowed.includes(k)))throw Error("invalid rough style");
 const cfg={...defaultRoughStyle,fill:"#78a99d",stroke:"#253f43",strokeWidth:2,...style};
 if(!Number.isSafeInteger(cfg.seed)||cfg.seed<1||cfg.seed>2147483647||!Number.isFinite(cfg.roughness)||cfg.roughness<.1||cfg.roughness>2.5||!Number.isFinite(cfg.bowing)||cfg.bowing<0||cfg.bowing>2||!["hachure","solid","cross-hatch","zigzag"].includes(cfg.fillStyle)||!Number.isFinite(cfg.strokeWidth)||cfg.strokeWidth<.5||cfg.strokeWidth>12||!/^#[a-f0-9]{6}$/i.test(cfg.fill)||!/^#[a-f0-9]{6}$/i.test(cfg.stroke))throw Error("invalid rough style range");
 return cfg;
}
const [cmd,...args]=process.argv.slice(2);
try{
 if(cmd==="probe"&&!args.length){let v=version();console.log(JSON.stringify({ok:true,ready:v==="4.6.6",version:v,reason:v==="4.6.6"?"bundled Rough.js generator ready":"expected pinned 4.6.6"}));}
 else if(cmd==="render"&&args.length===4&&args[0]==="--input"&&args[2]==="--output"){
  if(version()!=="4.6.6")throw Error("expected pinned roughjs 4.6.6");
  if(statSync(args[1]).size>65536)throw Error("input too large");
  const raw=readFileSync(args[1]),p=JSON.parse(raw),cfg=validate(p);
  const draw=()=>roughSvgPaths(p.d,cfg);
  const a=draw(),b=draw();if(!a.length||JSON.stringify(a)!==JSON.stringify(b))throw Error("nondeterministic or empty rough path");
  const paths=a.map(x=>`<path d="${esc(x.d)}" stroke="${esc(x.stroke)}" fill="${esc(x.fill)}" stroke-width="${x.strokeWidth}" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${p.width}" height="${p.height}" viewBox="0 0 ${p.width} ${p.height}">${paths}</svg>\n`;
  if(svg.length>2_000_000)throw Error("output budget exceeded");
  const out=resolve(args[3]);if(existsSync(out))throw Error("output directory must be new");
  mkdirSync(dirname(out),{recursive:true});mkdirSync(out);
  writeFileSync(resolve(out,"drawing.svg"),svg,{flag:"wx"});
  const evidence={schema:"forma-rough-path-evidence/v1",capability:"roughjs",version:version(),inputSha256:sha(raw),artifacts:{svg:{path:"drawing.svg",sha256:sha(svg)}},seed:cfg.seed,paths:a.length,repeatPathsIdentical:true};
  writeFileSync(resolve(out,"evidence.json"),JSON.stringify(evidence,null,2)+"\n",{flag:"wx"});console.log(JSON.stringify(evidence));
 }else throw Error("usage: node integrations/roughjs/cli.mjs probe | render --input plan.json --output NEW_DIR");
}catch(error){console.error(error instanceof Error?error.message:String(error));process.exitCode=1;}
