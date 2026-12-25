import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { renderBrowser } from "../../../../scripts/lib/media-tools.mjs";
import { findCapabilityPaths, type capabilityPathInput } from "../../../../shared/capability-paths";
import type { z } from "zod";
import { type Ctx } from "../../../../runtime/actions";
import { capabilityContractsSchema, matchCapabilityNeeds, type CapabilityQuery } from "../../../../shared/capability-match";
import { type RunStep } from "../../../../shared/execution";
import { CHAIN_CAPABILITIES } from "./presets";
import motion from "../../../../scripts/capabilities/forma-motion.json";
import forma from "../../../../scripts/capabilities/forma-3d.json";
import vork from "../../../../scripts/capabilities/vork.json";
import matter from "../../../../scripts/capabilities/matter-js.json";
import tone from "../../../../scripts/capabilities/tone-js.json";
import svg from "../../../../scripts/capabilities/forma-svg.json";
import rough from "../../../../scripts/capabilities/roughjs.json";
import choreography from "../../../../scripts/capabilities/forma-choreography.json";
import finnLight from "../../../../scripts/capabilities/finn-light-rhythm.json";
import finnQhd from "../../../../scripts/capabilities/finn-qhd.json";
import raster from "../../../../scripts/capabilities/procedural-raster.json";
import hardlight from "../../../../scripts/capabilities/hardlight-news.json";
import aura from "../../../../scripts/capabilities/aura-clash-ui.json";
import humanoid from "../../../../scripts/capabilities/humanoid-rig-local.json";
import paper from "../../../../scripts/capabilities/glslify-paper-shader.json";
import rhythm from "../../../../scripts/capabilities/rhythm-metronome.json";
import revision from "../../../../scripts/capabilities/director-revision-check.json";
import typography from "../../../../scripts/capabilities/director-video-typography.json";
import rewrite from "../../../../scripts/capabilities/rewrite-video-draft.json";
import master from "../../../../scripts/capabilities/the-master-prompt.json";
import * as schema from "../../schema";
import { isRetiredStudioCapability, isRetiredPresetCapability, parseCapabilityContracts } from "./capability";

const bundled = new Map([forma, vork, matter, tone, rough, svg, motion, choreography, finnLight, finnQhd, raster,
  hardlight, aura, humanoid, paper, rhythm, revision, typography, rewrite, master, ...CHAIN_CAPABILITIES.filter(c=>c.contracts?.length)].map(manifest => [manifest.slug, {
  ...manifest, contracts: capabilityContractsSchema.parse(manifest.contracts),
}]));

export function activeCapabilityRows(rows: (typeof schema.capabilities.$inferSelect)[]) {
  rows=rows.filter(row=>!isRetiredStudioCapability(row)&&!isRetiredPresetCapability(row));
  // Duplicate slugs from legacy imports are ambiguous; never suggest selecting one silently.
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.slug, (counts.get(row.slug) ?? 0) + 1);
  return rows.filter(row => counts.get(row.slug) === 1);
}

export function currentCapabilityContracts(row: typeof schema.capabilities.$inferSelect) {
  const manifest = bundled.get(row.slug);
  const fallback = manifest?.repo_url === row.repoUrl && manifest.version === row.version ? manifest.contracts : [];
  const stored=parseCapabilityContracts(row.contractsJson);
  if(stored===undefined)return fallback;
  // #57 shipped stock contracts in these two rows. New contracts are strictly
  // append-only. Recognize the exact previous stock array, never a subset,
  // altered title, reordered array, malformed value or explicit empty override.
  // Do not write any registration or re-freeze an earlier execution ticket.
  const previousStock=row.slug==="forma-motion"?{count:3,sha256:"0189538e136c2cd1e9dc0b05655f2cc77d05b491c3e919473d3360c698f338e4"}
    :row.slug==="forma-svg"?{count:1,sha256:"8f4ef699d25e1cf419e79d6d657ffdccfaf9416270fd7dd042d91f90cb0c978b"}:undefined;
  if(previousStock&&fallback.length>previousStock.count&&stored.length===previousStock.count){
    const original=JSON.stringify(stored);
    if(original===JSON.stringify(fallback.slice(0,previousStock.count))&&
        createHash("sha256").update(original).digest("hex")===previousStock.sha256)return fallback;
  }
  return stored;
}

export async function currentCapabilityProviders(ctx: Ctx) {
  const rows = activeCapabilityRows(await ctx.db<typeof schema>().select().from(schema.capabilities));
  return rows.flatMap(row => {
    const contracts = currentCapabilityContracts(row);
    return contracts.length ? [{ slug: row.slug, name: row.name, version: row.version, status: row.status, contracts, repo_url: row.repoUrl }] : [];
  });
}

export async function matchRegisteredCapabilities(ctx: Ctx, query: CapabilityQuery) {
  return matchCapabilityNeeds(query, await currentCapabilityProviders(ctx));
}

export function stepCapabilityContext(step: RunStep) {
  const { capability_plan: plan, capability_match: match } = step;
  if (!plan || !match) return;
  return {
    key: step.key, scene_id: plan.scene_id, recorded_at: match.recorded_at,
    results: match.results,
    ...(match.evidence_gate===1 && {evidence_required:plan.query.needs.filter(n=>n.priority==="required").map(n=>n.key)}),
    choices: plan.choices.map(choice => ({ ...choice,
      usage: step.usage?.find(item => item.slug === choice.slug && item.version === choice.version) ?? null,
    })),
  };
}


// Known local entry points only. No network, no execution, no checking paths
// extracted from untrusted manifests. Presence is weaker than render readiness.
async function probePath(root:string,slug:string,version:string,route:string,repo:string|undefined,contract:unknown){
  const manifest=bundled.get(slug);
  if(!manifest||manifest.version!==version||manifest.repo_url!==repo||
      !manifest.contracts.some(row=>row.id===route&&JSON.stringify(row)===JSON.stringify(contract)))
    return {state:"unknown" as const,detail:"无对应来源、版本和契约的可信本机检查器。"};
  try{
    if(slug==="forma-motion"){
      const entries=route==="shelter-dust-trial"?["client/src/live/scenes/shelter.live.ts","client/src/live/scenes/shelter-art.js","scripts/live-preview.mjs"]:["shared/motion-score.ts"];
      if(route==="shelter-dust-trial")renderBrowser();
      for(const entry of entries){
        const file=await stat(resolve(root,entry));
        if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"已知动效源码缺失。"};
      }
      return {state:"files-found" as const,detail:route==="shelter-dust-trial"?"落罩源码、试演入口及浏览器存在；仍需检查参数、FFmpeg 和实渲染。":"本机动效编排源码可读；仍需接入及试演。"};
    }
    if(slug==="forma-svg"){
      if(route==="wind-title-frame"){
        for(const entry of ["shared/sketch-wind.ts","shared/sketch-scripts.ts"]){
          const file=await stat(resolve(root,entry));if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"已知风吹标题采样源码缺失。"};
        }
        return {state:"files-found" as const,detail:"原生风吹标题采样源码存在；仍需合法可编辑画布及重复取样。"};
      }
      renderBrowser();
      const entries=route==="sketch-preview"?["client/src/SketchPicture.tsx","scripts/render-sketch.mjs"]:["client/src/SketchPicture.tsx","client/src/SketchSurfacePicture.tsx"];
      for(const entry of entries){
        const file=await stat(resolve(root,entry));if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"已知 SVG 绘制入口缺失。"};
      }
      return {state:"files-found" as const,detail:"找到本机浏览器及 SVG 源码；字体、叠层原件与实际输出仍需核验。"};
    }
    if(slug==="matter-js"){
      const require=createRequire(resolve(root,"package.json"));
      const file=require.resolve("matter-js/package.json");
      const actual=(JSON.parse(await readFile(file,"utf8")) as {version?:string}).version;
      return actual===version?{state:"files-found" as const,detail:"当前项目可解析对应版本；尚未运行刚体求解。"}:{state:"unknown" as const,detail:"当前项目解析到不同版本，需确认手动工具。"};
    }
    return {state:"unknown" as const,detail:"无此工具版本的可信本机检查器；不推断已安装。"};
  }catch(error){
    const e=error as NodeJS.ErrnoException;
    if(slug==="matter-js"&&e.code==="MODULE_NOT_FOUND")return {state:"unknown" as const,detail:"当前项目模块未解析到 Matter.js；手动安装路径未知。"};
    if(e.code==="ENOENT"||/找不到本机/.test(e.message))return {state:"missing" as const,detail:"当前项目已知入口或本机浏览器缺失；不自动安装。"};
    return {state:"unknown" as const,detail:"本机检查异常；请人工核对环境。"};
  }
}
export async function findRegisteredCapabilityPaths(ctx:Ctx,input:z.output<typeof capabilityPathInput>){
  const providers=await currentCapabilityProviders(ctx);
  const result=findCapabilityPaths(input,providers);
  const checked=new Map<string,Promise<Awaited<ReturnType<typeof probePath>>>>();
  for(const route of result.routes)for(const check of route.checks){
    const choice=route.plan.choices.find(c=>c.need===check.need)!;
    const key=JSON.stringify([choice.slug,choice.version,choice.route]);
    let pending=checked.get(key);
    if(!pending){
      const provider=providers.find(p=>p.slug===choice.slug);
      pending=probePath(ctx.paths.root,choice.slug,choice.version,choice.route,provider?.repo_url,
        provider?.contracts.find(c=>c.id===choice.route));checked.set(key,pending);
    }
    check.local_probe=await pending;
  }
  return result;
}
