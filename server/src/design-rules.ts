import { createHash, randomUUID } from "node:crypto";
import { propertyLabels, type Candidate, type DesignContract, type DesignOperation, type DesignRule, type DesignState, type DesignStatus, type PropertyKey, type Segment } from "../../shared/design-space";

export const designHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const optionFor = (segment: Segment) => segment.candidates.find(item => item.id === segment.selected?.id && item.revision === segment.selected.revision);
const label = (key: PropertyKey) => propertyLabels[key];
const ordered = (items: [string, string][]) => items.sort(([a], [b]) => a.localeCompare(b));
const referenceOf = (segment?: Segment) => segment ? JSON.stringify([segment.id, segment.selected]) : "";
const constraintsFor = (state: DesignState, segment: Segment) => state.rules.filter(rule => [null, segment.scene_id].includes(rule.scene_id));
const color = (text: string) => /^#[a-f0-9]{6}$/i.test(text) ? [1, 3, 5].map(index => Number.parseInt(text.slice(index, index + 2), 16)) : null;

function compatible(rule: DesignRule, actual: string | undefined): boolean | null {
  if (!actual) return null;
  if (rule.key === "duration") return Number.isFinite(Number(actual)) && Number(actual) > 0 ? Number(actual) <= Number(rule.value) : null;
  if (rule.kind === "hard") return actual.toLowerCase() === rule.value.toLowerCase();
  if (actual === rule.value) return true;
  if (rule.key === "tone") {
    const from = color(actual), to = color(rule.value);
    if (from && to) return from.every((channel, i) => Math.abs(channel - to[i]!) <= 24);
  }
  return null;
}

export function activeRules(state: DesignState, segment: Segment, option?: Candidate) {
  const applicable = constraintsFor(state, segment);
  const keys = option ? new Set([...option.keys, ...Object.keys(option.features)]) : new Set(Object.keys(propertyLabels));
  return applicable.filter(rule => rule.kind !== "free" && (rule.kind === "hard" || keys.has(rule.key)) &&
    (rule.kind === "hard" || rule.scene_id !== null || !applicable.some(other => other.scene_id !== null && other.key === rule.key && other.kind !== "free")));
}

export function designIndex(state: DesignState) {
  const segments = new Map(state.segments.map((segment, index) => [segment.id, { segment, index }]));
  const edges = new Map<string, DesignState["relations"]>();
  for (const edge of state.relations) edges.set(edge.from, [...(edges.get(edge.from) ?? []), edge]);
  return { segments, edges };
}

type External = Map<string, string>;
export function designBasis(state: DesignState, segment: Segment, option: Candidate | undefined, index: ReturnType<typeof designIndex>, external: External) {
  const position = index.segments.get(segment.id)!.index;
  const leaves: [string, string][] = [["text", designHash(segment.text)], ["scope", String(segment.scene_id ?? "")]];
  const externalSource = external.get(segment.source.ref);
  if (externalSource && externalSource !== segment.source.revision) leaves.push(["source", externalSource]);
  for (const rule of activeRules(state, segment, option)) leaves.push([`rule:${rule.key}:${rule.scene_id ?? "global"}`, JSON.stringify([rule.kind, rule.value, rule.source])]);
  for (const item of segment.overrides) leaves.push([`override:${item.key}`, JSON.stringify([item.value, item.reason])]);
  if (option?.neighbors) {
    leaves.push(["previous", referenceOf(state.segments[position - 1])], ["next", referenceOf(state.segments[position + 1])]);
  }
  for (const edge of index.edges.get(segment.id) ?? []) {
    leaves.push([`link:${edge.kind}:${edge.to}`, JSON.stringify([edge.source, edge.confidence, referenceOf(index.segments.get(edge.to)?.segment)])]);
  }
  if (option?.preview) leaves.push(["media", JSON.stringify(option.preview)]);
  if (option?.reference_measurement) leaves.push(["reference_measurement", designHash(option.reference_measurement)]);
  if (segment.motion_reference) {
    const {collection_id,analysis,target_start_frame}=segment.motion_reference;
    leaves.push(["motion_reference", JSON.stringify([collection_id,analysis.id,target_start_frame])]);
  }
  if (segment.music_reference) {
    const {key,start_frame,marks}=segment.music_reference;
    leaves.push(["music_reference", JSON.stringify([key,start_frame,marks])]);
  }
  if (segment.effect_tuning) leaves.push(["effect_tuning",JSON.stringify(segment.effect_tuning)]);
  if (option?.annotation) leaves.push(["annotation", JSON.stringify([option.annotation, external.get(`annotation:${option.annotation.annotation_id}`) ?? "unavailable"])]);
  return ordered(leaves);
}

export function designProjection(state: DesignState, external: External) {
  const index = designIndex(state);
  return state.segments.map(segment => {
    const option = optionFor(segment);
    const dependencies = designBasis(state, segment, option, index, external);
    const fingerprint = designHash(dependencies);
    const conflicts: string[] = [];
    const known = new Map<PropertyKey, boolean>();
    if (option) for (const rule of activeRules(state, segment, option)) {
      if (segment.overrides.some(item => item.key === rule.key)) continue;
      const verdict = compatible(rule, option.features[rule.key]);
      if (rule.kind === "hard" && verdict === false) conflicts.push(`${label(rule.key)}违反${rule.scene_id ? "场景" : "作品"}硬约束「${rule.value}」`);
      known.set(rule.key, (known.get(rule.key) ?? true) && verdict === true);
    }
    const confirmed = segment.confirmation;
    const sameOption = option && confirmed && option.id === confirmed.option.id && option.revision === confirmed.option.revision;
    let status: DesignStatus = "gray";
    let reasons: string[] = ["候选尚未确认"];
    if (conflicts.length) { status = "red"; reasons = conflicts; }
    else if (sameOption) {
      const before = new Map(confirmed.dependencies);
      const after = new Map(dependencies);
      const changed = [...new Set([...before.keys(), ...after.keys()])].filter(key => before.get(key) !== after.get(key));
      const pending = changed.filter(key => {
        if (!key.startsWith("rule:")) return true;
        const property = key.split(":")[1] as PropertyKey;
        return segment.overrides.some(item => item.key === property) || (after.has(key) && known.get(property) !== true);
      });
      status = pending.length ? "yellow" : "green";
      reasons = pending.map(key => {
        if (key === "text" || key === "source") return "原文或来源版本变化";
        if (key === "scope") return "段落作用域变化";
        if (key === "annotation") return "引用批注的要求版本变化";
        if (key.startsWith("rule:") || key.startsWith("override:")) return `${label(key.split(":")[1] as PropertyKey)}规则或例外变化，需要复核`;
        return "相邻方案、引用或跨段关系变化";
      });
    }
    return { id: segment.id, status, reasons: [...new Set(reasons)], fingerprint, contract_active: status === "green" && !!sameOption, dependencies };
  });
}

export function newSegment(title: string, text: string, scene: number | null, source?: Segment["source"]): Segment {
  const id = randomUUID();
  return { id, title, text, scene_id: scene, source: source ?? { kind: "manual", ref: id, revision: designHash(text), start: 0, end: text.length },
    candidates: [], selected: null, confirmation: null, overrides: [] };
}

export function applyDesignOperation(state: DesignState, op: Exclude<DesignOperation, { kind: "initialize" | "restore" | "sketch" | "adopt_script_paragraph" | "motion_reference" | "music_reference" | "effect_tuning" }>, actor: "user" | "ai", now: string, external: External) {
  const touched: string[] = [];
  const mapping: Record<string, string[]> = {};
  const get = (id: string) => {
    const segment = state.segments.find(item => item.id === id);
    if (!segment) throw new Error("段落不存在或已归档");
    touched.push(id);
    return segment;
  };
  if (actor === "ai" && !["candidate", "rule", "relation"].includes(op.kind)) throw new Error("该设计决定需要用户确认");
  switch (op.kind) {
    case "append": { const segment = newSegment(op.title, op.text, op.scene_id); state.segments.push(segment); touched.push(segment.id); break; }
    case "edit": { const segment = get(op.segment_id); segment.title = op.title; segment.text = op.text; if (op.scene_id !== undefined) segment.scene_id = op.scene_id; break; }
    case "split": {
      const segment = get(op.segment_id);
      if ((op.first + op.second).replace(/\s/g, "") !== segment.text.replace(/\s/g, "")) throw new Error("拆分须保留段落原文，请先单独保存文字修改");
      const position = state.segments.indexOf(segment);
      const boundary = Math.max(segment.source.start, Math.min(segment.source.end, segment.source.start + segment.text.indexOf(op.second, Math.max(0, op.first.length - 1))));
      const newOnLeft = op.second.length > op.first.length;
      const other = newSegment(`${segment.title} · ${newOnLeft ? "上段" : "下段"}`.slice(0, 120), newOnLeft ? op.first : op.second, segment.scene_id,
        { ...segment.source, ...(newOnLeft ? { end: boundary } : { start: boundary }) });
      segment.text = newOnLeft ? op.second : op.first;
      segment.source = { ...segment.source, ...(newOnLeft ? { start: boundary } : { end: boundary }) };
      state.segments.splice(position + (newOnLeft ? 0 : 1), 0, other);
      mapping[segment.id] = newOnLeft ? [other.id, segment.id] : [segment.id, other.id];
      touched.push(other.id);
      break;
    }
    case "merge": {
      const segment = get(op.segment_id);
      const position = state.segments.indexOf(segment);
      const next = state.segments[position + 1];
      if (!next) throw new Error("没有可合并的下一段");
      segment.text += `\n\n${next.text}`;
      if (segment.source.ref === next.source.ref && segment.source.revision === next.source.revision) segment.source.end = Math.max(segment.source.end, next.source.end);
      state.segments.splice(position + 1, 1);
      state.archived.push(next);
      state.aliases[next.id] = segment.id;
      mapping[next.id] = [segment.id];
      const unique = new Map<string, DesignState["relations"][number]>();
      for (const edge of state.relations) {
        const from = edge.from === next.id ? segment.id : edge.from;
        const to = edge.to === next.id ? segment.id : edge.to;
        if (from !== to) unique.set(`${from}:${to}:${edge.kind}`, { ...edge, from, to });
      }
      state.relations = [...unique.values()];
      touched.push(next.id);
      break;
    }
    case "move": {
      const segment = get(op.segment_id);
      const index = state.segments.indexOf(segment);
      const next = index + op.offset;
      if (!state.segments[next]) throw new Error("段落已位于边界");
      state.segments.splice(index, 1);
      state.segments.splice(next, 0, segment);
      break;
    }
    case "archive": { const segment = get(op.segment_id); state.segments.splice(state.segments.indexOf(segment), 1); state.archived.push(segment); mapping[segment.id] = []; break; }
    case "rule": {
      const { rule } = op;
      if (rule.kind === "hard" && actor !== "user") throw new Error("硬约束只接受用户明确设定");
      if (actor === "ai" && state.rules.some(item => item.key === rule.key && item.scene_id === rule.scene_id && item.source === "user")) throw new Error("AI 不能覆盖用户规则");
      if (rule.key === "duration" && (!(Number(rule.value) > 0) || !Number.isFinite(Number(rule.value)))) throw new Error("时长规则需要大于零的秒数");
      state.rules = state.rules.filter(item => item.key !== rule.key || item.scene_id !== rule.scene_id);
      state.rules.push({ ...rule, source: actor });
      break;
    }
    case "remove_rule": state.rules = state.rules.filter(item => item.key !== op.key || item.scene_id !== op.scene_id); break;
    case "override": { const segment = get(op.segment_id); segment.overrides = [...segment.overrides.filter(item => item.key !== op.override.key), op.override]; break; }
    case "remove_override": { const segment = get(op.segment_id); segment.overrides = segment.overrides.filter(item => item.key !== op.key); break; }
    case "candidate": {
      const segment = get(op.segment_id);
      const previous = op.previous_id ? [...segment.candidates].reverse().find(item => item.id === op.previous_id) : undefined;
      if (op.previous_id && !previous) throw new Error("原候选不存在");
      const candidate = { ...op.candidate, id: previous?.id ?? randomUUID(), revision: (previous?.revision ?? 0) + 1, author: actor, at: now, source_fingerprint: "" };
      candidate.source_fingerprint = designHash(designBasis(state, segment, candidate, designIndex(state), external));
      segment.candidates.push(candidate);
      break;
    }
    case "select": {
      const segment = get(op.segment_id);
      if (!segment.candidates.some(option => option.id === op.option.id && option.revision === op.option.revision)) throw new Error("候选版本不存在");
      segment.selected = op.option;
      break;
    }
    case "relation": {
      get(op.relation.from); get(op.relation.to);
      if (op.relation.from === op.relation.to || (actor === "ai" && op.relation.source !== "ai")) throw new Error("关系来源无效或引用自身");
      if (actor === "ai" && state.relations.some(edge => edge.from === op.relation.from && edge.to === op.relation.to && edge.kind === op.relation.kind && edge.source === "user")) throw new Error("AI 不能覆盖用户确认的关系");
      state.relations = state.relations.filter(edge => edge.from !== op.relation.from || edge.to !== op.relation.to || edge.kind !== op.relation.kind);
      state.relations.push({ ...op.relation, at: now });
      break;
    }
    case "remove_relation": {
      get(op.from);
      state.relations = state.relations.filter(edge => edge.from !== op.from || edge.to !== op.to || edge.kind !== op.relation_kind);
      break;
    }
    case "confirm":
    case "review_many": {
      const statuses = new Map(designProjection(state, external).map(item => [item.id, item]));
      const ids = op.kind === "confirm" ? [op.segment_id] : [...new Set(op.segment_ids)];
      for (const id of ids) {
        const segment = get(id), option = optionFor(segment), status = statuses.get(id)!;
        if (!option || status.status === "red" || (op.kind === "review_many" && status.status !== "yellow")) throw new Error("只有已选且无硬约束冲突的段落可以确认，批量操作仅支持黄灯");
        const rules = activeRules(state, segment, option);
        const contract: DesignContract = { id: randomUUID(), basis: status.fingerprint, dependencies: status.dependencies, option: segment.selected!,
          segment_id: id, scope: segment.title, approved_at: now, approver: "user",
          invariants: rules.filter(rule => rule.kind === "hard" && !segment.overrides.some(item => item.key === rule.key)).map(rule => `${label(rule.key)} · ${rule.value}`),
          allowed_variations: segment.overrides.map(item => `${label(item.key)} · ${item.value} · ${item.reason}`),
          acceptance: [option.description], sources: option.preview ? [option.preview] : [], annotations: option.annotation ? [option.annotation] : [],
          ...(option.reference_measurement ? { reference_measurement: option.reference_measurement } : {}) };
        segment.confirmation = contract;
      }
      break;
    }
  }
  return { touched, mapping };
}
