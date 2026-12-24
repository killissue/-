import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { createRequire } from "node:module";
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
import * as schema from "../../schema";
import { isRetiredStudioCapability, isRetiredPresetCapability, parseCapabilityContracts } from "./capability";

const bundled = new Map([forma, vork, matter, tone, rough, svg, motion, ...CHAIN_CAPABILITIES.filter(c=>c.contracts?.length)].map(manifest => [manifest.slug, {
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
  return parseCapabilityContracts(row.contractsJson) ?? fallback;
}

export async function currentCapabilityProviders(ctx: Ctx) {
  const rows = activeCapabilityRows(await ctx.db<typeof schema>().select().from(schema.capabilities));
  return rows.flatMap(row => {
    const contracts = currentCapabilityContracts(row);
    return contracts.length ? [{ slug: row.slug, name: row.name, version: row.version, status: row.status, contracts }] : [];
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
async function probePath(root:string,slug:string,version:string){
  const manifest=bundled.get(slug);
  if(manifest?.version!==version)return {state:"unknown" as const,detail:"无对应版本的可信本机检查器。"};
  try{
    if(slug==="forma-motion"){
      const file=await stat(resolve(root,"shared/motion-score.ts"));
      return file.isFile()&&file.size>0?{state:"files-found" as const,detail:"本机动效编排源码可读；仍需接入及试演。"}:{state:"missing" as const,detail:"缺少本机编排源码。"};
    }
    if(slug==="forma-svg"){
      renderBrowser();
      return {state:"files-found" as const,detail:"找到本机浏览器；字体、叠层原件与实际输出仍需核验。"};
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
    const key=JSON.stringify([choice.slug,choice.version]);
    let pending=checked.get(key);
    if(!pending){pending=probePath(ctx.paths.root,choice.slug,choice.version);checked.set(key,pending);}
    check.local_probe=await pending;
  }
  return result;
}
