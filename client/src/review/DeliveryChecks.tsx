import { useId } from "react";
import type { api, ApiResponse } from "../api";
import { mediaHref } from "./model";

type Batch = ApiResponse<typeof api, "listRuns">["runs"][number]["batches"][number];
const labels = { fail: "未通过", pending: "待验证", manual: "需审片判断", pass: "已验证" } as const;
const results = Object.keys(labels) as (keyof typeof labels)[];

export function DeliveryChecks({ batch, required = [], runStatus }: { batch: Batch; required?: string[]; runStatus: string }) {
  const panelId = useId();
  const checks = batch.checks ?? [];
  const pending = required.filter(label => !checks.some(check => check.check === label));
  const counts = { fail: 0, pending: pending.length, manual: 0, pass: 0 };
  for (const check of checks) counts[check.result]++;
  const technical = counts.fail ? "检查未通过" : !checks.length ? "尚未登记检查"
    : counts.pending || counts.manual ? "检查未齐或需人工判断" : "已登记检查通过";

  return <>
    <button type="button" className="review-check-trigger" popoverTarget={panelId}>
      <span className="review-check-trigger-label">本批次检查</span>
      <span className="review-check-counts">
        {results.map(result => counts[result] > 0 ? <span key={result} data-result={result}>{counts[result]} {labels[result]}</span> : null)}
      </span>
    </button>
    <section id={panelId} aria-labelledby={`${panelId}-title`} popover="auto" className="delivery-checks">
      <header>
        <h4 id={`${panelId}-title`}>本批次检查明细</h4>
        <button type="button" popoverTarget={panelId} popoverTargetAction="hide" aria-label="关闭本批次检查">关闭</button>
      </header>
      <dl className="mb-3 grid gap-1 text-sm">
        <div>执行单：{runStatus === "done" ? "已结单" : runStatus === "failed" ? "已失败" : "未结单"}</div>
        <div>批次检查：{technical}</div>
        <div>用户验收：{batch.reviewed_at ? "已确认" : "待确认"}</div>
      </dl>
      <ul role="list">
        {checks.map(check => {
          const link = check.evidence ? mediaHref(check.evidence, window.location.origin) : null;
          return <li key={check.check}>
            <div className="delivery-check-title">
              <strong>{check.check}</strong>
              <span data-result={check.result}>{labels[check.result]}</span>
            </div>
            <p>{check.note}</p>
            {link ? <a href={link} target="_blank" rel="noreferrer" aria-label={`查看${check.check}的依据`}>查看依据 ↗</a> : null}
          </li>;
        })}
        {pending.map(label => <li key={label} className="delivery-check-title"><strong>{label}</strong><span data-result="pending">{labels.pending}</span></li>)}
      </ul>
    </section>
  </>;
}
