// 规划阶段的连贯与节奏检查：交接处衔接、时长差、静止段落。只提示，不阻止生成任务包。
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import { Badge } from "../../app/shared";

export function ContinuityPanel({ projectId, onScene }: { projectId: number; onScene:(slug:string)=>void }) {
  const query = useQuery({ queryKey: ["continuity", projectId], queryFn: () => api.checkProjectContinuity({ project_id: projectId }) });
  if (!query.data || query.data.verdict === "empty") return null;
  const data = query.data;
  const pairs=data.boundaries.map(pair=>{
    const prefix="「"+pair.from+"」→「"+pair.to+"」没有写衔接";
    return {...pair,issue:data.issues.find(issue=>issue.startsWith(prefix))};
  });
  const other=data.issues.filter(issue=>!pairs.some(pair=>pair.issue===issue));
  return (
    <details className="mb-5 rounded-md border p-3" style={{ borderColor: "var(--border)" }} open={data.verdict === "warn" || undefined}>
      <summary className="cursor-pointer text-sm">
        连贯与节奏 <Badge tone={data.verdict === "pass" ? "ok" : "accent"}>{data.verdict === "pass" ? "通过" : `${data.issues.length + data.tells.length} 条提示`}</Badge>
        <span className="ml-2 text-xs" style={{ color: "var(--dim)" }}>
          衔接 {data.carry_rate === null ? "—" : `${Math.round(data.carry_rate * 100)}%`} · 时长差 {data.cadence.ratio === null ? "—" : `${data.cadence.ratio} 倍`} · 静止 {data.rests.scenes.length} 场
        </span>
      </summary>
      {other.length ? <ul className="mt-2 text-sm">{other.map(issue => <li key={issue}>· {issue}</li>)}</ul> : null}
      {data.tells.length ? <div className="mt-2 text-xs">
        <p className="font-bold">值得对照的分镜（仅提示，按表达意图决定）</p>
        <ul>{data.tells.map(tell => <li key={tell.unit_id}>· {tell.title}：{tell.evidence}{tell.scenes.length ? `（${tell.scenes.join("、")}）` : ""}</li>)}</ul>
      </div> : null}
      <ul className="mt-2 text-sm">{pairs.map(pair=><li key={pair.from+"→"+pair.to}>
        <details>
          <summary className="cursor-pointer py-2">{pair.from} → {pair.to} · {pair.carried?"已有衔接":"未写衔接"}</summary>
          <p>{pair.issue?.split("：").slice(1).join("：") || [pair.out,pair.in].filter(Boolean).join(" → ")}</p>
          {[pair.from,pair.to].map(slug=><button key={slug} type="button" className="app-button" onClick={()=>onScene(slug)}>定位 {slug}</button>)}
        </details>
      </li>)}</ul>
    </details>
  );
}
