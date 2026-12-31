import {desc, sql} from "drizzle-orm";
import {parseRunSteps} from "../../../../shared/execution";
import {parseRunBatches} from "./run";
import {routeHistory} from "./route-history";
import { readFile, stat } from "node:fs/promises";
import { resolve, isAbsolute, delimiter, join } from "node:path";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { mediaTool, renderBrowser } from "../../../../runtime/lib/media-tools.mjs";
import { findCapabilityPaths, type capabilityPathInput } from "../../../../shared/capability-paths";
import type { z } from "zod";
import { type Ctx } from "../../../../runtime/actions";
import {creativeAdapterOf} from "../../../../shared/creative-adapter-index";
import { capabilityContractsSchema, matchCapabilityNeeds, type CapabilityQuery } from "../../../../shared/capability-match";
import { type RunStep } from "../../../../shared/execution";
import { GUIDES } from "../../guides";
import { LOCAL_DELIVERY, MWG_CAPABILITY, CHAIN_CAPABILITIES, TECHNICAL_ROUTE_CAPABILITIES } from "./presets";
import cineticStudio from "../../../../shared/capabilities/cinetic-studio.json";
import cineticFx from "../../../../shared/capabilities/cinetic-fx.json";
import cineticReview from "../../../../shared/capabilities/cinetic-review.json";
import rain from "../../../../shared/capabilities/forma-vfx-rain.json";
import spatialStage from "../../../../shared/capabilities/forma-spatial-stage.json";
import renderDirection from "../../../../shared/capabilities/forma-render-direction.json";
import graphicComposition from "../../../../shared/capabilities/forma-graphic-composition.json";
import motion from "../../../../shared/capabilities/forma-motion.json";
import forma from "../../../../shared/capabilities/forma-3d.json";
import vork from "../../../../shared/capabilities/vork.json";
import matter from "../../../../shared/capabilities/matter-js.json";
import tone from "../../../../shared/capabilities/tone-js.json";
import svg from "../../../../shared/capabilities/forma-svg.json";
import manim from "../../../../shared/capabilities/manim.json";
import effectcraft from "../../../../shared/capabilities/effectcraft.json";
import rough from "../../../../shared/capabilities/roughjs.json";
import choreography from "../../../../shared/capabilities/forma-choreography.json";
import finnLight from "../../../../shared/capabilities/finn-light-rhythm.json";
import finnQhd from "../../../../shared/capabilities/finn-qhd.json";
import raster from "../../../../shared/capabilities/procedural-raster.json";
import hardlight from "../../../../shared/capabilities/hardlight-news.json";
import aura from "../../../../shared/capabilities/aura-clash-ui.json";
import humanoid from "../../../../shared/capabilities/humanoid-rig-local.json";
import paper from "../../../../shared/capabilities/glslify-paper-shader.json";
import rhythm from "../../../../shared/capabilities/rhythm-metronome.json";
import revision from "../../../../shared/capabilities/director-revision-check.json";
import typography from "../../../../shared/capabilities/director-video-typography.json";
import rewrite from "../../../../shared/capabilities/rewrite-video-draft.json";
import ruleAdventure from "../../../../shared/capabilities/rule-adventure-draft.json";
import preprocessGraph from "../../../../shared/capabilities/preprocess-relation-graph.json";
import preprocessProgression from "../../../../shared/capabilities/preprocess-story-progression.json";
import * as schema from "../../schema";
import { capOut, isRetiredCatalogCapability, isRetiredPresetCapability, parseCapabilityContracts } from "./capability";

const bundled = new Map([LOCAL_DELIVERY, MWG_CAPABILITY, forma, vork, matter, tone, rough, svg, motion, choreography, finnLight, finnQhd, raster,
  hardlight, aura, humanoid, paper, rhythm, revision, typography, rewrite, ruleAdventure, preprocessGraph, preprocessProgression, rain, spatialStage, renderDirection, graphicComposition, manim, effectcraft, cineticStudio, cineticFx, cineticReview, ...CHAIN_CAPABILITIES.filter(c=>c.contracts?.length),...TECHNICAL_ROUTE_CAPABILITIES].map(manifest => [manifest.slug, {
  ...manifest, contracts: capabilityContractsSchema.parse(manifest.contracts),
}]));

export function activeCapabilityRows(rows: (typeof schema.capabilities.$inferSelect)[]) {
  rows=rows.filter(row=>!isRetiredCatalogCapability(row)&&!isRetiredPresetCapability(row));
  // Duplicate slugs from legacy imports are ambiguous; never suggest selecting one silently.
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.slug, (counts.get(row.slug) ?? 0) + 1);
  return rows.filter(row => counts.get(row.slug) === 1);
}

// FFmpeg assembly is a generic command-line contract, not tied to one build.
// Older installations may have recorded the actual ffmpegVersion() number or
// an equivalent official homepage. Inherit only if the rest of the record
// is the exact known preset and no explicit stored contract exists.
const ffmpegPreset=CHAIN_CAPABILITIES.find(c=>c.slug==="ffmpeg-editing")!;
const ffmpegIdentity=(repo:string,version:string)=>
  /^(?:https?:\/\/)?(?:www\.)?ffmpeg\.org\/?$/i.test(repo) &&
  (version==="" || /^\d+(?:\.\d+){1,3}$/.test(version));
function legacyFfmpegIdentity(row:typeof schema.capabilities.$inferSelect){
  if(row.slug!==ffmpegPreset.slug||row.contractsJson!==null||!ffmpegIdentity(row.repoUrl,row.version))return false;
  const record=capOut(row);
  const fields=["slug","name","description","license","attribution","kind","interfaces","inputs","outputs","checks","triggers","status","notes"] as const;
  return fields.every(field=>JSON.stringify(record[field])===JSON.stringify(ffmpegPreset[field]));
}

export function currentCapabilityContracts(row: typeof schema.capabilities.$inferSelect) {
  const manifest = bundled.get(row.slug);
  const builtIn=[LOCAL_DELIVERY,MWG_CAPABILITY].find(c=>c.slug===row.slug);
  const compatible=!builtIn||(row.kind===builtIn.kind&&row.status==="wired");
  const fallback = compatible && manifest && ((manifest.repo_url === row.repoUrl && manifest.version === row.version) || legacyFfmpegIdentity(row)) ? manifest.contracts : [];
  const stored=parseCapabilityContracts(row.contractsJson);
  if(stored===undefined)return fallback;
  // A few native providers shipped stock contract arrays. New contracts are strictly
  // append-only. Recognize the exact previous stock array, never a subset,
  // altered title, reordered array, malformed value or explicit empty override.
  // Do not write any registration or re-freeze an earlier execution ticket.
  const previousStock=row.slug==="forma-motion"?{count:3,sha256:"0189538e136c2cd1e9dc0b05655f2cc77d05b491c3e919473d3360c698f338e4"}
    :row.slug==="forma-svg"?{count:1,sha256:"8f4ef699d25e1cf419e79d6d657ffdccfaf9416270fd7dd042d91f90cb0c978b"}
    :row.slug==="forma-choreography"?{count:6,sha256:"13686094549e6cc6fe48d9f520396980e7700a0d4c47ddabb7f44a95feee858c"}
    :row.slug==="forma-render-direction"?{count:4,sha256:"11db12a69330db2651db2701c76b6338d6e17b34f5615406a1651462eb6c7980"}:undefined;
  if(previousStock&&fallback.length>previousStock.count&&stored.length===previousStock.count){
    const original=JSON.stringify(stored);
    if(original===JSON.stringify(fallback.slice(0,previousStock.count))&&
        createHash("sha256").update(original).digest("hex")===previousStock.sha256)return fallback;
  }
  return stored;
}

// Keep blocked registrations visible without silently enabling them; this
// diagnostic is a read-time planning explanation, not a stored override.
export function capabilityContractDiagnostic(row:typeof schema.capabilities.$inferSelect,active:boolean){
  const manifest=bundled.get(row.slug);
  if(!active)return "此记录被重复 slug 或已退役状态挡住，不参与寻路；先核对同名编号并保留正确登记，勿直接覆盖历史。";
  if(currentCapabilityContracts(row).length)return undefined;
  if(!manifest)return undefined;
  if(row.contractsJson!==null){
    const parsed=capabilityContractsSchema.safeParse((()=>{try{return JSON.parse(row.contractsJson!)}catch{return null}})());
    if(!parsed.success)return "存储的契约格式损坏，未使用内置契约；备份后检查该记录，再用 upsertCapability 明确指定 id 和正确契约。";
    return "已存显式空契约（可能是主动禁用），未自动继承内置契约；如需恢复，请核对来源/版本并用 upsertCapability 指定 id 与经过确认的契约。";
  }
  return "内置契约被来源、版本或旧预置身份不符挡住（登记来源："+row.repoUrl.slice(0,180)+"，版本："+(row.version||"未填写").slice(0,100)+"）；核对真实工具后，用 upsertCapability 指定 id 和已核验的契约。";
}

function providersFromRows(rows:(typeof schema.capabilities.$inferSelect)[]) {
  return activeCapabilityRows(rows).flatMap(row => {
    const contracts = currentCapabilityContracts(row);
    return contracts.length ? [{ slug: row.slug, name: row.name, version: row.version, status: row.status, contracts, repo_url: row.repoUrl }] : [];
  });
}

export async function currentCapabilityProviders(ctx:Ctx){
  return rankedProviders(ctx,await ctx.db<typeof schema>().select().from(schema.capabilities));
}

async function rankedProviders(ctx:Ctx, rows:(typeof schema.capabilities.$inferSelect)[]) {
  const r = schema.runs;
  const history = await ctx.db<typeof schema>()
    .select({steps:r.stepsJson,batches:r.batchesJson}).from(r)
    .where(sql`${r.status} in ('done','failed')`)
    .orderBy(desc(r.id)).limit(48);
  const scores = routeHistory(history.map(row=>({
    steps:parseRunSteps(row.steps), batches:parseRunBatches(row.batches),
  })));
  return providersFromRows(rows).map(p=>({...p, routeScores:scores(p.slug,p.version)}));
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


async function findLocalExecutable(name:string){
 for(const p of (process.env.PATH||"").split(delimiter).filter(p=>p&&isAbsolute(p)).slice(0,128)){
  for(const candidate of [join(p,name),join(p,name+".exe")]){const f=await stat(candidate).catch(()=>null);if(f?.isFile()&&f.size>0)return candidate;}
 }
}

// Known local entry points only. No network, no execution, no checking paths
// extracted from untrusted manifests. Presence is weaker than render readiness.
async function probePath(paths:Ctx["paths"],slug:string,version:string,route:string,repo:string|undefined,contract:unknown){
  const {root}=paths;
  const manifest=bundled.get(slug);
  if(!manifest||!((manifest.version===version&&manifest.repo_url===repo)||(slug==="ffmpeg-editing"&&ffmpegIdentity(repo??"",version)))||
      !manifest.contracts.some(row=>row.id===route&&JSON.stringify(row)===JSON.stringify(contract)))
    return {state:"unknown" as const,detail:"无对应来源、版本和契约的可信本机检查器。"};
  try{
    if(slug==="roughjs"){
      for(const entry of ["shared/rough-paths.mjs","client/src/rough-sketch.ts","integrations/roughjs/cli.mjs"]){
        const file=await stat(resolve(root,entry));if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"手绘外观入口缺失。"};
      }
      const pkg=createRequire(resolve(root,"package.json")).resolve("roughjs/package.json");
      const found=JSON.parse(await readFile(pkg,"utf8")) as {version:string};
      return found.version===version?{state:"files-found" as const,detail:"固定版本 Rough.js 与 SVG 适配入口存在；可显式调用创作工具 probe/render。"}:{state:"unknown" as const,detail:"Rough.js 版本与登记不同，需核对依赖。"};
    }
    if(slug==="manim"||slug==="effectcraft"){
      const script=await stat(resolve(root,"integrations",slug,"cli.mjs"));
      if(!script.isFile()||!script.size)return {state:"missing" as const,detail:"本地适配器缺失。"};
      const env=slug==="manim"?"FORMA_MANIM_BIN":"FORMA_EFFECTCRAFT_BIN";
      const configured=process.env[env],name=slug==="manim"?"manim":"effectcraft-cli";
      // Read-only availability check. Never execute paths mentioned by a
      // manifest, never install. Explicit CLI probe verifies actual versions.
      const candidates=configured?(isAbsolute(configured)?[configured]:[]):(process.env.PATH||"").split(delimiter).filter(p=>p&&isAbsolute(p)).slice(0,128).flatMap(p=>[join(p,name),join(p,name+".exe")]);
      for(const candidate of candidates){const st=await stat(candidate).catch(()=>null);if(st?.isFile()&&st.size>0)return {state:"files-found" as const,detail:"找到适配器和本机可选 CLI 文件；须显式运行 node scripts/creative-tool.mjs "+slug+" probe 核对版本与依赖。"};}
      return {state:"missing" as const,detail:"可选工具未就绪；请安装固定版本或配置 "+env+"（可选下载，不自动安装）。"};
    }
    if(slug==="forma-vfx-rain"){
      for(const entry of ["shared/vfx/rain.ts","client/src/story-stage/vfx-rain-adapter.ts","examples/vfx-rain-baseline/sample.mjs"]){
        const file=await stat(resolve(root,entry));if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"共享降雨实现缺失。"};
      }
      return {state:"files-found" as const,detail:"共享降雨与适配源码存在；仍需合法场景和真实渲染环境。"};
    }
    if(slug==="forma-route-storybook-3d"||slug==="forma-route-paper-bake-2d"){
      const entries=slug==="forma-route-storybook-3d"
        ? ["shared/story-stage.ts","shared/story-stage-art.ts","client/src/story-stage/story-viewport-engine.ts","examples/storybook-persona-baseline/render.mjs","examples/storybook-persona-baseline/reference-evidence.json"]
        : ["integrations/paper-bake/bake.mjs","integrations/paper-bake/legacy/print-fx.js","integrations/paper-bake/render.py","integrations/paper-bake/reference-evidence.json"];
      for(const entry of entries){const file=await stat(resolve(root,entry));
        if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"已登记组合路线的本地原件缺失："+entry};}
      return {state:"files-found" as const,detail:slug==="forma-route-storybook-3d"
        ?"找到共享骨骼、演员三维清线、原生影棚及指定基准源码；实际场景、Chromium/FFmpeg 和渲染环境仍需核对。"
        :"找到历史印刷算法和二维缓存/关系合成源码；仍需用户授权的完整输入素材、Chromium、Python/FFmpeg；原包兼容边界见 README。"};
    }
    if(slug===MWG_CAPABILITY.slug){
      return GUIDES.length
        ? {state:"files-found" as const,detail:`内置索引有 ${GUIDES.length} 条指南。请用 listGuides 核对命中项，全文需另查。`}
        : {state:"missing" as const,detail:"内置指南索引为空。"};
    }
    if(slug===LOCAL_DELIVERY.slug){
      const directory=await stat(paths.deliverables).catch(()=>null);
      return directory?.isDirectory()
        ? {state:"files-found" as const,detail:"已找到当前工作区交付目录。尚未写入或验证具体成片及其链接。"}
        : {state:"missing" as const,detail:"当前工作区交付目录不存在或无法访问，请核对本地交付配置。"};
    }
    if(slug==="ffmpeg-editing"){
      mediaTool("ffmpeg",root);mediaTool("ffprobe",root);
      return {state:"files-found" as const,detail:"找到本机 FFmpeg 与 FFprobe 可执行文件；登记版本、实际拼接规格和完整解码仍需核对。"};
    }
    if(slug==="forma-choreography"&&route==="render-authored-motion-film"){
      for(const entry of ["client/src/motion/render.ts","shared/press-motion.ts","shared/motion-optics.ts","scripts/render-motion.mjs","scripts/lib/motion-run.mjs"]){
        const file=await stat(resolve(root,entry));if(!file.isFile()||!file.size)return {state:"missing" as const,detail:"已知原生影片编排入口缺失："+entry};
      }
      mediaTool("ffmpeg",root);mediaTool("ffprobe",root);renderBrowser();
      return {state:"files-found" as const,detail:"找到原生 film() 和实际编码入口、浏览器/媒体工具文件；须核对作者编排的本地场景与 JSON，并实际渲染，不把存在当作运行成功。"};
    }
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
    if(slug==="matter-js"||slug==="tone-js"){
      const key=slug==="matter-js"?"FORMA_MATTER_NODE_MODULES":"FORMA_TONE_NODE_MODULES";
      const mods=process.env[key];
      const req=createRequire(mods&&isAbsolute(mods)?resolve(mods,"../package.json"):resolve(root,"integrations",slug,"cli.mjs"));
      const file=slug==="matter-js"?req.resolve("matter-js/package.json"):resolve(req.resolve("tone"),"../../../package.json");
      const actual=(JSON.parse(await readFile(file,"utf8")) as {version:string}).version;
      if(actual!==version)return {state:"unknown" as const,detail:"可选库版本不匹配，请运行适配器 probe。"};
      return {state:"files-found" as const,detail:"已发现固定版本可选依赖。显式 probe/render 核对运行环境；"+(slug==="tone-js"?"还需可用浏览器。":"需真实运行刚体求解。")};
    }
    const known=creativeAdapterOf(slug);
    if(known){
      for(const entry of known.files){const f=await stat(resolve(root,entry));if(!f.isFile()||!f.size)return {state:"missing" as const,detail:"已知入口缺失："+entry};}
      if(["cinetic-review","cinetic-fx","procedural-raster","director-video-typography"].includes(slug)){
        const python=await findLocalExecutable("python");
        const python3=await findLocalExecutable("python3");
        if(!python&&!python3)return {state:"missing" as const,detail:"找到适配源码，但本机 Python 未找到；"+known.hint};
      }
      return {state:"files-found" as const,detail:known.hint+" 已核对本地入口文件；尚未调用或确认外部依赖齐全。"};
    }
    return {state:"unknown" as const,detail:"无此工具版本的可信本机检查器；不推断已安装。"};
  }catch(error){
    const e=error as NodeJS.ErrnoException;
    if((slug==="matter-js"||slug==="tone-js"||slug==="roughjs")&&e.code==="MODULE_NOT_FOUND")return {state:"missing" as const,detail:"固定版本的本机依赖尚未找到；可选安装后运行 probe。"};
    if(slug==="ffmpeg-editing"&&/缺少本机 ffmpeg|缺少本机 ffprobe|指向的本机程序无法执行/.test(e.message))return {state:"missing" as const,detail:"本机 FFmpeg 或 FFprobe 不可用；检查 DIRECTOR_FFMPEG / DIRECTOR_FFPROBE 配置，不自动安装。"};
    if(e.code==="ENOENT"||/找不到本机/.test(e.message))return {state:"missing" as const,detail:"当前项目已知入口或本机浏览器缺失；不自动安装。"};
    return {state:"unknown" as const,detail:"本机检查异常；请人工核对环境。"};
  }
}
export async function findRegisteredCapabilityPaths(ctx:Ctx,input:z.output<typeof capabilityPathInput>){
  const rows=await ctx.db<typeof schema>().select().from(schema.capabilities);
  const providers=await rankedProviders(ctx,rows);
  const result=findCapabilityPaths(input,providers);
  const activeIds=new Set(activeCapabilityRows(rows).map(row=>row.id));
  const blockedBySlug=new Set<string>();
  for(const row of rows){
    const manifest=bundled.get(row.slug);
    if(!manifest?.contracts.some(c=>c.effect===input.goal.effect))continue;
    const detail=capabilityContractDiagnostic(row,activeIds.has(row.id));
    if(!detail||blockedBySlug.has(row.slug))continue;
    blockedBySlug.add(row.slug);
    const issue={code:"NO_CONTRACT" as const,via:row.slug,detail};
    if(result.issues.length<16)result.issues.push(issue);
    else { const generic=result.issues.findIndex(i=>i.code==="NO_CONTRACT"&&!i.via); if(generic>=0)result.issues[generic]=issue; }
  }
  const checked=new Map<string,Promise<Awaited<ReturnType<typeof probePath>>>>();
  for(const route of result.routes)for(const check of route.checks){
    const choice=route.plan.choices.find(c=>c.need===check.need)!;
    const key=JSON.stringify([choice.slug,choice.version,choice.route]);
    let pending=checked.get(key);
    if(!pending){
      const provider=providers.find(p=>p.slug===choice.slug);
      pending=probePath(ctx.paths,choice.slug,choice.version,choice.route,provider?.repo_url,
        provider?.contracts.find(c=>c.id===choice.route));checked.set(key,pending);
    }
    check.local_probe=await pending;
  }
  return result;
}
