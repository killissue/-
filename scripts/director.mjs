#!/usr/bin/env node
import {taskIndex} from "./lib/task-index.mjs";
import { guidance } from "../shared/creative-guidance.mjs";
import { reviewEvidence } from "./lib/creative-review.mjs";
import {createHash} from "node:crypto";
import {uniqueScope,handoff} from "./auto-handoff.mjs";
import { readFile, writeFile, mkdir, open } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditResources, localSources, projectAssist, runAssist, focusedRunAssist } from "./local-assist.mjs";
import { buildRunContext } from "./run-context.mjs";
import { parseDirectorArgs, parseActionInput, actionCatalogPath } from "./director-args.mjs";
import { resourceAtLevel, designResourceBrief, designResourceIds, localDesignCatalogPath, resourceKinds, resourceInScope } from "../shared/design-resources.mjs";

import { favoriteFirst } from "../shared/library-ranking.mjs";
import { controlAuthHeaders } from "./lib/control-auth.mjs";

const base = process.env.DIRECTOR_URL || "http://127.0.0.1:18735";
async function get(path) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(await response.text());
  return response;
}
async function post(path, body, redirect = "follow") {
  const response = await fetch(new URL(path, base), { method: "POST", redirect, headers: await controlAuthHeaders(base, { "Content-Type": "application/json" }), body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const result = await response.json();
  if (!response.ok || !result.ok) {const error=new Error(result.error || response.statusText);if(result.error_detail)error.detail=result.error_detail;throw error;}
  return result;
}
try {
  if(process.argv[2]==="context-snapshot"){
    const [project,snapshot,run]=process.argv.slice(3).map(Number);
    if(!project||!snapshot)throw Error("context-snapshot 项目编号 快照编号 [执行单编号]");
    console.log(JSON.stringify((await post("/api/context-hub",{action:"history",project,run,snapshot})).data,null,2));
  }
  else if(process.argv[2]==="produce") await import("./execute-goal.mjs");
  else if(process.argv[2]==="render-stack") {process.argv.splice(2,1);await import("./render-stack.mjs");}
  else await main();
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error.message,...(error.detail?{error_detail:error.detail}:{}) }));
  process.exitCode = 1;
}
async function main(){
  const options = parseDirectorArgs(process.argv.slice(2));
  const { command } = options;
  let result;
  const action = async (name, args = {}) => (await post("/actions", { action: name, args })).data;
  const probe=async path=>{
    const response=await fetch(new URL(path,base),{method:"HEAD",redirect:"error",signal:AbortSignal.timeout(5000)});
    if(!response.ok) return "HTTP "+response.status;
    return response.headers.get("content-length")==="0" ? "empty" : "ok";
  };
  const sources=localSources(action,get,probe);
  if(command==="index" && options.tasks)result=await taskIndex(get,action);
  else if (command === "index") {
    result=await action("getIndex");
    result.task_lookup=["index","--tasks"];
    const scope=uniqueScope(result);
    if(scope){
      try{
        const [hub,run]=await Promise.all([
          post("/api/context-hub",{...scope,stage:scope.run?"review":"visual"}),
          scope.run?action("getRunBrief",{run_id:scope.run}):undefined
        ]);
        result={resume:handoff(hub.data,run),...result};
      }catch(e){result.resume_warning=e.message}
    }
    result.automation="制作时用 node scripts/execute-goal.mjs 运行任务或 node scripts/director.mjs produce --run 编号 --output 文件 -- 命令。工程缓存和巡检见 /api/resource-maintenance。";
    const maintenance=await get("/api/resource-maintenance").then(r=>r.json()).then(r=>r.data).catch(()=>null);
    const report=maintenance?.report;
    if(report) result.maintenance={state:report.state,checked:report.at,broken:(report.issues?.length??0)+(report.changed?.length??0),
      duplicates:report.same_archive_hash?.length,archive_errors:maintenance.recent.filter(r=>r.error).length,read:["read","/api/resource-maintenance"]};
    result.creative_path="待启动项目：先用 context --project 编号 读指引。仅在用户明确点名启动时调用 startCreativePathProject。";
    result.render_stack="可按需用 node scripts/director.mjs render-stack --intent <JSON> 比较路线。可使用库外方案，已绑定的技术要求仍有效。";
    result.capability_matching="先独立构思。按需用 call reviewRunShotJudgment 查漏或 call matchCapabilityNeeds --args-file 需求.json 检索，不限制自建路线；缺上游输入时可 call findCapabilityPaths 自动反查候选组合，不代表工具已可运行；用 planRunSteps 的 capability_plan 留下路线与理由；复杂镜头从 getRunFocus 读冻结图谱，补 technical_plan，先用 recordRunTechnicalProbe 核实短片。见 docs/capability-matching.md。";
    result.project_context="context --project <项目编号> 先读当前阶段。推理板项目沿开工单继续，已有分镜或执行单则按制作进度接手。想象池仅供 AI 参考，按需用 --stage imagination 读取，不要求采用或跳过。执行时以 context --run 的冻结版本为准。";
  }
  else if (command === "board-asset") {
    const service=new URL(base), max=15*1024*1024;
    if(service.protocol!=="http:"||!["127.0.0.1","localhost","[::1]"].includes(service.hostname))
      throw Error("推理板素材仅在本机 Forma 读写");
    if(options.file){
      const handle=await open(options.file,"r");
      const bytes=await (async()=>{
        try{
          const stat=await handle.stat();
          if(!stat.isFile()||stat.size<1||stat.size>max)throw Error("请选择 15 MiB 以内的本地文件");
          const buffer=Buffer.alloc(stat.size+1);
          let size=0;
          while(size<buffer.length){
            const {bytesRead}=await handle.read(buffer,size,buffer.length-size,null);
            if(!bytesRead)break;
            size+=bytesRead;
          }
          if(size!==stat.size)throw Error("读取时文件已变化，请重试");
          return buffer.subarray(0,size);
        }finally{await handle.close();}
      })();
      const data=new FormData();
      data.set("file",new Blob([bytes]),basename(options.file));
      const response=await fetch(new URL("/api/creative-path-assets",service),{
        method:"POST",body:data,headers:await controlAuthHeaders(service,{"X-Director-Client":"cli"}),redirect:"error",signal:AbortSignal.timeout(60000),
      });
      const payload=await response.json();
      if(!response.ok||!payload.ok)throw Error(payload.error||response.statusText);
      result=payload.data;
    }else{
      const response=await fetch(new URL("/api/creative-path-assets/"+options.id,service),{redirect:"error",signal:AbortSignal.timeout(60000)});
      const size=Number(response.headers.get("content-length"));
      if(!response.ok||!Number.isSafeInteger(size)||size<1||size>max)throw Error("找不到有效的本地素材原件");
      const bytes=Buffer.from(await response.arrayBuffer());
      const {createHash}=await import("node:crypto");
      if(bytes.length!==size||createHash("sha256").update(bytes).digest("hex")!==options.id)throw Error("素材原件校验失败");
      await writeFile(options.out,bytes,{flag:"wx"});
      result={id:options.id,size,output:options.out};
    }
  }
  else if (command === "operate") {
    const { operateCreative } = await import("./lib/operate-creative.mjs");
    result=await operateCreative(options,base,async (name,args)=>(await post("/actions",{action:name,args},"error")).data);
  }
  else if (command === "search") {
    if (options.id !== undefined) {
      const { capabilities } = await action("listCapabilities");
      const capability = capabilities.find(item => item.id === options.id);
      if (!capability) throw new Error(`能力不存在：${options.id}`);
      result = { capability };
    } else {
      const { searchDirector } = await import("./ai-search.mjs");
      result=await searchDirector(options,sources);
      if(sources.issues.length) result.issues=sources.issues;
    }
  }
  else if (command==="context" && options.projectId) result=await projectAssist({...options,since:undefined},sources);
  else if (command==="storyboard") {
    const project=(await sources.projects()).find(p=>p.id===options.projectId);
    if(!project) throw Error("项目不存在");
    result=await action("syncProjectStoryboard",{project_id:project.id,fps:project.fps,version_no:project.latest_version_no,
      markdown:await readFile(options.file,"utf8")});
  }
  else if (command === "lessons") result = (await post("/actions", options.lessonId !== undefined
    ? { action: "getLesson", args: { id: options.lessonId } }
    : { action: "searchLessons", args: options.lessonSearch })).data;
  else if (command === "context") {
    const runId = options.runId;
    const began = performance.now();
    if (options.sceneId || options.annotationId) {
      const focused = await post("/actions", { action: "getRunFocus", args: { run_id: runId,
        ...(options.sceneId ? { scene_id: options.sceneId } : { annotation_id: options.annotationId }),
        ...(options.styleStage ? { style_stage: options.styleStage } : {}),
        ...(options.skillSlug ? { skill_slug: options.skillSlug } : {}) } });
      let frame_preview;
      if (options.annotationId) {
        const { annotationFrames } = await import("./lib/preview-frames.mjs");
        frame_preview = await annotationFrames(focused.data, async () => {
          const { data } = await post("/actions", { action: "listRuns", args: { run_id: runId } });
          return data.runs.find(run => run.id === runId).batches;
        });
      }
      const local_assist=focusedRunAssist(focused.data,options.styleStage);
      result = { ...focused.data, ...(local_assist&&{local_assist}), frame_preview, review_url: new URL(`/?module=runs&run=${runId}`, base).href,
        read_ms: Math.round(performance.now() - began) };
    } else if (!options.full) {
      try {
        const brief = await post("/actions", { action: "getRunBrief", args: { run_id: runId, auto_guidance:true } });
        result = { ...brief.data, local_assist:runAssist(brief.data),
          review_url: new URL(`/?module=runs&run=${runId}`, base).href,
          more: `context --run ${runId} --full`, read_ms: Math.round(performance.now() - began) };
      } catch (error) {
        if (options.sceneId || error.message !== "未知动作：getRunBrief") throw error;
      }
    }
    if (!result) {
      const [execution, review] = await Promise.all([
        post("/actions", { action: "listRuns", args: { run_id: runId } }),
        post("/actions", { action: "listAnnotations", args: { run_id: runId } }),
      ]);
      const run = execution.data.runs.find(item => item.id === runId);
      if (!run) throw new Error(`执行单 #${runId} 不存在`);
      result = { ...buildRunContext(run, review.data.annotations, base), read_ms: Math.round(performance.now() - began) };
    }
    if (!options.sceneId && !options.annotationId) {
      if(result.frozen_plan?.scenes?.length){
        const {directorMap,directorMapCoverage}=await import("../shared/director-map.ts");
        result.director_map=directorMap(result.frozen_plan.scenes,result.frozen_plan.fps);
        result.director_map_coverage=directorMapCoverage(result.frozen_plan.scenes);
      }
      result.creative_review = {
        workbench: "node scripts/scene-review.mjs --help",
        preflight: `node scripts/scene-review.mjs --run ${runId} --scene <场景编号> --preflight`,
        guidance: "由 AI 自主复盘。按时间定位证据，区分观察与推测，只向用户汇报影响表达的发现和改动。模型先独立构思，按需用 --preflight --line 句序 --ideas 方案.json 对照多条路线，用 --preflight --handoffs 核对前后句和相邻场景，有轨迹时可附 --memory 轨迹.json，再按需查看完整上下文中的 expression 图版。结合原片判断观众实际看见了什么、与台词相比缺了什么，必要时自主选择局部试改。重复、留白和反常规表达可以保留；技术提示不计分、不阻断、不要求用户逐项确认。",
        ...(result.frozen_plan ? await reviewEvidence(result,options.music) : { evidence: `context --run ${runId} --full` }),
      };
    }
    if (result.style_summary?.length) {
      result.style_hint = "用 context --run " + runId + " --scene <场景ID> --stage <阶段> 读取已选规则。unavailable 为冻结时失效数。";
    }
  }
  else if (command === "inbox" && options.projects) {
    const mailbox = await (await get("/api/review-mailbox")).json();
    result = mailbox.data;
  }
  else if (command === "inbox") {
    const runId = options.runId;
    const work = resolve(fileURLToPath(new URL("..", import.meta.url)), "work/inbox-cursors");
    await mkdir(work, { recursive: true });
    const server = new URL(base);
    const cache = resolve(work, `${server.hostname.replaceAll(":", "_")}-${server.port || "80"}-${runId ?? "all"}.json`);
    let cursor = null;
    if (!options.all) {
      try { cursor = JSON.parse(await readFile(cache, "utf8")); } catch { /* First read starts with an empty cursor. */ }
    }
    const began = performance.now();
    const data = (await post("/actions", { action: "getReviewInbox", args: { ...(runId ? { run_id: runId } : {}), cursor } })).data;
    const readMs = Math.round(performance.now() - began);
    await writeFile(cache, JSON.stringify(data.cursor));
    result = { read_ms: readMs, counts: data.counts, changed_count: data.changed_count, has_more: data.has_more, removed_ids: data.removed_ids, items: data.items,
      note: data.has_more ? `继续执行 node scripts/director.mjs inbox${runId ? ` --run ${runId}` : ""} 读取下一页（不要加 --all，否则会从头开始）；未返回的批注不会被跳过。` : data.items.length ? "先回报新增批注；制作、渲染与验收作为后续步骤单独显示。" : "没有新增或变化的批注。--all 可重读当前未解决要求。" };
  }
  else if (command === "actions") result = await (await get(actionCatalogPath(options))).json();
  else if (command === "resources" && options.id?.startsWith("boris.")) {
    const {readModel}=await import("./local-models.mjs");
    result=readModel(options.id,options.level);
  }
  else if (command === "resources") {
    const load = async (path) => (await get(path)).json();
    const { resources } = await load(localDesignCatalogPath);
    const { routeIds, routeGuidance, capabilityGuidance } = await import("./lib/tech-route-index.mjs");
    if(options.audit) result=await auditResources(resources,probe);
    else if (options.id) {
      const resource = resources.find(item => item.id === options.id);
      if (!resource) throw new Error(`设计资料不存在：${options.id}`);
      if(options.level!==undefined && options.level<4){
        result={level:options.level,resource:resourceAtLevel(resource,options.level)};
        if(options.level===3 && routeIds(resource).length) result.tech_routes=routeIds(resource);
      }else{
        result = { catalog: localDesignCatalogPath, resource, prompt: designResourceBrief(resource) };
        const shortcuts = await routeGuidance(resource, action);
        if(shortcuts) result.tech_route_index = shortcuts;
        const links = await capabilityGuidance(resource, shortcuts, action);
        if(links) result.capability_guidance = links;
        const localGuide = resource.reverse_skill && /^[a-z0-9][a-z0-9-]*$/.test(resource.id) ? "methods.md"
          : /^code-animation-[a-z0-9_-]+$/.test(resource.id) ? "prompt.md"
          : resource.complete_workflow === true && /^[a-z0-9_-]+$/.test(resource.id) ? "guide.md" : null;
        if (localGuide && resource.guide === "/guides/design-assets/"+resource.id+"/"+localGuide) {
          const source=(await (await get(resource.guide)).text()).trim();
          const excerpt=source.split(/^\x60\x60\x60/m)[0].trim().slice(0,1600);
          result.guidance={excerpt,truncated:excerpt.length<source.length,path:"library"+resource.guide};
        }
      }
    } else if (options.query) {
      const [{ searchResources }, { data: favorites }] = await Promise.all([
        import("./ai-search.mjs"), post("/actions", { action: "getLibraryFavorites", args: {} }),
      ]);
      const saved = new Set(favorites.resource_ids);
      const scoped=designResourceIds(options.query).length?resources:resources.filter(entry=>resourceInScope(entry,options.projectId));
      const matches = searchResources(scoped, options.query, designResourceIds(options.query).length || 12, sources.modelCandidates, entry => resourceInScope(entry,options.projectId) && saved.has(entry.id));
      const indexed = new Map(scoped.filter(r=>routeIds(r).length).map(r=>[r.id,routeIds(r).length]));
      result = { ...matches, results: matches.results.map(({ label, ...item }) => ({ ...item, title: label, ...(indexed.has(item.id) ? {tech_route_count:indexed.get(item.id)} : {}), ...(saved.has(item.id) ? { favorite: true } : {}) })),
        more: "resources --id <资源ID> --level 1 看摘要，2 看取舍，3 看入口，4 看完整资料。", catalog: localDesignCatalogPath, local_catalog: localDesignCatalogPath };
    } else {
      const [{ data: favorites }, { data: usage }] = await Promise.all([
        post("/actions", { action: "getLibraryFavorites", args: {} }),
        post("/actions", { action: "getDesignResourceUsage", args: {} }),
      ]);
      const saved = new Set(favorites.resource_ids);
      const matches = favoriteFirst(resources.filter(item=>resourceInScope(item,options.projectId)), item => saved.has(item.id),
        (a, b) => (usage.counts[b.id] ?? 0) - (usage.counts[a.id] ?? 0));
      result = {
        total: matches.length,
        results: matches.slice(0, 12).map(({ id, title, kind, summary, author, tech_routes }) => ({ id, ...(routeIds({tech_routes}).length ? {tech_route_count:routeIds({tech_routes}).length} : {}), title, kind: resourceKinds[kind], summary, author, ...(saved.has(id) ? { favorite: true } : {}) })),
        more: "resources --id <资源ID> --level 1 看摘要，2 看取舍，3 看入口，4 看完整资料。",
        catalog: localDesignCatalogPath,
        local_catalog: localDesignCatalogPath,
      };
    }
  }
  else if (command === "health") result = await (await get("/api/health")).json();
  else if (command === "backup") result = await post("/api/backup", {});
  else if (command === "read") { process.stdout.write(await (await get(options.path)).text()); process.exit(0); }
  else if (command === "call") {
    const input = options.argsFile ? parseActionInput(await readFile(options.argsFile, "utf8")) : options.input;
    if (options.action==="saveDesignResource" && input?.entry && Object.hasOwn(input.entry,"user_stacks"))
      throw Error("请省略 user_stacks，保留用户在资源面板指定的技术栈。");
    result = (await post("/actions", { action: options.action, args: input })).data;
  }
  if(command==="context" && !result.unchanged && result.stage!=="imagination" && (options.projectId||options.runId)){
    if(!result.creative_guidance && !options.annotationId && !options.sceneId && result.stage!=="reverse"){
      // Keep the quick path free of media analysis and optional reference text.
      let view=guidance({},[],result.require_batch_review===true);
      if(options.runId && result.project_id){
        try{
          const {data}=await post("/actions",{action:"getDeliveryBoard",args:{
            project_id:result.project_id,run_id:options.runId
          }});
          const snapshot=guidance(data.plan,data.run.required,result.require_batch_review===true);
          view={...view,...(snapshot.required&&{required:snapshot.required})};
        }catch{
          view.notice="未能读取冻结验收清单，不能据此判定无需验收。请读取完整执行单。";
        }
      }
      result.creative_guidance={...view,...(options.runId&&{
        frozen_source:["context","--run",String(options.runId),"--full"],
        ...(result.delivery&&{handoff:result.delivery})
      })};
    }
    const stage=options.styleStage??result.stage??result.inferred_stage;
    try{
      const hub=await post("/api/context-hub",{project:options.projectId||undefined,run:options.runId||undefined,
        scene:options.sceneId??(options.annotationId?result.scene?.id:undefined),annotation:options.annotationId,compact:true,stage:["script","visual","production","review","direction"].includes(stage)?stage:options.runId?"production":"visual"});
      result.context_hub=hub.data.brief;
      if(options.projectId && result.revision) result.revision=createHash("sha256").update(JSON.stringify([result.revision,hub.data.digest,options.sceneId?null:hub.data.assets])).digest("hex").slice(0,20);
      if(!options.sceneId&&!options.annotationId)
        result[result.resume ? "auto_handoff" : "resume"]=handoff(hub.data,options.runId&&!options.full?result:undefined);
      if(options.runId&&hub.data.brief.project)result.optional_imagination={
        read:["context","--project",String(hub.data.brief.project),"--stage","imagination"],
        scope:"仅参考表达方式，不改变执行进度或冻结版本。"};
    }catch(error){result.context_warning=error.message}
  }
  if(command==="context" && options.projectId && options.since && result.revision===options.since && !result.context_warning && !result.issues?.length)
    result={project_id:options.projectId,stage:result.stage,revision:result.revision,unchanged:true};
  console.log(process.env.DIRECTOR_PRETTY?JSON.stringify(result,null,2):JSON.stringify(result));
}
