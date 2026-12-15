#!/usr/bin/env node
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildRunContext } from "./run-context.mjs";
import { parseDirectorArgs, parseActionInput } from "./director-args.mjs";
import { localDesignCatalogPath, resourceKinds } from "../shared/design-resources.mjs";

import { favoriteFirst } from "../shared/library-ranking.mjs";

const base = process.env.DIRECTOR_URL || "http://127.0.0.1:18735";
async function get(path) {
  const response = await fetch(new URL(path, base), { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(await response.text());
  return response;
}
async function post(path, body) {
  const response = await fetch(new URL(path, base), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || response.statusText);
  return result;
}
try {
  const options = parseDirectorArgs(process.argv.slice(2));
  const { command } = options;
  let result;
  if (command === "index") result = (await post("/actions", { action: "getIndex", args: {} })).data;
  else if (command === "search") {
    const action = async (name, args = {}) => (await post("/actions", { action: name, args })).data;
    if (options.id !== undefined) {
      const { capabilities } = await action("listCapabilities");
      const capability = capabilities.find(item => item.id === options.id);
      if (!capability) throw new Error(`能力不存在：${options.id}`);
      result = { capability };
    } else {
      const { searchDirector } = await import("./ai-search.mjs");
      let capabilityRequest;
      const capabilities = () => capabilityRequest ??= action("listCapabilities").then(value => value.capabilities);
      result = await searchDirector(options, {
        lessons: (query, limit) => action("searchLessons", { query, limit }),
        resources: async () => (await (await get(localDesignCatalogPath)).json()).resources,
        capabilities,
        skills: async () => {
          const skills = [];
          let total = 0;
          do {
            const page = await action("listDesignUnits", { kind: "skill", limit: 200, offset: skills.length });
            skills.push(...page.units);
            total = page.total;
            if (!page.units.length) break;
          } while (skills.length < total);
          const registered = (await capabilities().catch(() => [])).filter(item => ["skill", "skill-pack"].includes(item.kind.toLowerCase()));
          return [...skills, ...registered];
        },
      });
    }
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
      result = { ...focused.data, frame_preview, review_url: new URL(`/?module=runs&run=${runId}`, base).href,
        read_ms: Math.round(performance.now() - began) };
    } else if (!options.full) {
      try {
        const brief = await post("/actions", { action: "getRunBrief", args: { run_id: runId, ...(options.sceneId ? { scene_id: options.sceneId } : {}) } });
        result = { ...brief.data,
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
  else if (command === "actions") result = await (await get(`/api/actions?schema=1${options.name ? `&name=${encodeURIComponent(options.name)}` : ""}`)).json();
  else if (command === "resources") {
    const load = async (path) => (await get(path)).json();
    const { resources } = await load(localDesignCatalogPath);
    if (options.id) {
      const resource = resources.find(item => item.id === options.id);
      if (!resource) throw new Error(`设计资料不存在：${options.id}`);
      result = { catalog: localDesignCatalogPath, resource };
      const localGuide = /^code-animation-[a-z0-9_-]+$/.test(resource.id) ? "prompt.md"
        : resource.complete_workflow === true && /^[a-z0-9_-]+$/.test(resource.id) ? "guide.md" : null;
      if (localGuide && resource.guide === "/guides/design-assets/"+resource.id+"/"+localGuide) {
        const source=(await (await get(resource.guide)).text()).trim();
        const excerpt=source.split(/^\x60\x60\x60/m)[0].trim().slice(0,1600);
        result.guidance={excerpt,truncated:excerpt.length<source.length,path:"library"+resource.guide};
      }
    } else if (options.query) {
      const [{ searchResources }, { data: favorites }] = await Promise.all([
        import("./ai-search.mjs"), post("/actions", { action: "getLibraryFavorites", args: {} }),
      ]);
      const saved = new Set(favorites.resource_ids);
      const matches = searchResources(resources, options.query, 12);
      result = { ...matches, results: matches.results.map(({ label, ...item }) => ({ ...item, title: label, ...(saved.has(item.id) ? { favorite: true } : {}) })),
        more: "resources --id <资源ID>；默认显示前 12 项，可缩小查询范围。", catalog: localDesignCatalogPath, local_catalog: localDesignCatalogPath };
    } else {
      const [{ data: favorites }, { data: usage }] = await Promise.all([
        post("/actions", { action: "getLibraryFavorites", args: {} }),
        post("/actions", { action: "getDesignResourceUsage", args: {} }),
      ]);
      const saved = new Set(favorites.resource_ids);
      const matches = favoriteFirst(resources, item => saved.has(item.id),
        (a, b) => (usage.counts[b.id] ?? 0) - (usage.counts[a.id] ?? 0));
      result = {
        total: matches.length,
        results: matches.slice(0, 12).map(({ id, title, kind, summary, author }) => ({ id, title, kind: resourceKinds[kind], summary, author, ...(saved.has(id) ? { favorite: true } : {}) })),
        more: "resources --id <资源ID>；默认显示前 12 项，可缩小查询范围。",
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
    result = (await post("/actions", { action: options.action, args: input })).data;
  }
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
}
