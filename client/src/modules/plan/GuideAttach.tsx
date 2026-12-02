// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../../api";
import { Badge, GhostButton, type Guide, type GuideRec, Select, TextInput } from "../../app/shared";
import { FavoriteButton, useLibraryFavorites } from "../../library-favorites";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";

export const useGuideIndex = () => useQuery({
  queryKey: ["guides"],
  queryFn: () => api.listGuides({ query: "" }),
});

export function matchesGuide(guide: Guide, query: string) {
  return [guide.id, guide.category, guide.title, guide.summary].join(" ").toLowerCase().includes(query);
}

export function GuideFavorite({ guide, stats }: { guide: Pick<Guide, "id" | "title">; stats: ReturnType<typeof useLibraryFavorites> }) {
  return <FavoriteButton item={{ kind: "guide", id: guide.id }} title={guide.title}
    active={stats.guides[guide.id]?.favorite === true} disabled={!stats.isSuccess} />;
}

function GuideDirectoryResults() {
  const [query, setQuery] = useState("");
  const list = useGuideIndex();
  const favorites = useLibraryFavorites();
  const keyword = query.trim().toLowerCase();
  const matches = (list.data?.guides ?? []).filter(guide => matchesGuide(guide, keyword));

  return <search className="mt-3" aria-label="场景参考指南目录">
    <TextInput aria-label="搜索场景参考指南" placeholder="按指南标题、分类或关键词搜索"
      value={query} onChange={event => setQuery(event.target.value)} />
    {list.isError ? <p role="alert">指南目录读取失败。 <GhostButton onClick={() => void list.refetch()}>重试</GhostButton></p>
      : list.isPending ? <p role="status">正在读取指南…</p>
      : <p className="mt-2 text-sm" role="status">{matches.length ? `共 ${matches.length} 条指南${matches.length > 12 ? "，显示前 12 条" : ""}。` : "没有符合关键词的指南。"}</p>}
    {matches.length ? <ul className="mt-2 max-h-72 space-y-2 overflow-auto">
      {matches.slice(0, 12).map(guide => <li key={guide.id} className="text-sm">
        <a className="font-semibold underline" href={`/guides/${guide.id.split("/").map(encodeURIComponent).join("/")}.md`}
          target="_blank" rel="noreferrer">{guide.title}</a> <Badge>{guide.category}</Badge> <GuideFavorite guide={guide} stats={favorites} />
        <p style={{ color: "var(--dim)" }}>{guide.summary}</p>
      </li>)}
    </ul> : null}
  </search>;
}

export function SceneGuideDirectory() {
  const fromShortcut = window.location.hash === "#plan-guides";
  const [open, setOpen] = useState(fromShortcut);
  const summary = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!fromShortcut) return;
    const frame = requestAnimationFrame(() => {
      summary.current?.scrollIntoView({ block: "start" });
      summary.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [fromShortcut]);

  return <details id="plan-guides" className="mb-5 rounded-lg border p-4"
    style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary ref={summary} className="cursor-pointer text-sm font-semibold">场景参考指南</summary>
    {open ? <GuideDirectoryResults /> : null}
  </details>;
}

// 参考资料挂载区（场景表单内）：项目可引用指南和人物规范。
// 搜索点选挂载 / 可移除；「按本场景推荐」是关键词重叠匹配，界面如实标注口径
export function GuideAttach({
  guideIds,
  onChange,
  sceneText,
}: {
  guideIds: string[];
  onChange: (ids: string[]) => void;
  sceneText: string;
}) {
  const list = useGuideIndex();
  const all: Guide[] = list.data?.guides ?? [];
  const total = list.data?.total ?? 0;
  const byId = new Map(all.map((g) => [g.id, g]));
  const [query, setQuery] = useState("");
  const [recText, setRecText] = useState<string>();
  const [scope, setScope] = useState<"project" | "web">("project");
  const favorites = useLibraryFavorites();
  const rec = useQuery({
    queryKey: ["guide-recommendations", scope, recText, guideIds],
    queryFn: () => api.recommendGuides({ text: recText ?? "", exclude_ids: guideIds, scope }),
    enabled: recText !== undefined,
  });
  const recs: GuideRec[] = rec.data?.recommendations ?? [];
  const recMsg = rec.isError ? `推荐失败：${rec.error.message}` : rec.isSuccess && !recs.length
    ? `没有匹配的${scope === "web" ? "网页实现指南" : "项目参考"}。可到上方搜索全部指南。` : "";

  const attach = (id: string) => {
    if (!guideIds.includes(id)) onChange([...guideIds, id]);
  };
  const detach = (id: string) => onChange(guideIds.filter((g) => g !== id));

  const q = query.trim().toLowerCase();
  const results = all.filter(g => !guideIds.includes(g.id) &&
    (q ? matchesGuide(g, q) : favorites.guides[g.id]?.favorite)).slice(0, 12);

  const guideRow = (g: Guide, extra?: ReactNode) => (
    <div
      key={g.id}
      className="flex w-full flex-wrap items-center gap-2 px-3 py-2"
      style={{ borderBottom: "1px solid var(--border)" }}
    >
      <span className="font-medium">{g.title}</span>
      <Badge>{g.category}</Badge>
      <span
        className="font-mono2 min-w-0 flex-1 truncate text-xs"
        style={{ color: "var(--dim)" }}
        title={g.summary}
      >
        guides/{g.id}.md
      </span>
      <GuideFavorite guide={g} stats={favorites} />
      {extra}
    </div>
  );

  return (
    <div className="mt-5">
      <p className="text-sm font-semibold">
        场景参考指南
        <span
          className="ml-2 text-xs font-normal"
          style={{ color: "var(--dim)" }}
        >
          可挂载的参考指南{total ? `（共 ${total} 条）` : ""}。挂载后随本场进入任务包。
        </span>
      </p>

      {guideIds.length > 0 ? (
        <ul className="mt-2 space-y-1.5">
          {guideIds.map((id) => {
            const g = byId.get(id);
            return (
              <li key={id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{g?.title ?? id}</span>
                {g ? <Badge>{g.category}</Badge> : null}
                <span
                  className="font-mono2 text-xs"
                  style={{ color: "var(--dim)" }}
                >
                  guides/{id}.md
                </span>
                <GhostButton
                  ariaLabel={`移除指南 ${g?.title ?? id}`}
                  onClick={() => detach(id)}
                >
                  移除
                </GhostButton>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          尚未挂载参考指南 — 搜索添加，或按本场景文本自动推荐。
        </p>
      )}

      <div className="mt-3">
        <TextInput
          aria-label="搜索要添加到场景的指南"
          placeholder="按标题 / 摘要 / 分类 / id 搜索，如 animation、scroll、css"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {q || results.length ? (
          <div
            className="mt-1 max-h-64 overflow-auto rounded-md border"
            style={{ borderColor: "var(--border)" }}
          >
            {results.map((g) =>
              guideRow(
                g,
                <GhostButton
                  ariaLabel={`挂载指南 ${g.title}`}
                  onClick={() => attach(g.id)}
                >
                  挂载
                </GhostButton>,
              ),
            )}
            {!list.isPending && results.length === 0 ? (
              <p
                className="px-3 py-3 text-sm"
                style={{ color: "var(--dim)" }}
              >
                没有未挂载的匹配指南，换个关键词试试。
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Select aria-label="指南推荐范围" value={scope} onChange={event => { setScope(event.target.value === "web" ? "web" : "project"); setRecText(undefined); }}>
          <option value="project">项目参考</option>
          <option value="web">网页实现</option>
        </Select>
        <GhostButton
          ariaLabel="按本场景推荐指南"
          onClick={() => {
            if (recText !== sceneText) setRecText(sceneText);
            else void rec.refetch();
          }}
        >
          {rec.isFetching ? "匹配中…" : "按本场景推荐"}
        </GhostButton>
        <span className="text-xs" style={{ color: "var(--dim)" }}>
          先按用途和关键词筛选，再按收藏、使用次数、匹配分排序，最多 8 篇。手动搜索仍查全部指南。
        </span>
      </div>
      {recMsg ? (
        <p className="mt-2 text-sm" style={{ color: "var(--dim)" }}>
          {recMsg}
        </p>
      ) : null}
      {recs.length > 0 ? (
        <div
          className="mt-2 max-h-72 overflow-auto rounded-md border"
          style={{ borderColor: "var(--border)" }}
        >
          {recs.map((g) =>
            guideRow(
              g,
              <>
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  命中：{g.matched.join("、") || "—"}
                </span>
                <GhostButton
                  ariaLabel={`挂载推荐指南 ${g.title}`}
                  onClick={() => attach(g.id)}
                >
                  挂载
                </GhostButton>
              </>,
            ),
          )}
        </div>
      ) : null}
    </div>
  );
}
