import { readFile } from "node:fs/promises";
import { refPath, sha256 } from "../../scripts/review-revision.mjs";
import { revisionOriginSchema, type RevisionOrigin, type revisionOriginRequest } from "../../shared/revision-origin";
import { parseTimeline } from "../../shared/review-timeline";
import type { z } from "zod";
import type { runOutSchema } from "./actions/lib/run";
import type { runFocusActions } from "./actions/run-focus";

export async function readRevisionOrigin(input: z.infer<typeof revisionOriginRequest>,
  call: (name: string, args: unknown) => Promise<{ data: unknown }>): Promise<RevisionOrigin | null> {
  let stored: string;
  try {
    stored = await readFile(await refPath(input.ref + ".revision.json", "existing"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  const origin = revisionOriginSchema.parse(JSON.parse(stored));
  if (origin.run_id !== input.run_id) throw new Error("所选视频的原片记录属于另一个执行单");
  const [{ data: runs }, { data: focus }] = await Promise.all([
    call("listRuns", { run_id: input.run_id }),
    call("getRunFocus", { run_id: origin.source_run_id, annotation_id: origin.annotation_id }),
  ]);
  const run = (runs as { runs: z.infer<typeof runOutSchema>[] }).runs[0];
  const before = focus as z.infer<typeof runFocusActions.getRunFocus.response>;
  if (!run?.batches.some(batch => batch.id === input.batch_id && batch.outputs.some(output => output.ref === input.ref))) {
    throw new Error("找不到修订视频所在批次");
  }
  const timeline = parseTimeline(run.task_pack_json);
  const sourceFrame = before.target?.kind === "frame" ? before.target.frame
    : before.target?.kind === "geometry" ? before.target.anchor.frame : null;
  if (run.project_id !== before.project_id || before.source?.status !== "ready" ||
      before.source.batch_id !== origin.source_batch_id || before.source.output?.ref !== origin.source_ref ||
      !before.annotation || before.annotation.req_version < origin.req_version ||
      sourceFrame !== origin.insert_at ||
      before.scene?.fps !== origin.fps || timeline.fps !== origin.fps ||
      timeline.total !== origin.source_frames + origin.insert_frames) {
    throw new Error("原批注、原片或修订时间轴与记录不匹配");
  }
  const [sourceHash, outputHash] = await Promise.all([
    refPath(origin.source_ref, "source").then(sha256), refPath(input.ref, "existing").then(sha256),
  ]);
  if (sourceHash !== origin.source_sha256) {
    throw new Error("原视频已改变，请恢复批注对应的原片");
  }
  if (outputHash !== origin.output_sha256) throw new Error("修订视频已改变，请恢复校验时交付的视频");
  return { ...origin, source_label: before.source.output.label };
}
