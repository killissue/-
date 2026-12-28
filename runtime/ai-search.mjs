import { designResourceIds, isProjectCache, resourceInScope, resourceKinds } from "../shared/design-resources.mjs";
import { keywordPosition, normalizeKeywordText as normalize, retrievalTerms } from "../shared/retrieval-keywords.mjs";

const compact = (text = "", max = 160) => {
  const chars = Array.from(text.replace(/\s+/gu, " ").trim());
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
};
const compareId = (a, b) => a < b ? -1 : a > b ? 1 : 0;

function excerpt(value, index) {
  const text = value.replace(/\s+/gu, " ").trim();
  const points = Array.from(text);
  const location = Array.from(normalize(text).slice(0, index)).length;
  const start = Math.max(0, Math.min(points.length - 1, location) - 42);
  return `${start ? "…" : ""}${compact(points.slice(start).join(""), start ? 149 : 150)}`;
}

function rank(records, query, limit, describe, favorite = (_entry) => false, preferenceTieOnly = false) {
  const terms = retrievalTerms(query);
  const phrase = normalize(query).trim().replace(/\s+/gu, " ");
  const ranked = [];
  for (const record of records) {
    const { fields, ...item } = describe(record);
    const exact = phrase === normalize(item.id) ? 2 : phrase === normalize(item.label) ? 1 : 0;
    const byTerm = new Map();
    let phraseMatch;
    for (const [field, value, weight] of fields) {
      if (!value) continue;
      const text = normalize(value).trim().replace(/\s+/gu, " ");
      if (!phraseMatch) {
        const index = keywordPosition(text, phrase);
        if (index >= 0) phraseMatch = { field, value, index };
      }
      for (const term of terms) {
        const index = keywordPosition(text, term);
        if (index >= 0 && weight > (byTerm.get(term)?.weight ?? 0)) byTerm.set(term, { field, value, index, weight });
      }
    }
    if (!exact && !phraseMatch && !byTerm.size) continue;
    let best;
    let weight = 0;
    for (const match of byTerm.values()) {
      if (!best || match.weight > best.weight) best = match;
      weight += match.weight;
    }
    best ??= phraseMatch;
    ranked.push({ exact, favorite: favorite(record) === true, fullPhrase: Boolean(phraseMatch), coverage: byTerm.size, weight,
      item, best, matchedTerms: terms.filter(term => byTerm.has(term)) });
  }
  ranked.sort((a, b) => b.exact - a.exact || (!preferenceTieOnly ? Number(b.favorite) - Number(a.favorite) : 0) || b.coverage - a.coverage || Number(b.fullPhrase) - Number(a.fullPhrase)
    || b.weight - a.weight || (preferenceTieOnly ? Number(b.favorite) - Number(a.favorite) : 0) || compareId(a.item.id, b.item.id));
  const results = ranked.slice(0, limit).map(({ exact, item, best, matchedTerms, favorite }) => {
    const evidence = exact === 2 ? { field: "id", quote: item.id } : exact === 1 ? { field: "title", quote: compact(item.label, 150) }
      : { field: best.field, quote: excerpt(best.value, best.index) };
    return { ...item, ...(favorite && { favorite: true }), label: compact(item.label, 100), summary: compact(item.summary), source: compact(item.source, 120), matched_terms: matchedTerms, evidence };
  });
  return { total: ranked.length, has_more: ranked.length > limit, results };
}

function describeResource(entry) {
  return {
    id: entry.id, label: entry.title, kind: resourceKinds[entry.kind], summary: entry.summary, source: entry.source,
    storage: isProjectCache(entry) ? "project_cache" : "long_term",
    ...(entry.reverse_skill && {reverse_kind:entry.reverse_skill.kind}),
    author: entry.author ? compact(entry.author, 80) : undefined,
    read_more: { argv: ["resources", "--id", entry.id] },
    fields: [["id", entry.id, 9], ["title", entry.title, 8], ["keywords", entry.keywords?.join("、"), 7], ...(entry.kind==="model"?[["kind","三维模型 3D GLB",2]]:[]), ["summary", entry.summary, 4],
      ["keep", entry.keep, 3], ["replace", entry.replace, 3], ["note", entry.note, 2], ["source", entry.source, 1], ["author", entry.author, 1]],
  };
}

/** @param {any[]} records @param {string} query @param {number} limit @param {((query:string)=>any[])|undefined} [models] @param {(entry:any)=>boolean} [favorite] */
export function searchResources(records, query, limit, models = undefined, favorite = (_entry) => false) {
  const ids = designResourceIds(query);
  if (!ids.length) {
    // A declared model class is a filter, not evidence that an unrelated
    // object's model solves the requested subject. Type-only queries still list models.
    const typeWords=/三维模型|三维|模型|3d|glb/giu;
    const normalized=normalize(query);
    const typed=/(?:三维|模型|3d|glb)/iu.test(normalized);
    if(typed){
      const subjects=retrievalTerms(normalized.replace(typeWords," ").trim()).filter(word=>!["库","全部","所有","本地","资料","资源","列表","有哪些","低模","低多边形"].includes(word));
      if(subjects.length)records=records.filter(entry=>{
        if(entry.kind!=="model"||normalized.trim()===normalize(entry.id))return true;
        const text=normalize([entry.title,entry.summary,...(entry.keywords??[])].join(" "));
        return subjects.some(term=>keywordPosition(text,term)>=0);
      });
    }
    const extra = models?.(query) ?? [];
    if (!extra.length) return rank(records, query, limit, describeResource, favorite);
    const local = new Set(extra);
    return rank([...records,...extra], query, limit, entry => {
      const row = describeResource(entry);
      return local.has(entry) ? {...row,kind:"GLB",storage:"local_model"} : row;
    }, favorite);
  }
  const byId = new Map(records.map(entry => [entry.id, entry]));
  const found = ids.filter(id => byId.has(id));
  const missing = ids.filter(id => !byId.has(id));
  const results = found.slice(0, limit).flatMap(id => rank([byId.get(id)], id, 1, describeResource, favorite).results);
  return { total: found.length, has_more: found.length > limit, results, missing_ids: missing };
}

// Contract text is registered metadata, not an inferred semantic alias. Reuse it
// in the keyword bridge and normal CLI retrieval; no capability is chosen here.
export function capabilitySearchFields(entry) {
  return [["id", entry.slug, 9], ["title", entry.name, 8], ["triggers", entry.triggers.join("、"), 7],
    ["description", entry.description, 4], ["inputs", entry.inputs, 3], ["outputs", entry.outputs, 3],
    ["checks", entry.checks.join("、"), 2], ...(entry.contracts ?? []).flatMap(contract => [
      ["contract.effect", contract.effect, 8],
      ["contract.gives", contract.gives, 5],
      ["contract.applies_when", contract.applies_when, 4],
      ["contract.accepts", contract.accepts.join("、"), 4],
      ["contract.produces", contract.produces.join("、"), 4],
      ["contract.check", contract.check, 2],
    ])];
}

export function searchCapabilities(records, query, limit, favorite = (_entry) => false) {
  return rank(records, query, limit, entry => ({
    id: entry.slug, label: entry.name, kind: entry.kind, status: entry.status, summary: entry.description, source: entry.repo_url,
    read_more: { argv: ["search", "--scope", "capabilities", "--id", String(entry.id)] },
    fields: capabilitySearchFields(entry),
  }), entry => entry.status !== "deprecated" && favorite(entry));
}

export function searchSkills(records, query, limit, favorite = (_entry) => false) {
  return rank(records.filter(entry => entry.status !== "deprecated"), query, limit, entry => {
    if (entry.reverse_skill) return {
      id:entry.id, label:entry.title, kind:"逆向 Skill", reverse_kind:entry.reverse_skill.kind, status:"candidate",
      source:entry.source, summary:entry.summary, read_more:{argv:["resources","--id",entry.id]},
      fields:[["id",entry.id,9],["title",entry.title,8],["keywords",entry.keywords.join("、"),7],["summary",entry.summary,4]],
    };
    if (entry.slug) return {
      id: entry.slug, label: entry.name, kind: entry.kind === "skill-pack" ? "完整 Skill 包" : "Skill",
      status: entry.status, version: entry.version, source: entry.repo_url, summary: entry.description,
      read_more: { argv: ["search", "--scope", "capabilities", "--id", String(entry.id)] },
      fields: [["id", entry.slug, 9], ["title", entry.name, 8], ["triggers", entry.triggers.join("、"), 7], ["description", entry.description, 4]],
    };
    return {
    id: entry.id, label: entry.name, kind: "Skill", status: entry.status, version: entry.version,
    system_id: entry.system_id, summary: entry.tags.join("、"), source: entry.ref,
    read_more: { argv: ["call", "getDesignUnit", "--json", JSON.stringify({ id: entry.id, system_id: entry.system_id })] },
    fields: [["id", entry.id, 9], ["title", entry.name, 8], ["triggers", entry.triggers.join("、"), 7],
      ["tags", entry.tags.join("、"), 6]],
    };
  }, favorite);
}

export function searchDesignUnits(records, query, limit) {
  return rank(records, query, limit, u=>({
    id:u.id,label:u.name,kind:u.kind,status:u.status,source:u.ref,system_id:u.system_id,summary:u.tags.join("、"),
    read_more:{argv:["call","getDesignUnit","--json",JSON.stringify({id:u.id,system_id:u.system_id})]},
    fields:[["id",u.id,9],["title",u.name,8],["triggers",u.triggers.join("、"),7],["tags",u.tags.join("、"),6],
      ...(u.semantic_family?[["semantic.family",u.semantic_family,8],["semantic.techniques",(u.semantic_techniques??[]).join("、"),8]]:[])],
  }), u=>u.favorite===true, true);
}

export function searchFilmTypes(records, query, limit) {
  return rank(records, query, limit, f=>({
    id:f.id,label:f.label,kind:"片型分类",summary:f.description,source:"片型目录",
    read_more:{argv:["call","listFilmTypes","--json",JSON.stringify({id:f.id})]},
    fields:[["id",f.id,9],["title",f.label,8],["keywords",f.keywords.join("、"),7],["description",f.description,4]],
  }));
}

export async function searchDirector({ query, scope, limit, projectId = undefined }, load) {
  const sources = scope === "all" && designResourceIds(query).length ? ["resources"]
    : scope === "all" ? ["lessons", "resources", "capabilities", "skills", "guides", "projects", "units"].filter(key=>load[key]) : [scope];
  const favorites = sources.some(key => ["resources","capabilities","skills","guides"].includes(key))
    ? await Promise.resolve().then(() => load.favorites?.()).catch(() => undefined) : undefined;
  const resourceIds = new Set(favorites?.resource_ids ?? []), capabilityIds = new Set(favorites?.capability_ids ?? []);
  const savedResource = entry => resourceInScope(entry,projectId) && resourceIds.has(entry.id);
  const scopedResources = entries => designResourceIds(query).length ? entries : entries.filter(entry=>resourceInScope(entry,projectId));
  const operations = {
    lessons: async () => {
      const page = await load.lessons(query, limit);
      return { total: page.total, has_more: page.has_more, results: page.lessons.map(lesson => ({
        id: lesson.id, label: compact(lesson.rule, 100), status: lesson.status, source: lesson.source_project,
        matched_terms: lesson.matched_terms, matched_fields: lesson.matched_fields, excerpt: lesson.excerpt,
        read_more: { argv: ["lessons", "--id", String(lesson.id)] },
      })) };
    },
    guides: async () => rank(await load.guides(),query,limit,g=>({
      id:g.id,label:g.title,kind:g.category,summary:g.summary,source:"指南库",
      read_more:{argv:["read","/guides/"+g.id+".md"]},
      fields:[["id",g.id,9],["title",g.title,8],["category",g.category,6],["summary",g.summary,4]],
    }), g => favorites?.picker_stats?.guide?.[g.id]?.favorite === true),
    projects: async () => rank(await load.projects(),query,limit,p=>({
      id:String(p.id),label:p.name,kind:p.project_mode??"production",summary:p.goal,source:"本地项目",
      read_more:{argv:["context","--project",String(p.id)]},
      fields:[["id",String(p.id),9],["title",p.name,8],["goal",p.goal,5]],
    })),
    units: async () => searchDesignUnits(await load.units(),query,limit),
    resources: async () => searchResources(scopedResources(await load.resources()), query, limit, load.modelCandidates, savedResource),
    capabilities: async () => searchCapabilities(await load.capabilities(), query, limit, c => capabilityIds.has(c.id)),
    skills: async () => searchSkills((await load.skills()).filter(s=>!s.reverse_skill||resourceInScope(s,projectId)), query, limit, s => s.slug ? capabilityIds.has(s.id) : s.reverse_skill ? savedResource(s) : false),
  };
  const pages = await Promise.allSettled(sources.map(source => operations[source]()));
  if (pages.every(page => page.status === "rejected")) throw new Error(`检索来源不可用：${sources.join("、")}。${compact(pages[0].reason?.message || String(pages[0].reason))}`);
  return { query, query_terms: retrievalTerms(query), limit_per_source: limit,
    sections: Object.fromEntries(sources.map((source, i) => {
      const page = pages[i];
      return [source, page.status === "fulfilled" ? page.value : { error: compact(page.reason?.message || String(page.reason)) }];
    })) };
}
