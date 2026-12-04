import { api } from "../../api";
import { GhostButton, type Guide, Select, TextInput } from "../../app/shared";
import { FavoriteButton, useLibraryFavorites } from "../../library-favorites";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type MouseEventHandler } from "react";
import { guideScope } from "../../../../shared/guide-scope";
import type { useSceneGuideDrop } from "./useSceneGuideDrop";
import { GuideIndexCards } from "./GuideIndexCards";

export const useGuideIndex = () => useQuery({
  queryKey: ["guides"],
  queryFn: () => api.listGuides({ query: "" }),
});

export function matchesGuide(guide: Guide, query: string) {
  return [guide.id, guide.category, guide.title, guide.summary].join(" ").toLowerCase().includes(query);
}

type GuideStats = ReturnType<typeof useLibraryFavorites>;

export function GuideFavorite({ guide, stats }: { guide: Pick<Guide, "id" | "title">; stats: GuideStats }) {
  return <FavoriteButton item={{ kind: "guide", id: guide.id }} title={guide.title}
    active={stats.guides[guide.id]?.favorite === true} disabled={!stats.isSuccess} />;
}

export function GuideRemoveButton({ label, disabled, onClick }: {
  label: string;
  disabled?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  return <button type="button" className="scene-guide-remove" aria-label={label} title={label} disabled={disabled} onClick={onClick}>
    <span aria-hidden="true">×</span>
  </button>;
}

const pageSize = 6;

type DirectoryMount = {
  drop: ReturnType<typeof useSceneGuideDrop>;
  hasScenes: boolean;
  busy: boolean;
  message: string;
  error?: string;
  unavailable?: string;
};

function GuideDirectoryResults({ mount }: { mount?: DirectoryMount }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const list = useGuideIndex();
  const favorites = useLibraryFavorites();
  const keyword = query.trim().toLowerCase();
  const matches = (list.data?.guides ?? []).filter(guide => guideScope(guide.id) === "project" && matchesGuide(guide, keyword));

  return <search className="mt-2" aria-label="场景参考指南目录">
    <TextInput aria-label="搜索场景参考指南" placeholder="查找构图、动作、镜头衔接…"
      value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />
    {mount?.hasScenes ? <p className="mt-1 scene-card-hint" role="status">{mount.drop.chosen
      ? `选择一张场景卡，挂载「${mount.drop.chosen.title}」。`
      : "拖动「挂载」到场景卡。也可以先点「挂载」，再点场景卡。"}</p>
      : <p className="mt-1 text-sm">{mount?.unavailable ?? (mount ? "先创建并保存一个场景，即可在这里挂载指南。" : "请选择项目，或先创建项目和场景，再挂载指南。")}</p>}
    {mount?.message && <p role="status">{mount.message}</p>}
    {mount?.error && <p role="alert">{mount.error}</p>}
    {list.isError ? <p role="alert">指南目录读取失败。 <GhostButton onClick={() => void list.refetch()}>重试</GhostButton></p>
      : list.isPending ? <p role="status">正在读取指南…</p>
      : <p className="mt-2 text-xs" role="status" style={{ color: "var(--dim)" }}>
        {matches.length ? `显示 ${Math.min(limit, matches.length)} / ${matches.length} 条创作指南` : "没有符合关键词的指南。"}
      </p>}
    {matches.length > 0 && <GuideIndexCards guides={matches.slice(0, limit)} label="指南目录" actions={guide => <>
      <GuideFavorite guide={guide} stats={favorites} />
      {mount?.hasScenes && <button type="button" className="scene-guide-handle app-button"
          aria-label={`挂载指南 ${guide.title}`} title="拖到场景卡挂载" disabled={mount.busy} {...mount.drop.handle(guide)}>
          <span className="scene-transition-grip" aria-hidden="true" />挂载
        </button>}
    </>} />}
    {matches.length > limit && <GhostButton onClick={() => setLimit(limit + pageSize)}>显示更多指南</GhostButton>}
  </search>;
}

export function SceneGuideDirectory({ mount }: { mount?: DirectoryMount }) {
  const [open, setOpen] = useState(() => window.location.hash === "#plan-guides");
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    let frame = 0;
    function reveal() {
      if (window.location.hash !== "#plan-guides") return;
      setOpen(true);
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        summary.current?.scrollIntoView({ block: "start" });
        summary.current?.focus({ preventScroll: true });
      });
    }
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => { window.removeEventListener("hashchange", reveal); cancelAnimationFrame(frame); };
  }, []);

  return <details id="plan-guides" className="plan-compact-panel"
    open={open} onToggle={event => {
      if (event.target !== event.currentTarget) return;
      setOpen(event.currentTarget.open);
      if (!event.currentTarget.open) mount?.drop.cancel();
    }}>
    <summary ref={summary}>场景参考指南 <small>查阅与挂载</small></summary>
    {open && <GuideDirectoryResults mount={mount} />}
  </details>;
}

export function GuideAttach({ guideIds, onChange, sceneText }: {
  guideIds: string[];
  onChange: (ids: string[]) => void;
  sceneText: string;
}) {
  const list = useGuideIndex();
  const all = list.data?.guides ?? [];
  const byId = new Map(all.map(g => [g.id, g]));
  const favorites = useLibraryFavorites();
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [recText, setRecText] = useState<string>();
  const [scope, setScope] = useState<"project" | "web">("project");
  const rec = useQuery({
    queryKey: ["guide-recommendations", scope, recText, guideIds],
    queryFn: () => api.recommendGuides({ text: recText ?? "", exclude_ids: guideIds, scope }),
    enabled: recText !== undefined,
  });
  const recs = rec.data?.recommendations ?? [];
  const attach = (id: string) => {
    if (!guideIds.includes(id)) onChange([...guideIds, id]);
  };

  const keyword = query.trim().toLowerCase();
  const results = all.filter(guide => !guideIds.includes(guide.id) && guideScope(guide.id) === scope &&
    (keyword ? matchesGuide(guide, keyword) : scope === "project" || favorites.guides[guide.id]?.favorite));
  function addActions(guide: Pick<Guide, "id" | "title">) {
    return <><GuideFavorite guide={guide} stats={favorites} />
      <GhostButton ariaLabel={`挂载指南 ${guide.title}`} onClick={() => attach(guide.id)}>挂载</GhostButton>
    </>;
  }

  return <div className="mt-4">
    <p className="text-sm font-semibold">场景参考指南</p>
    <GuideIndexCards guides={guideIds.map(id => byId.get(id) ?? { id, title: id })}
      label="已挂载指南" actions={guide => <GuideRemoveButton label={`移除指南 ${guide.title}`}
        onClick={() => onChange(guideIds.filter(id => id !== guide.id))} />} />
    <details className="mt-1 text-sm">
      <summary className="cursor-pointer py-1 font-medium">添加指南</summary>
      <p className="my-1 text-xs" style={{ color: "var(--dim)" }}>保存场景后，挂载的指南会随场景进入制作任务。</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2"><span className="shrink-0">查找范围</span>
          <Select aria-label="指南推荐范围" value={scope} onChange={event => {
            setScope(event.target.value === "web" ? "web" : "project");
            setLimit(pageSize);
            setRecText(undefined);
          }}>
            <option value="project">创作参考</option>
            <option value="web">网页实现</option>
          </Select>
        </label>
        <GhostButton onClick={() => {
          if (recText !== sceneText) setRecText(sceneText);
          else void rec.refetch();
        }}>{rec.isFetching ? "匹配中…" : "按场景关键词查找"}</GhostButton>
      </div>
      {rec.isError && <p role="alert">按场景关键词查找失败。{rec.error.message}</p>}
      {rec.isSuccess && !recs.length && <p className="mt-1" role="status">
        没有匹配的{scope === "web" ? "网页实现指南" : "创作参考"}。
      </p>}
      {recs.length > 0 && <GuideIndexCards label="按场景关键词查找的指南" guides={recs} actions={addActions}
        annotate={guide => recs.find(item => item.id === guide.id)?.matched.join("、")} />}
      <search className="mt-2" aria-label="场景指南搜索">
        <TextInput aria-label="搜索要添加到场景的指南"
          placeholder={scope === "project" ? "查找构图、动作、镜头衔接…" : "按标题、分类或关键词搜索"}
          value={query} onChange={event => { setQuery(event.target.value); setLimit(pageSize); }} />
        {list.isError && <p role="alert">指南目录读取失败。 <GhostButton onClick={() => void list.refetch()}>重试</GhostButton></p>}
        {list.isPending && <p role="status">正在读取指南…</p>}
        {list.isSuccess && (results.length ? <>
          <p className="mt-2 text-xs" style={{ color: "var(--dim)" }}>
            {keyword ? "搜索结果" : scope === "project" ? "创作指南" : "已收藏指南"} · {results.length}
          </p>
          <GuideIndexCards label="搜索或收藏的指南" guides={results.slice(0, limit)} actions={addActions} />
          {results.length > limit && <GhostButton onClick={() => setLimit(limit + pageSize)}>显示更多指南</GhostButton>}
        </> : keyword ? <p className="mt-1 text-sm" role="status">没有未挂载的匹配指南。</p> : null)}
      </search>
    </details>
  </div>;
}
