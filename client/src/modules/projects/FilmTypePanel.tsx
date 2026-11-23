// 项目类型与按类型推荐（借鉴 taste-skill：先判断是哪一类片子）。只是推荐，不限制使用其他单元。
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { Badge, Select, useInvalidate } from "../../app/shared";

const EFFECTS_LABEL: Record<string, string> = { restrained: "特效克制", moderate: "特效适中", rich: "特效可以放开" };

export function FilmTypePanel({ projectId, current }: { projectId: number; current: string }) {
  const invalidate = useInvalidate();
  const types = useQuery({ queryKey: ["film-types"], queryFn: () => api.listFilmTypes({}), staleTime: Infinity });
  const rec = useQuery({ queryKey: ["film-type-recommend", projectId, current], queryFn: () => api.recommendForProject({ project_id: projectId }) });
  const [msg, setMsg] = useState("");
  const save = useMutation({
    mutationFn: (filmType: string) => api.setProjectFilmType({ project_id: projectId, film_type: filmType as Parameters<typeof api.setProjectFilmType>[0]["film_type"] }),
    onSuccess: () => { setMsg(""); invalidate(); },
    onError: error => setMsg(`保存失败：${String(error)}`),
  });
  const data = rec.data;
  return (
    <div>
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>项目类型<span className="ml-2 text-xs">按类型推荐风格、判断标准和特效分寸，只是推荐</span></span>
      <Select aria-label="项目类型" value={current} disabled={save.isPending} onChange={event => save.mutate(event.target.value)}>
        <option value="">未选择</option>
        {(types.data?.types ?? []).map(type => <option key={type.id} value={type.id}>{type.label} · {type.description}</option>)}
      </Select>
      {msg ? <p role="alert" className="mt-1 text-xs">{msg}</p> : null}
      {data?.type ? <div className="mt-2 grid gap-1 text-xs">
        <p><Badge tone="accent">{EFFECTS_LABEL[data.type.effects] ?? data.type.effects}</Badge> <span style={{ color: "var(--dim)" }}>{data.duration.note}</span></p>
        {data.type.guidance.length ? <ul>{data.type.guidance.map(item => <li key={item}>· {item}</li>)}</ul> : null}
        {data.standards.length ? <p>优先核对的判断标准：{data.standards.map(item => item.name).join("、")}</p> : null}
        {data.styles.length ? <p>推荐的影片风格：{data.styles.map(item => `${item.name}（${item.system_id}${item.reason === "explicit" ? "，声明适合" : `，命中 ${item.matched_by.join("、")}`}）`).join("；")}</p>
          : <p style={{ color: "var(--dim)" }}>资料库里还没有标明适合这个类型的影片风格。</p>}
        {data.units.length ? <details>
          <summary className="cursor-pointer">相关的技能、模板和其他单元（{data.units.length}）</summary>
          <ul style={{ color: "var(--dim)" }}>{data.units.map(item => <li key={item.system_id + item.id}>{item.name}（{item.id}，{item.system_id}）· {item.reason === "explicit" ? "声明适合" : item.matched_by.join("、")}</li>)}</ul>
        </details> : null}
        {data.not_for.length ? <details>
          <summary className="cursor-pointer">不适合这个类型的单元（{data.not_for.length}）</summary>
          <ul style={{ color: "var(--dim)" }}>{data.not_for.map(item => <li key={item.system_id + item.id}>{item.name}（{item.id}）· {item.reason}</li>)}</ul>
        </details> : null}
      </div> : null}
    </div>
  );
}
