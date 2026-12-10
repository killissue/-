// Editorial preflight. Frame coordinates use the exported video clock, not nominal seconds.
const meaningful = new Set(["acting", "contact", "prop-state", "reveal"]);
const decorative = new Set(["camera", "caption", "decoration"]);
const id = v => typeof v === "string" && v.trim().length > 0;
const integer = Number.isSafeInteger;

export function auditPaperBeats(plan, evidence) {
  const issues = [];
  const put = (code, at) => issues.push({code, ...at});
  if (!plan || !integer(plan.fps) || plan.fps <= 0 || !integer(plan.frames) || plan.frames <= 0 ||
      typeof plan.maxGapSeconds !== "number" || !Number.isFinite(plan.maxGapSeconds) || plan.maxGapSeconds <= 0 ||
      !Array.isArray(plan.shots) || !plan.shots.length)
    return {status:"fail", issues:[{code:"invalid-plan"}], peakGapFrames:null, creativeReview:"pending"};
  const span = Math.floor(plan.fps * plan.maxGapSeconds);
  if (span < 1) return {status:"fail", issues:[{code:"invalid-gap-limit"}], peakGapFrames:null, creativeReview:"pending"};
  let expectedStart = 0, latest = 0, peakGapFrames = 0;
  const ids = new Set();
  const compareGap = next => {
    const gap = next - latest;
    peakGapFrames = Math.max(peakGapFrames, gap);
    if (gap > span) put("principal-picture-gap", {from:latest, to:next, frames:gap});
    latest = next;
  };
  const hasEvidence = evidence !== undefined;
  if (hasEvidence && (evidence?.fps !== plan.fps || evidence.frames !== plan.frames ||
      !/^[0-9a-f]{64}$/.test(evidence.videoSha256 ?? "") ||
      !evidence.events || typeof evidence.events !== "object" || Array.isArray(evidence.events)))
    put("invalid-video-evidence", {});
  for (const shot of plan.shots) {
    if (!shot || !id(shot.name) || !id(shot.intent) || shot.start !== expectedStart ||
        !integer(shot.end) || shot.end <= shot.start || shot.end > plan.frames ||
        !Array.isArray(shot.events)) {
      put("invalid-shot", {shot:shot?.name, expectedStart});
      continue;
    }
    expectedStart = shot.end;
    let prior = shot.start;
    for (const e of shot.events) {
      if (!e || !id(e.id) || ids.has(e.id) || !integer(e.frame) || e.frame < prior ||
          e.frame >= shot.end || (!meaningful.has(e.kind) && !decorative.has(e.kind))) {
        put("invalid-event", {shot:shot.name, event:e?.id}); continue;
      }
      ids.add(e.id);
      prior = e.frame;
      if (!meaningful.has(e.kind)) continue; // A cut, subtitle or decoration never resets dwell.
      if (!id(e.subject) || !id(e.result)) {
        put("missing-meaning", {event:e.id, frame:e.frame}); continue;
      }
      compareGap(e.frame);
      if (!hasEvidence) continue;
      const proof = Object.hasOwn(evidence?.events ?? {}, e.id) ? evidence.events[e.id] : null;
      if (!proof || proof.frame !== e.frame || !integer(proof.changedPixels) || proof.changedPixels < 1) {
        put("missing-render-evidence", {event:e.id, frame:e.frame}); continue;
      }
      if (e.kind === "contact" && (!Number.isFinite(proof.anchorErrorPx) ||
          proof.anchorErrorPx < 0 || proof.anchorErrorPx > 3))
        put("contact-off-anchor", {event:e.id, frame:e.frame, errorPx:proof.anchorErrorPx});
    }
  }
  if (expectedStart !== plan.frames) put("incomplete-coverage", {expectedStart, frames:plan.frames});
  compareGap(plan.frames);
  return {status:issues.length ? "fail" : hasEvidence ? "technical-pass" : "plan-pass",
    issues, peakGapFrames, creativeReview:"pending"};
}
