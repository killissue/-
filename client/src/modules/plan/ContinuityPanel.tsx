// 规划阶段的连贯与节奏检查：交接处衔接、时长差、静止段落。只提示，不阻止生成任务包。
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { Badge } from "../../app/shared";

export function ContinuityPanel({ projectId }: { projectId: number }) {
  const query = useQuery({ queryKey: ["continuity", projectId], queryFn: () => api.checkProjectContinuity({ project_id: projectId }) });
  if (!query.data || query.data.verdict === "empty") return null;
  const data = query.data;
  return (
    <details className="mb-5 rounded-md border p-3" style={{ borderColor: "var(--border)" }} open={data.verdict === "warn" || undefined}>
      <summary className="cursor-pointer text-sm">
        连贯与节奏 <Badge tone={data.verdict === "pass" ? "ok" : "accent"}>{data.verdict === "pass" ? "通过" : `${data.issues.length + data.tells.length} 条提示`}</Badge>
        <span className="ml-2 text-xs" style={{ color: "var(--dim)" }}>
          衔接 {data.carry_rate === null ? "—" : `${Math.round(data.carry_rate * 100)}%`} · 时长差 {data.cadence.ratio === null ? "—" : `${data.cadence.ratio} 倍`} · 静止 {data.rests.scenes.length} 场
        </span>
      </summary>
      {data.issues.length ? <ul className="mt-2 text-xs">{data.issues.map(issue => <li key={issue}>· {issue}</li>)}</ul> : null}
      {data.tells.length ? <div className="mt-2 text-xs">
        <p className="font-bold">AI 痕迹（有理由可以保留，但要在执行单里写明）</p>
        <ul>{data.tells.map(tell => <li key={tell.unit_id}>· {tell.title}：{tell.evidence}{tell.scenes.length ? `（${tell.scenes.join("、")}）` : ""}</li>)}</ul>
      </div> : null}
      {data.boundaries.length ? <ul className="mt-2 text-xs" style={{ color: "var(--dim)" }}>
        {data.boundaries.map(item => <li key={item.from + item.to}>
          {item.from} → {item.to}：{item.carried ? [item.out && `留下「${item.out}」`, item.in && `长出「${item.in}」`].filter(Boolean).join("，") : "没有衔接"}
        </li>)}
      </ul> : null}
    </details>
  );
}
