import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { useCapabilityUsage, useLibraryFavorites } from "./library-favorites";
import { useState, type FormEvent } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RunStep } from "../../shared/execution";
import { api, type ApiRequest } from "./api";

type Change = ApiRequest<typeof api, "recordRunStepCapability">["change"];

export function StepCapabilities({ runId, step }: { runId: number; step: RunStep }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [opened, setOpened] = useState(false);
  const [scene, setScene] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState("");
  const options = useQuery({
    queryKey: ["step-capabilities", runId, step.key, scene], enabled: open,
    placeholderData: keepPreviousData,
    queryFn: () => api.getRunStepCapabilities({ run_id: runId, key: step.key, ...(scene ? { scene_id: scene } : {}) }),
  });
  const update = useMutation({
    mutationFn: ({ slug, change }: { slug: string; change: Change }) =>
      api.recordRunStepCapability({ run_id: runId, key: step.key, slug, change }),
    onMutate: () => setNotice(""),
    onSuccess: async (_, { change }) => {
      await Promise.all(["step-capabilities", "runs"].map(key => client.invalidateQueries({ queryKey: [key] })));
      setNotice(change.kind === "use" ? "已登记实际使用" : "选用已更新");
    },
  });
  const favorites = useLibraryFavorites(open);
  const { compare } = useCapabilityUsage(open);
  const registry = useQuery({ queryKey: ["capabilities", ""], queryFn: () => api.listCapabilities({}), enabled: open });
  const favoriteSlugs = new Set(registry.data?.capabilities.filter(item => favorites.capabilities.has(item.id)).map(item => item.slug));
  const isFavorite = (item: { slug: string }) => favoriteSlugs.has(item.slug);
  const available = favoriteFirst(options.data?.options ?? [], isFavorite, compare);
  const recordable = available.filter(item => item.status !== "removed");
  const visible = showAll ? available : available.filter(item => item.matched.length || item.chosen || item.used || isFavorite(item));
  function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const slug = String(fields.get("capability") || "");
    const evidence = String(fields.get("evidence") || "").trim();
    if (!slug || !evidence || update.isPending) return;
    update.mutate({ slug, change: { kind: "use", evidence } }, { onSuccess: () => form.reset() });
  }
  return <details className="goal-step-capabilities" onToggle={event => { const expanded=event.currentTarget.open; setOpen(expanded); if (expanded) setOpened(true); }}>
    <summary>能力建议与选用{step.capability_choices?.length ? " · " + step.capability_choices.length + " 项" : ""}</summary>
    {opened ? <>
      {options.isPending ? <p role="status">正在读取能力建议…</p> : null}
      {options.isError ? <p role="alert">{options.error.message}</p> : null}
      {options.data ? <fieldset className="grid gap-2">
        <legend>匹配与选择</legend>
        {options.data.scenes.length ? <label>匹配场景 <select value={scene} onChange={event => setScene(event.currentTarget.value)}>
          <option value="">全部冻结场景</option>
          {options.data.scenes.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></label> : null}
        <label className="flex items-center gap-2"><input type="checkbox" checked={showAll}
          onChange={event => setShowAll(event.currentTarget.checked)} />显示全部登记能力</label>
        {!visible.length ? <p>当前范围暂无匹配。可从全部登记能力中手动选用。</p> : null}
        <ul className="grid gap-2">{visible.map(item => {
          const change = update.isPending && update.variables?.slug === item.slug ? update.variables.change : undefined;
          return <li key={item.slug}>
            <label className="flex flex-wrap items-center gap-x-2">
              <input type="checkbox" checked={change?.kind === "choose" ? change.selected : item.chosen} disabled={update.isPending}
                onChange={event => update.mutate({ slug: item.slug, change: { kind: "choose", selected: event.currentTarget.checked } })} />
              <span>{isFavorite(item) ? "★ " : ""}{item.name}</span>
            </label>
            <small>{item.status === "wired" ? "工具已接通" : item.status === "removed" ? "已移除" : "手动调用"}{item.used ? " · 已有使用记录" : ""}
              {item.matched.length ? " · 命中 " + item.matched.join("、") : ""}</small>
          </li>;
        })}</ul>
      </fieldset> : null}
      {step.status !== "pending" && recordable.length ? <form aria-label="登记实际使用" onSubmit={record}>
        <label>实际使用的能力<select required name="capability" defaultValue="">
          <option value="" disabled>请选择</option>
          {recordable.map(item => <option key={item.slug} value={item.slug}>{isFavorite(item) ? "★ " : ""}{item.name}</option>)}
        </select></label>
        <label>采用说明或产物路径<textarea required name="evidence" rows={2} maxLength={2000} /></label>
        <button type="submit" className="app-button" disabled={update.isPending}>登记实际使用</button>
      </form> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {update.isError ? <p role="alert">{update.error.message}</p> : null}
    </> : null}
  </details>;
}
