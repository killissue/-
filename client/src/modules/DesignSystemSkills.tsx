import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { EmptyNote, GhostButton } from "../app/shared";
import { StatusBadge } from "./design-systems/shared";

const PAGE = 24;

export function DesignSystemSkills({ query }: { query: string }) {
  const [offset, setOffset] = useState(0);
  const list = useQuery({
    queryKey: ["design-units", "skill-directory", query, offset],
    queryFn: () => api.listDesignUnits({ kind: "skill", query, limit: PAGE, offset }),
  });
  const sources = useQuery({
    queryKey: ["design-system-catalog"],
    queryFn: () => api.listDesignSystemCatalog({}),
  });
  const sourceNames = new Map(sources.data?.systems.map(system => [system.id, system.name]));
  const total = list.data?.total ?? 0;
  // Keep the pagination recovery available if a system removes the last item on this page.
  const hasPagination = offset > 0 || total > PAGE;
  return <section aria-label="设计系统 Skill" className="mt-6 space-y-3">
    <h3 className="font-display text-base font-bold">设计系统 Skill</h3>
    <p className="text-sm" style={{ color: "var(--dim)" }}>这里仅供查阅，不会自动登记或加入「追加 Skill」。</p>
    {list.isPending ? <p role="status">正在读取设计系统 Skill…</p> : null}
    {list.isError ? <p role="alert">设计系统 Skill 读取失败。<GhostButton onClick={() => void list.refetch()}>重试</GhostButton></p> : null}
    {list.data?.units.length === 0 ? <EmptyNote>没有匹配的设计系统 Skill。</EmptyNote> : null}
    {list.data?.units.length ? <ul className="space-y-3">
      {list.data.units.map(unit => <li key={`${unit.system_id}:${unit.id}`} className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex flex-wrap items-center gap-2">
          <h4 className="font-display text-lg font-bold">{unit.name}</h4>
          <StatusBadge status={unit.status} />
        </div>
        <p className="mt-1 break-words text-sm" style={{ color: "var(--dim)" }}>来源：{sourceNames.get(unit.system_id) ?? unit.system_id} · {unit.id}{unit.version ? ` · ${unit.version}` : ""}</p>
        {unit.tags.length ? <p className="mt-1 break-words text-xs" style={{ color: "var(--dim)" }}>{unit.tags.join(" · ")}</p> : null}
      </li>)}
    </ul> : null}
    {hasPagination ? <div className="flex flex-wrap items-center gap-2 text-xs">
      <GhostButton disabled={!offset || list.isPending} onClick={() => setOffset(Math.max(0, offset - PAGE))}>上一页</GhostButton>
      {total > offset ? <span>{offset + 1}–{Math.min(total, offset + PAGE)} / {total}</span> : null}
      <GhostButton disabled={offset + PAGE >= total || list.isPending} onClick={() => setOffset(offset + PAGE)}>下一页</GhostButton>
    </div> : null}
  </section>;
}
