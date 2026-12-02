// 单元详情：说明、来源、检查项、关系、状态记录、来源追溯、证据与采用统计、历史版本；
// 可编辑的 unit.json 单元还能改状态、标记生产就绪、修改、回退版本、删除。
import { resourceKinds } from "../../../../shared/design-resources.mjs";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { Badge, Chip, fmtDate, GhostButton, PrimaryButton, Select, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { bumpPatch, errorText, KIND_LABEL, StatusBadge, UNIT_ORIGIN_LABEL } from "./shared";
import { UnitEditor } from "./UnitEditor";

type Status = "candidate" | "verified" | "deprecated";
const lines = (text: string) => text.split("\n").map(line => line.trim()).filter(Boolean);

function UsagePanel({ systemId, id }: { systemId: string; id: string }) {
  const usage = useQuery({ queryKey: ["design-unit-usage", systemId, id], queryFn: () => api.getDesignUnitUsage({ system_id: systemId, id }) });
  if (usage.isPending) return <p className="text-xs" style={{ color: "var(--dim)" }}>正在统计采用情况…</p>;
  if (usage.isError) return <p role="alert" className="text-xs">{usage.error.message}</p>;
  const data = usage.data;
  return (
    <section className="design-admin-section">
      <h4>证据与采用</h4>
      <p className="text-xs">
        被 {data.adoption.runs} 张执行单（{data.adoption.projects} 个项目）冻结采用 · 有已验收批次的 {data.adoption.runs_with_accepted} 张
        {data.adoption.acceptance_rate !== null ? ` · 验收率 ${Math.round(data.adoption.acceptance_rate * 100)}%` : ""}
      </p>
      {data.open_cases.length ? <p className="text-xs" style={{ color: "var(--danger, #c0392b)" }}>待复核：{data.open_cases.map(item => `#${item.case_id} ${item.title}`).join("；")}</p> : null}
      {data.proposals.length ? <p className="text-xs" style={{ color: "var(--dim)" }}>来自能力沉淀建议：{data.proposals.map(item => `#${item.id}（执行单 #${item.run_id}，${item.version}）`).join("、")}</p> : null}
      {data.runs.length ? <ul className="text-xs" style={{ color: "var(--dim)" }}>
        {data.runs.slice(0, 30).map(run => <li key={run.run_id}>
          <a href={`?module=runs&run=${run.run_id}`}>#{run.run_id} {run.title}</a> · {run.status} · 冻结 {run.version}{run.current_version ? "（当前版本）" : "（旧版本）"} · 批次 {run.batches}，已验收 {run.accepted_batches.length}
        </li>)}
      </ul> : null}
    </section>
  );
}

function StatusForm({ systemId, id, hash, current, isSkill, provenance, onDone }: { systemId: string; id: string; hash: string; current: Status; isSkill: boolean; provenance: Record<string, unknown> | null; onDone: () => void }) {
  const invalidate = useInvalidate();
  const usage = useQuery({ queryKey: ["design-unit-usage", systemId, id], queryFn: () => api.getDesignUnitUsage({ system_id: systemId, id }) });
  const [status, setStatus] = useState<Status>(current === "verified" && !isSkill ? "deprecated" : "verified");
  const [reason, setReason] = useState("");
  const originalRun = isSkill && typeof provenance?.run_id === "number" ? provenance.run_id : null;
  const originals = originalRun !== null && Array.isArray(provenance?.batch_ids) ? provenance.batch_ids
    .filter((batch): batch is string => typeof batch === "string")
    .map(batch => ({ key: `${originalRun}:${batch}`, run_id: originalRun, batch_id: batch, title: "原始入库证据" })) : [];
  const [picked, setPicked] = useState<string[]>(originals.length === 1 ? [originals[0]!.key] : []);
  const [manual, setManual] = useState("");
  const [ready, setReady] = useState(false);
  const [applies, setApplies] = useState("");
  const [deps, setDeps] = useState("");
  const [reproduce, setReproduce] = useState("");
  const [acceptance, setAcceptance] = useState("");
  const [rollback, setRollback] = useState("");
  const [err, setErr] = useState("");
  const retests = (usage.data?.runs ?? []).filter(run => !isSkill || run.current_version)
    .flatMap(run => run.accepted_batches.map(batch => ({ key: `${run.run_id}:${batch}`, run_id: run.run_id, batch_id: batch, title: run.title })));
  const candidates = [...new Map([...retests, ...originals].map(item => [item.key, item])).values()];
  const save = useMutation({
    mutationFn: async () => {
      const evidence = [
        ...candidates.filter(item => picked.includes(item.key)).map(item => ({ run_id: item.run_id, batch_id: item.batch_id })),
        ...lines(manual).map(line => {
          const match = /^#?(\d+)\s*[:：,，\s]\s*(\S+)$/.exec(line);
          if (!match) throw new Error(`看不懂证据「${line}」，格式为「执行单号:批次 id」`);
          return { run_id: Number(match[1]), batch_id: match[2]! };
        }),
      ];
      return await api.setUnitStatus({
        system_id: systemId, id, expected_hash: hash, status, reason: reason.trim(), evidence,
        ...(ready && status === "verified" ? { production_ready: {
          applies_when: lines(applies), dependencies: lines(deps), reproduce: reproduce.trim(), acceptance: lines(acceptance), rollback: rollback.trim(),
        } } : {}),
      });
    },
    onSuccess: () => { invalidate(); onDone(); },
    onError: error => setErr(errorText(error)),
  });
  return (
    <div className="design-admin-form">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Select aria-label="新状态" value={status} onChange={event => setStatus(event.target.value as Status)}>
          <option value="verified">{isSkill ? "已验证（原始验收 + 换镜头复测）" : "已验证（需要已验收批次）"}</option>
          <option value="candidate">退回未验证</option>
          <option value="deprecated">废弃</option>
        </Select>
        <TextInput aria-label="原因" placeholder="原因（必填）" value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
      </div>
      {status === "verified" && (current !== "verified" || isSkill) ? <div className="text-xs">
        <p>证据（用户已验收的交付批次）：</p>
        {candidates.length ? candidates.map(item => <label key={item.key} className="mr-3 inline-flex items-center gap-1">
          <input type="checkbox" checked={picked.includes(item.key)} onChange={event => setPicked(event.target.checked ? [...picked, item.key] : picked.filter(key => key !== item.key))} />
          #{item.run_id} {item.title} · {item.batch_id}
        </label>) : <p style={{ color: "var(--dim)" }}>冻结了这个单元的执行单里还没有已验收的批次，可在下面手动填写。</p>}
        <TextArea rows={2} aria-label="手动填写证据" placeholder="每行一条：执行单号:批次 id" value={manual} onChange={event => setManual(event.target.value)} />
      </div> : null}
      {status === "verified" ? <label className="flex items-center gap-1 text-xs">
        <input type="checkbox" checked={ready} onChange={event => setReady(event.target.checked)} />同时标记生产就绪（需写齐下面五项）
      </label> : null}
      {ready && status === "verified" ? <div className="grid gap-1 text-xs">
        <TextArea rows={2} aria-label="适用条件" placeholder="适用条件，每行一条" value={applies} onChange={event => setApplies(event.target.value)} />
        <TextArea rows={2} aria-label="依赖版本" placeholder="依赖版本，每行一条" value={deps} onChange={event => setDeps(event.target.value)} />
        <TextInput aria-label="复现方式" placeholder="复现方式" value={reproduce} onChange={event => setReproduce(event.target.value)} />
        <TextArea rows={2} aria-label="最低验收" placeholder="最低验收，每行一条" value={acceptance} onChange={event => setAcceptance(event.target.value)} />
        <TextInput aria-label="回退方式" placeholder="回退方式" value={rollback} onChange={event => setRollback(event.target.value)} />
      </div> : null}
      {err ? <p role="alert" className="text-xs">{err}</p> : null}
      <div className="flex gap-2">
        <PrimaryButton disabled={save.isPending || !reason.trim()} onClick={() => { setErr(""); save.mutate(); }}>{save.isPending ? "正在保存…" : "保存状态"}</PrimaryButton>
        <GhostButton onClick={onDone}>取消</GhostButton>
      </div>
    </div>
  );
}

function VersionsPanel({ systemId, id, hash, editable }: { systemId: string; id: string; hash: string; editable: boolean }) {
  const invalidate = useInvalidate();
  const versions = useQuery({ queryKey: ["unit-versions", systemId, id], queryFn: () => api.listUnitVersions({ system_id: systemId, id }) });
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const rollback = useMutation({
    mutationFn: () => api.rollbackUnit({ system_id: systemId, id, expected_hash: hash, version: target, reason: reason.trim() }),
    onSuccess: () => { setTarget(""); setReason(""); invalidate(); },
  });
  if (!versions.data) return null;
  const data = versions.data;
  return (
    <section className="design-admin-section">
      <h4>版本</h4>
      <ul className="text-xs">
        <li>当前 {data.current.version} <StatusBadge status={data.current.status} ready={data.current.production_ready} /></li>
        {data.archived.map(item => <li key={item.version} style={{ color: "var(--dim)" }}>
          {item.version} <StatusBadge status={item.status} ready={item.production_ready} />
          {item.archived_at ? ` · 存于 ${fmtDate(item.archived_at)}` : ""}{item.reason ? ` · ${item.reason}` : ""}
          {editable ? <> {" "}<button type="button" className="underline" onClick={() => setTarget(item.version)}>回退到此版本</button></> : null}
        </li>)}
      </ul>
      {!data.archived.length ? <p className="text-xs" style={{ color: "var(--dim)" }}>还没有历史版本。项目可在设计系统栈的钉选里写「版本 {id} = 版本号」固定使用历史版本。</p> : null}
      {target ? <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        <span>回退到 {target}（当前版本会存为历史版本）</span>
        <TextInput aria-label="回退原因" placeholder="回退原因（必填）" value={reason} onChange={event => setReason(event.target.value)} />
        <PrimaryButton disabled={!reason.trim() || rollback.isPending} onClick={() => rollback.mutate()}>确认回退</PrimaryButton>
        <GhostButton onClick={() => setTarget("")}>取消</GhostButton>
      </div> : null}
      {rollback.error ? <p role="alert" className="text-xs">{rollback.error.message}</p> : null}
    </section>
  );
}

function StyleSection({ body }: { body: Record<string, unknown> }) {
  const list = (key: string) => (Array.isArray(body[key]) ? body[key] as unknown[] : []);
  const knobs = (key: string) => list(key).map(item => item as { key: string; label: string; description?: string });
  const look = (body["look"] && typeof body["look"] === "object" ? body["look"] : {}) as Record<string, string>;
  const demo = (body["demo"] && typeof body["demo"] === "object" ? body["demo"] : {}) as { film?: string; stills?: string[]; note?: string };
  return (
    <section className="design-admin-section text-xs">
      <h4>影片风格 · {String(body["category"] ?? "")}</h4>
      <p>画面：{[look["palette"], look["materials"], look["rendering"]].filter(Boolean).join("；")}</p>
      {look["typography"] ? <p>字体：{look["typography"]}</p> : null}
      {body["camera"] ? <p>镜头：{String(body["camera"])}</p> : null}
      {body["rhythm"] ? <p>节奏：{String(body["rhythm"])}</p> : null}
      <p>声音：{String(body["sound"] ?? "")}</p>
      <p>招牌动作：{list("signature_moves").join("；")}</p>
      <p>适合：{list("suits").join("、")}{list("avoid_for").length ? ` · 不适合：${list("avoid_for").join("、")}` : ""}</p>
      <p><b>本质（不能改）</b>：{list("essence").join("；")}</p>
      <p><b>可放心改</b>：{knobs("adjustable").map(item => item.label).join("、")}</p>
      {knobs("character").length ? <p><b>会改变性格（需确认）</b>：{knobs("character").map(item => item.label).join("、")}</p> : null}
      {demo.film || demo.stills?.length ? <p>样片：{[demo.film, ...(demo.stills ?? [])].filter(Boolean).join("、")}</p> : demo.note ? <p style={{ color: "var(--dim)" }}>{demo.note}</p> : null}
    </section>
  );
}

export function UnitDetail({ systemId, id, systemEditable, onRemoved }: { systemId: string; id: string; systemEditable: boolean; onRemoved: () => void }) {
  const invalidate = useInvalidate();
  const detail = useQuery({ queryKey: ["design-unit", systemId, id], queryFn: () => api.getDesignUnit({ id, system_id: systemId }) });
  const origin = detail.data?.unit.origin;
  const manifest = useQuery({
    queryKey: ["unit-manifest", systemId, id, detail.data?.unit.content_hash],
    queryFn: () => api.getUnitManifest({ system_id: systemId, id }),
    enabled: origin === "manifest",
  });
  const [mode, setMode] = useState<"" | "status" | "edit" | "remove">("");
  const remove = useMutation({
    mutationFn: () => api.removeUnit({ system_id: systemId, id, expected_hash: manifest.data!.content_hash }),
    onSuccess: () => { invalidate(); onRemoved(); },
  });
  const download = useMutation({
    mutationFn: async (hash: string) => {
      const pack = await api.exportVerifiedSkill({ system_id: systemId, id, expected_hash: hash });
      const bytes = Uint8Array.from(atob(pack.archive_base64), char => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/gzip" }));
      const a = document.createElement("a"); a.href = url; a.download = pack.filename; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    },
  });
  if (detail.isPending) return <p className="text-xs" style={{ color: "var(--dim)" }}>正在读取单元…</p>;
  if (detail.isError) return <p role="alert" className="text-xs">{detail.error.message}</p>;
  const unit = detail.data.unit;
  const body = unit.body as Record<string, unknown>;
  const history = Array.isArray(body["status_history"]) ? body["status_history"] as { at: string; kind: string; from: string | null; to: string; reason: string; version: string; skill_release_sha256?: string; evidence?: { run_id: number; batch_id: string }[] }[] : [];
  const skillRelease = [...history].reverse().find(event => event.kind === "status" && event.version === unit.version);
  const canDistribute = unit.kind === "skill" && unit.status === "verified" && Boolean(skillRelease?.skill_release_sha256);
  const provenance = body["provenance"] && typeof body["provenance"] === "object" ? body["provenance"] as Record<string, unknown> : null;
  const ready = body["production_ready"] && typeof body["production_ready"] === "object" ? body["production_ready"] as Record<string, unknown> : null;
  const editable = systemEditable && origin === "manifest" && manifest.isSuccess && manifest.data.editable;
  const extra = Object.entries(body).filter(([key]) => !["status_history", "provenance", "production_ready"].includes(key));
  return (
    <div className="grid gap-3">
      <header>
        <h3 className="font-display text-lg font-bold">{unit.name}</h3>
        <p className="text-xs" style={{ color: "var(--dim)" }}>{unit.id} · {unit.resource_kind ? resourceKinds[unit.resource_kind] : (KIND_LABEL[unit.kind] ?? unit.kind)} · {unit.version} · {UNIT_ORIGIN_LABEL[unit.origin] ?? unit.origin} · {unit.system_id}</p>
        <div className="mt-1 flex flex-wrap gap-1"><StatusBadge status={unit.status} ready={Boolean(ready)} />{unit.open_case_ids.length ? <Badge tone="danger">待复核 {unit.open_case_ids.length}</Badge> : null}</div>
      </header>
      {unit.description ? <p className="text-sm">{unit.description}</p> : null}
      <section className="design-admin-section text-xs">
        <p>来源：{[unit.source.origin, unit.source.attribution].filter(Boolean).join(" · ") || "未写"} · 许可：{unit.source.license || "未写"}{unit.source.url ? <> · <a href={unit.source.url} target="_blank" rel="noreferrer">链接 ↗</a></> : null}</p>
        {unit.tags.length ? <p>标签：{unit.tags.map(tag => <Chip key={tag}>{tag}</Chip>)}</p> : null}
        {unit.triggers.length ? <p>触发词：{unit.triggers.join("、")}</p> : null}
        {unit.checks.length ? <p>检查项：{unit.checks.join("；")}</p> : null}
        {[...unit.relations.uses, ...unit.relations.conflicts, ...unit.relations.supersedes].length ? <p>
          {unit.relations.uses.length ? `依赖 ${unit.relations.uses.join("、")}；` : ""}{unit.relations.conflicts.length ? `互斥 ${unit.relations.conflicts.join("、")}；` : ""}{unit.relations.supersedes.length ? `取代 ${unit.relations.supersedes.join("、")}` : ""}
        </p> : null}
        <p style={{ color: "var(--dim)" }}>文件：{unit.ref} · 内容哈希 {unit.content_hash.slice(0, 12)}</p>
      </section>
      {unit.kind === "style" ? <StyleSection body={body} /> : null}
      {ready ? <section className="design-admin-section text-xs">
        <h4>生产就绪</h4>
        {(["applies_when", "dependencies", "acceptance"] as const).map(key => Array.isArray(ready[key]) && (ready[key] as string[]).length
          ? <p key={key}>{({ applies_when: "适用条件", dependencies: "依赖版本", acceptance: "最低验收" } as const)[key]}：{(ready[key] as string[]).join("；")}</p> : null)}
        <p>复现方式：{String(ready["reproduce"] ?? "")}</p>
        <p>回退方式：{String(ready["rollback"] ?? "")}</p>
      </section> : null}
      {provenance ? <section className="design-admin-section text-xs">
        <h4>来源追溯</h4>
        <p>能力沉淀建议 #{String(provenance["proposal_id"] ?? "")} · 执行单 <a href={`?module=runs&run=${String(provenance["run_id"] ?? "")}`}>#{String(provenance["run_id"] ?? "")}</a></p>
        {typeof provenance["purpose"] === "string" ? <p>用途：{provenance["purpose"]}</p> : null}
        {Array.isArray(provenance["known_defects"]) && (provenance["known_defects"] as string[]).length ? <p>已知缺陷：{(provenance["known_defects"] as string[]).join("；")}</p> : null}
      </section> : null}
      <UsagePanel systemId={systemId} id={id} />
      {origin === "manifest" && manifest.data ? <VersionsPanel systemId={systemId} id={id} hash={manifest.data.content_hash} editable={editable} /> : null}
      {history.length ? <details className="design-admin-section text-xs">
        <summary className="cursor-pointer">状态记录（{history.length}）</summary>
        <ul style={{ color: "var(--dim)" }}>{[...history].reverse().map((item, index) => <li key={item.at + index}>
          {fmtDate(item.at)} · {({ intake: "吸纳", status: "状态", production_ready: "生产就绪", updated: "修改", rollback: "回退" } as Record<string, string>)[item.kind] ?? item.kind}
          {" · "}{item.from ?? "—"} → {item.to} · {item.version} · {item.reason}{item.evidence?.length ? ` · 证据 ${item.evidence.map(ev => `#${ev.run_id}:${ev.batch_id}`).join("、")}` : ""}
        </li>)}</ul>
      </details> : null}
      {extra.length ? <details className="design-admin-section text-xs">
        <summary className="cursor-pointer">类型相关信息</summary>
        <pre className="font-mono2 max-h-64 overflow-auto whitespace-pre-wrap">{JSON.stringify(Object.fromEntries(extra), null, 2)}</pre>
      </details> : null}
      {origin === "catalog" ? <p className="text-xs" style={{ color: "var(--dim)" }}>这个单元由资料目录生成，请到「能力与资料 → 设计资料库」修改。</p> : null}
      {origin === "capability" ? <p className="text-xs" style={{ color: "var(--dim)" }}>这个单元来自能力表，请到「能力与资料」里修改。</p> : null}
      {unit.kind === "skill" && origin === "manifest" ? <div className="flex flex-wrap items-center gap-2 text-xs">
        {canDistribute ? <GhostButton disabled={download.isPending} onClick={() => download.mutate(unit.content_hash)}>下载已验证 Skill</GhostButton>
          : <span>未开放分发：需复测和验收；首版仅打包单文件 Skill。</span>}
        {download.error ? <span role="alert">{download.error.message}</span> : null}
      </div> : null}
      {editable ? <div className="flex flex-wrap gap-2">
        <GhostButton onClick={() => setMode(mode === "status" ? "" : "status")}>变更状态</GhostButton>
        <GhostButton onClick={() => setMode(mode === "edit" ? "" : "edit")}>修改（新版本）</GhostButton>
        <GhostButton danger onClick={() => setMode(mode === "remove" ? "" : "remove")}>删除单元</GhostButton>
      </div> : null}
      {editable && mode === "status" ? <StatusForm systemId={systemId} id={id} hash={manifest.data!.content_hash} current={unit.status} isSkill={unit.kind === "skill"} provenance={provenance} onDone={() => setMode("")} /> : null}
      {editable && mode === "edit" ? <UnitEditor systemId={systemId} existing={{ manifest: manifest.data!.manifest, content_hash: manifest.data!.content_hash, nextVersion: bumpPatch(unit.version) }} onDone={() => setMode("")} /> : null}
      {editable && mode === "remove" ? <div className="flex flex-wrap items-center gap-2 text-xs">
        <span>删除单元目录（含历史版本）并从设计系统移除？已冻结它的执行单不受影响，但无法再回退。</span>
        <GhostButton danger disabled={remove.isPending} onClick={() => remove.mutate()}>确认删除</GhostButton>
        <GhostButton onClick={() => setMode("")}>取消</GhostButton>
      </div> : null}
      {remove.error ? <p role="alert" className="text-xs">{remove.error.message}</p> : null}
    </div>
  );
}
