import { z } from "zod";

const code = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,119}$/i);
const reference = z.string().regex(/^deliverables\/(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u).max(240);
const nullableCount = z.number().int().nonnegative().nullable();
export const lciArtifactSchema = z.strictObject({
  id: code, ref: reference, sha256: z.string().regex(/^[a-f0-9]{64}$/), parents: z.array(code).max(20).default([]),
});
const identity = { schema_version: z.literal(1), run_id: z.number().int().positive(), attempt_id: code, at: z.iso.datetime() };
export const lciTool = z.strictObject({
  tool: code, version: code.nullable(), task_type: code, environment: code,
  timing: z.enum(["adapter", "engine", "stage"]), source: z.enum(["live", "receipt"]),
});
export const lciEventSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...identity, kind: z.literal("tool_started"), ...lciTool.shape }),
  z.strictObject({ ...identity, kind: z.literal("tool_finished"), result: z.enum(["success", "failed"]), duration_ms: nullableCount,
    input_tokens: nullableCount.optional(), output_tokens: nullableCount.optional(), error_code: code.optional(),
    evidence: reference.optional(), artifacts: z.array(lciArtifactSchema).max(20).default([]) }),
]);

export const lciEventId = event => `${event.run_id}:${event.attempt_id}:${event.kind}`;
