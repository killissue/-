// Persisted provenance for an exact assembled movie, never inferred from a flattened video.
import { z } from "zod";

export const assemblyDigest = z.string().regex(/^[a-f0-9]{64}$/);
export const assemblyVideoRef = z.string().max(2000).regex(/^deliverables\/.+\.mp4$/i);
export const assemblyClipSchema = z.object({ref:assemblyVideoRef,sha256:assemblyDigest}).strict();
export const sceneAssemblySchema = z.object({
  version:z.literal(1), run_id:z.number().int().positive(), pack_sha256:assemblyDigest,
  output:assemblyClipSchema, fps:z.number().int().positive().max(120), has_audio:z.boolean(),
  contact_audio:z.object({ref:assemblyVideoRef,sha256:assemblyDigest,
    timings:z.array(z.object({goal_key:z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/i),timing_key:assemblyDigest}).strict()).min(1).max(200),
  }).strict().optional(),
  base:z.object({batch_id:z.string().min(1).max(200),ref:assemblyVideoRef,sha256:assemblyDigest}).strict().optional(),
  shots:z.array(assemblyClipSchema.extend({
    scene_id:z.string().min(1).max(160), reused:z.boolean(),
    source_batch_id:z.string().min(1).max(200).optional(),
  }).strict()).min(1).max(500),
}).strict().refine(value => new Set(value.shots.map(x=>x.scene_id)).size === value.shots.length &&
  (!value.contact_audio || (value.has_audio && value.contact_audio.ref===value.output.ref && value.contact_audio.sha256===value.output.sha256)) &&
  (value.base ? value.shots.some(shot => !shot.reused) : value.shots.every(shot => !shot.reused)), "组装凭据的镜头状态不完整");

export const assemblySidecarRef = ref => ref + ".scenes.json";
