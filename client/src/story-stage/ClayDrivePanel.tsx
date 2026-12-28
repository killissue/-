import { useState } from "react";
import type { StoryStage } from "../../../shared/story-stage";
import {
  cameraSummaryFromStage, downscalePng, localOnlyAssets, matchConditioningMode,
  readVideoProvider, submitMediaJob, uploadConditioningFrames, writeClayPacket,
} from "./clay-drive";
import "./clay-drive.css";

type Capture = (pass: "clay" | "beauty") => Promise<string | null>;

export function ClayDrivePanel({
  projectId, revision, dirty, stage, time, capture,
}: {
  projectId: number;
  revision: number;
  dirty: boolean;
  stage: StoryStage;
  time: number;
  capture: Capture;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [thumb, setThumb] = useState<string | null>(null);
  const [modeLabel, setModeLabel] = useState("");
  const [providerId, setProviderId] = useState("external-video");
  const [configured, setConfigured] = useState(false);
  const [stripPrivate, setStripPrivate] = useState(false);
  const [unlockOutbound, setUnlockOutbound] = useState(false);
  const [cacheHit, setCacheHit] = useState(false);
  const [jobNote, setJobNote] = useState("");
  const privateAssets = localOnlyAssets(stage);
  const containsLocalOnly = privateAssets.length > 0 && !stripPrivate;
  const start = Math.max(0, Number(time.toFixed(2)));
  const end = Math.min(stage.duration, Number((start + Math.min(4, Math.max(1, stage.duration - start))).toFixed(2)));
  const shotId = `shot-${start.toFixed(2)}-${end.toFixed(2)}`;

  async function prepare(strip = stripPrivate) {
    setBusy(true); setError(""); setCacheHit(false); setJobNote("");
    try {
      const png = await capture("clay");
      if (!png) throw new Error("还不能捕捉白模画面，请先打开镜头预览并等待模型加载。");
      const scaled = await downscalePng(png);
      setThumb(scaled);
      const provider = await readVideoProvider();
      setConfigured(provider.configured);
      setProviderId(provider.provider.id);
      const draft = {
        schema_version: "conditioning-packet@1" as const,
        source: { kind: "story_stage" as const, stage_revision: revision, shot_id: shotId, start_sec: start, end_sec: end, contains_local_only: privateAssets.length > 0 && !strip },
        pass: "clay" as const,
        assets: {},
        camera_summary: cameraSummaryFromStage(stage),
        packet_sha256: "0".repeat(64),
      };
      setModeLabel(matchConditioningMode(provider.provider, draft).label);
      setOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function send(forceReroll = false) {
    if (containsLocalOnly && !unlockOutbound) {
      setError("当前画面含本机限定模型。请改用纯白模几何体，或明确解锁外传。");
      return;
    }
    setBusy(true); setError("");
    try {
      const startPng = thumb ?? await capture("clay");
      if (!startPng) throw new Error("无法捕捉起始白模帧");
      const endPng = await capture("clay") ?? startPng;
      const uploaded = await uploadConditioningFrames(projectId, [
        { name: "start.png", data_url: await downscalePng(startPng) },
        { name: "end.png", data_url: await downscalePng(endPng) },
      ]);
      const written = await writeClayPacket({
        project_id: projectId,
        stage_revision: revision,
        start_sec: start,
        end_sec: Math.max(end, start + 0.1),
        contains_local_only: containsLocalOnly,
        shot_id: shotId,
        start_frame: uploaded[0],
        end_frame: uploaded[1],
        camera_summary: cameraSummaryFromStage(stage),
      });
      const provider = await readVideoProvider();
      setModeLabel(matchConditioningMode(provider.provider, written.packet).label);
      const job = await submitMediaJob({
        project_id: projectId,
        allow_local_only_upload: unlockOutbound || !containsLocalOnly,
        force_reroll: forceReroll,
        ...(forceReroll ? { seed: Date.now() % 1_000_000 } : {}),
      });
      setCacheHit(job.cache_hit);
      setJobNote(job.cache_hit ? "该白模与参数已有成片，已免重复扣费" : "已提交外部视频生成");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="clay-drive">
      <button type="button" className="app-button story-primary" disabled={dirty || !revision || busy} onClick={() => void prepare()}>
        用白模驱动视频模型
      </button>
      {dirty ? <p className="story-hint">先保存场景，再导出白模条件。</p> : null}
      {open ? (
        <section className="clay-drive-card" aria-label="白模驱动确认">
          <h3>发送前确认</h3>
          {thumb ? <img src={thumb} alt="白模缩略预览" className="clay-drive-thumb" /> : null}
          <p>匹配条件：{modeLabel || "正在匹配…"}</p>
          <p>目标模型：{providerId}{configured ? " · 已配置" : " · 未配置"}</p>
          <p>镜头 {shotId} · {start.toFixed(2)}s – {end.toFixed(2)}s</p>
          {privateAssets.length ? (
            <div className="clay-drive-private" role="status">
              <strong>检测到本机限定素材</strong>
              <ul>{privateAssets.map(asset => <li key={asset.id}>{asset.name} · {asset.resource_id}</li>)}</ul>
              <div className="clay-drive-choices">
                <button type="button" className="app-button" onClick={() => { setStripPrivate(true); setUnlockOutbound(false); void prepare(true); }}>
                  改用纯白模几何体（剥离私有贴图）继续
                </button>
                <button type="button" className="app-button" aria-pressed={unlockOutbound} onClick={() => { setUnlockOutbound(true); setStripPrivate(false); }}>
                  明确解锁外传
                </button>
              </div>
            </div>
          ) : null}
          <div className="clay-drive-choices">
            <button type="button" className="app-button is-primary" disabled={busy || (containsLocalOnly && !unlockOutbound)} onClick={() => void send(false)}>
              确认发送
            </button>
            {cacheHit ? <button type="button" className="app-button" disabled={busy} onClick={() => void send(true)}>换种子重抽</button> : null}
          </div>
          {cacheHit ? <p role="status">该白模与参数已有成片，已免重复扣费</p> : null}
          {jobNote && !cacheHit ? <p role="status">{jobNote}</p> : null}
        </section>
      ) : null}
      {error ? <p role="alert" className="story-error">{error}</p> : null}
    </div>
  );
}
