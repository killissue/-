import { matchesBatchCloseout, isLateReview } from "../../../shared/run-closeout";
import { useId } from "react";
import { compareBeat, type BeatRow } from "../../../shared/review-beats";
import type { api, ApiResponse } from "../api";
import { mediaHref, timecode } from "./model";

type Batch = ApiResponse<typeof api, "listRuns">["runs"][number]["batches"][number];
const labels = { fail: "未通过", pending: "待验证", manual: "需审片判断", pass: "已验证" } as const;
const results = Object.keys(labels) as (keyof typeof labels)[];

export function DeliveryChecks({ batch, finalOutputs, finishedAt, required = [], runStatus, beatRows = [], beatFps = 30, canLocateBeat, onBeat }: {
  finalOutputs?: readonly {ref: string}[]; finishedAt?: string | null;
  batch: Batch; required?: string[]; runStatus: string; beatRows?: BeatRow[]; beatFps?: number;
  canLocateBeat?: (first: number, last: number) => boolean;
  onBeat?: (first: number, last?: number, mode?: "picture" | "audio") => void;
}) {
  const panelId = useId();
  const mismatch = runStatus === "done" && finalOutputs && !matchesBatchCloseout(batch, finalOutputs);
  const checks = (batch.checks ?? []).map(check =>
    required.includes(check.check) && check.result==="pass" && !check.evidence?.trim()
      ? {...check,result:"pending" as const,note:"尚缺必验依据。"+check.note}
      : check);
  const pending = required.filter(label => !checks.some(check => check.check === label));
  const counts = { fail: 0, pending: pending.length, manual: 0, pass: 0 };
  for (const check of checks) counts[check.result]++;
  const technical = counts.fail ? "检查未通过" : !checks.length ? "尚未登记检查"
    : counts.pending || counts.manual ? "检查未齐或需人工判断" : "已登记检查通过";

  return <>
    <button type="button" className="review-check-trigger" popoverTarget={panelId}>
      <span className="review-check-trigger-label">本批次检查</span>
      <span className="review-check-counts">
        {beatRows.length ? <span data-result="manual">{beatRows.length} 声画复查</span> : null}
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
        <div>用户验收：{mismatch ? "结单产物不符，请复核原批次" : isLateReview(finishedAt, batch.reviewed_at) ? "已确认（结单后补验）" : batch.reviewed_at ? "已确认" : "待确认"}</div>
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
      {beatRows.length ? <>
        <h5 className="delivery-beat-heading">关键声画节拍</h5>
        <ul role="list">
          {beatRows.map(({beat, current}) => {
            const measured = compareBeat(beat);
            const frames = Math.abs(measured.offset);
            const offset = !frames ? "声画相差 0 帧" : `画面比旁白${measured.offset > 0 ? "晚" : "早"} ${frames} 帧（${Number((frames / beatFps).toFixed(2))} 秒）`;
            const first = Math.min(beat.voice_frame, beat.picture_frame);
            const last = Math.max(beat.voice_frame, beat.picture_frame);
            return <li key={JSON.stringify([beat.scene_id, beat.key])}>
              <div className="delivery-check-title">
                <strong>{beat.words} → {beat.picture}</strong>
                <span data-result={current ? measured.within ? "pass" : "fail" : "manual"}>
                  {!current ? "待复查" : measured.within ? "时点符合" : "时点超差"}
                </span>
              </div>
              <p>{beat.criterion}</p>
              {current ? <>
                <p>{offset}；期望偏移 {beat.expected_offset_frames} ± {beat.tolerance_frames} 帧。是否看懂仍需看片。</p>
                {canLocateBeat?.(first, last) && onBeat ? <div className="delivery-beat-actions">
                  <button type="button" popoverTarget={panelId} popoverTargetAction="hide" onClick={() => onBeat(beat.voice_frame, undefined, "audio")}>
                    旁白 {timecode(beat.voice_frame, beatFps)}</button>
                  <button type="button" popoverTarget={panelId} popoverTargetAction="hide" onClick={() => onBeat(beat.picture_frame)}>
                    画面 {timecode(beat.picture_frame, beatFps)}</button>
                  <button type="button" popoverTarget={panelId} popoverTargetAction="hide" onClick={() => onBeat(first, last)}>播放这一段</button>
                </div> : null}
              </> : <p>当前片未登记新版取样，不沿用旧版时间或结论。</p>}
            </li>;
          })}
        </ul>
      </> : null}
    </section>
  </>;
}
