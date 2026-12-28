import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { guideScope } from "../../../../shared/guide-scope";
import { purposeFromTopics, ResourcePurpose } from "../../ResourcePurpose";
import { apiFetch } from "../../control-auth";

type GuideReference = { id: string; title: string };
type Example = { kind: "image"; src: string; label: string } | { kind: "text"; text: string };

function guideHref(id: string) {
  return `/guides/${id.split("/").map(encodeURIComponent).join("/")}.md`;
}

function guideExample(markdown: string, href: string): Example | null {
  // Only the guide's explicit example section is used for prose previews.
  const sourceImage = /!?\[([^\]\n]+)\]\(([^\s)]+\.(?:png|jpe?g|webp|avif|gif|svg))(?:\s+"[^"\n]*")?\)/gi;
  const documentUrl = window.location.origin + href;
  for (const [, label, target] of markdown.matchAll(sourceImage)) {
    if (!label || !target || !URL.canParse(target, documentUrl)) continue;
    const url = new URL(target, documentUrl);
    if (url.origin === window.location.origin && url.pathname.startsWith("/guides/")) {
      return { kind: "image", src: url.pathname, label };
    }
  }
  const section = markdown.split(/^##[ \t]+/m).find(part => /^示例[ \t]*\r?\n/u.test(part));
  const sample = section?.slice(section.indexOf("\n") + 1).trim();
  return sample ? { kind: "text", text: sample } : null;
}

function GuideIndexCard({ guide, group, actions, annotation }: {
  guide: GuideReference; group: string; actions?: ReactNode; annotation?: string;
}) {
  const card = useRef<HTMLLIElement>(null);
  const [seen, setSeen] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const href = guideHref(guide.id);
  const projectGuide = guideScope(guide.id) === "project";
  useEffect(() => {
    if (!projectGuide || seen || !card.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setSeen(true);
    });
    observer.observe(card.current);
    return () => observer.disconnect();
  }, [projectGuide, seen]);

  const preview = useQuery({
    queryKey: ["guide-example", guide.id],
    enabled: seen,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      const response = await apiFetch(href, { signal });
      if (!response.ok) throw new Error("示例读取失败");
      return guideExample(await response.text(), href);
    },
  });
  const example = preview.data;
  return <li ref={card} className="guide-index-card" data-guide-index={guide.id}>
    <details name={group} onToggle={event => {
      if (event.target === event.currentTarget && event.currentTarget.open) {
        card.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }}>
      <summary aria-label={guide.title} title={annotation} aria-description={annotation}>
        <span className="guide-index-title"><ResourcePurpose kind={purposeFromTopics(guide.title, [guide.id], "guide")} compact />{" "}
          <span className="guide-index-name">{guide.title}</span></span>
        <span className="guide-index-example">
          {example?.kind === "image" && !imageFailed ? <img src={example.src} alt={example.label} onError={() => setImageFailed(true)} />
            : example?.kind === "text" ? <span className="guide-index-prose">{example.text}</span>
            : <span className="guide-index-placeholder">{!projectGuide ? "网页实现参考 · 展开可查看原文" : preview.isError || imageFailed ? "示例读取失败"
              : preview.isPending ? "正在读取示例…" : "暂无示例"}</span>}
        </span>
      </summary>
      <a className="guide-index-source" href={href} target="_blank" rel="noreferrer">查看指南原文<span className="sr-only"> · {guide.title}</span></a>
    </details>
    {actions && <div className="guide-index-actions">{actions}</div>}
  </li>;
}

export function GuideIndexCards({ guides, label, actions, annotate }: {
  guides: GuideReference[];
  label?: string;
  actions?: (guide: GuideReference) => ReactNode;
  annotate?: (guide: GuideReference) => string | undefined;
}) {
  const group = useId();
  if (!guides.length) return <p className="scene-card-hint">暂无参考</p>;
  return <ul className="guide-index-list" aria-label={label}>
    {guides.map(guide => <GuideIndexCard key={guide.id} guide={guide} group={group}
      actions={actions?.(guide)} annotation={annotate?.(guide)} />)}
  </ul>;
}
