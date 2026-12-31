import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { usePreferenceMutation } from "./preferences";
import { mediaHref } from "./review/model";
import "./lci.css";

const taskLabel: Record<string, string> = { "motion-composition": "动效合成", "3d-render": "三维渲染", "3d-preview": "三维预览" };
const reasonLabel = { small_sample: "样本少，继续观察", inspect_failures: "检查失败链路", observed: "可以查阅观测样本" };
const timingLabel: Record<string, string> = { adapter: "适配器", engine: "引擎", stage: "制作步骤" };
const percent = (rate: number | null) => rate === null ? "暂无数据" : `${Math.round(rate * 100)}%`;
const seconds = (ms: number | null) => ms === null ? "暂无实测" : `${(ms / 1000).toFixed(2)} 秒`;

export function LciDiagnostics() {
  const tableId = useId();
  const [task, setTask] = useState("");
  const [runId, setRunId] = useState<number>();
  const [enabled, setEnabled] = useState<boolean>();
  const report = useQuery({ queryKey: ["lci", task], queryFn: () => api.getLciDiagnostics(task ? { task_type: task } : {}) });
  const trace = useQuery({ queryKey: ["lci-trace", runId], queryFn: () => api.getLciDiagnostics({ run_id: runId }), enabled: runId !== undefined });
  const toggle = usePreferenceMutation();
  const data = report.data;
  if (!data) return report.isError ? <p role="alert">贡献诊断暂不可用。
    <button type="button" className="app-button" onClick={() => void report.refetch()}>重试</button>
    {task && <button type="button" className="app-button" onClick={() => setTask("")}>全部任务</button>}
  </p> : <p role="status">正在读取本机诊断…</p>;
  return <section className="lci" aria-label="贡献诊断">
    <div className="lci-controls">
      <label>任务类别 <select value={task} onChange={event => { setTask(event.target.value); setRunId(undefined); }}>
        <option value="">全部</option>
        {data.task_types.map(type => <option key={type} value={type}>{taskLabel[type] ?? type}</option>)}
      </select></label>
      <label><input type="checkbox" checked={enabled ?? data.enabled} disabled={toggle.isPending} onChange={event => {
        const value = event.target.checked;
        toggle.mutate({ lci_capture: value }, { onSuccess: () => setEnabled(value) });
      }} /> 采集工具事件</label>
      <button type="button" className="app-button" disabled={report.isFetching || trace.isFetching || toggle.isPending} onClick={() => { setEnabled(undefined); void report.refetch(); if (runId) void trace.refetch(); }}>{report.isFetching || trace.isFetching ? "刷新中…" : "刷新"}</button>
    </div>
    {report.isError && <p role="alert">刷新失败，仍显示上次结果。</p>}
    {toggle.isError ? <p role="alert">{String(toggle.error)}</p> : null}
    {data.truncated ? <p role="status">汇总显示最近 5000 条事件。可按执行单核对完整证据。</p> : null}
    {data.rows.length > 0 && <div className="lci-table" role="region" aria-labelledby={tableId} tabIndex={0}>
      <table>
        <caption id={tableId}>工具表现与可观测贡献</caption>
        <thead><tr><th scope="col">工具 / 环境</th><th scope="col">成功与样本</th><th scope="col">耗时</th><th scope="col">产物贡献</th><th scope="col">诊断依据</th></tr></thead>
        <tbody>{data.rows.map(row => <tr key={JSON.stringify([row.tool, row.version, row.task_type, row.environment, row.timing, row.source])}>
          <th scope="row">{row.tool} {row.version ?? ""}<small>{taskLabel[row.task_type] ?? row.task_type} · {row.environment}</small><small>{row.source === "live" ? "实时采集" : "已有证据"}</small></th>
          <td>{row.successful} / {row.completed} 完成成功<small>观测 {percent(row.observed_rate)} · 平滑 {percent(row.smoothed_rate)}</small>{row.seen > row.completed ? <small>未记录结束 {row.seen - row.completed}</small> : null}</td>
          <td>{seconds(row.mean_ms)}<small>{timingLabel[row.timing] ?? row.timing} · {row.measured_durations} 个成功样本</small>
            <small>平滑耗时 {seconds(row.ewma_ms)}</small><small>Token {row.token_samples ? `${row.input_tokens} 入 / ${row.output_tokens} 出（${row.token_samples} 样本）` : "暂无计量"}</small></td>
          <td>生成 {row.produced} · 下游使用 {row.consumed}<small>交付 {row.delivered} · 验收采用 {row.accepted}</small></td>
          <td>{reasonLabel[row.reason]}<div className="lci-evidence-buttons">{row.evidence_runs.map(id => <button key={id} type="button" className="app-button" aria-pressed={runId === id} onClick={() => setRunId(id)}>证据 #{id}</button>)}</div></td>
        </tr>)}</tbody>
      </table>
    </div>}
    <details open={data.pairs.length > 0}>
      <summary>工具协作</summary>
      {data.pairs.length ? <ul>{data.pairs.map(pair => <li key={JSON.stringify([pair.from, pair.to, pair.task_type, pair.environment])}>
        <strong>{pair.from} → {pair.to}</strong> · {taskLabel[pair.task_type] ?? pair.task_type} · {pair.links} 条产物使用关系
        <small>实测转换成本和质量收益暂无数据。</small>
      </li>)}</ul> : <p>暂无下游产物关系。</p>}
    </details>
    {runId ? <section className="lci-trace" aria-label={`执行单 ${runId} 的诊断证据`}>
      <div className="lci-controls"><h3>执行单 #{runId} 的证据</h3><a href={`/?module=runs&run=${runId}`} target="_blank" rel="noreferrer">打开原执行单 ↗</a><button type="button" className="app-button" onClick={() => setRunId(undefined)}>关闭证据</button></div>
      {trace.isError ? <p role="alert">{String(trace.error)}</p> : null}
      {trace.isPending ? <p role="status">正在读取执行证据…</p> : null}
      <ul>{trace.data?.artifacts.map(item => <li key={item.artifact_id}>
        <strong>{item.producer}</strong> · <a href={mediaHref(item.ref, window.location.origin) ?? undefined} target="_blank" rel="noreferrer">{item.ref.split("/").at(-1)} ↗</a>
        <small>{item.delivered ? "已交付" : "中间产物"}{item.consumed ? " · 已被下游使用" : ""}{item.accepted ? " · 已进入验收批次" : ""}</small>
        {item.parents.length ? <small>输入产物 {item.parents.join("、")}</small> : null}
      </li>)}</ul>
      <details><summary>结构化事件 · {trace.data?.events.length ?? 0} 条</summary><ul>{trace.data?.events.map(event => {
        const evidenceUrl = event.kind === "tool_finished" && event.evidence ? mediaHref(event.evidence, window.location.origin) : null;
        return <li key={`${event.attempt_id}:${event.kind}`}>
          <time dateTime={event.at}>{new Date(event.at).toLocaleString("zh-CN")}</time> · {event.kind === "tool_started" ? `${event.tool} 开始` : event.result === "success" ? "调用成功" : `调用失败 · ${event.error_code ?? "原因未记录"}`}
          {evidenceUrl ? <> · <a href={evidenceUrl} target="_blank" rel="noreferrer">执行报告 ↗</a></> : null}
        </li>;
      })}</ul></details>
    </section> : null}
  </section>;
}
