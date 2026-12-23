import {z} from "zod";
import {performanceState} from "./performance-assets";
const key=z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const sha=z.string().regex(/^[0-9a-f]{64}$/);
export const performanceReceipt=z.strictObject({schema:z.literal("forma-performance/v1"),run_id:z.number().int().positive(),
 scene_id:key,revision:z.number().int().positive(),video_sha256:sha,frames:z.number().int().positive(),fps:z.number().positive(),
 actors:z.array(z.strictObject({asset_id:key,asset_sha256:sha,initial:performanceState,final:performanceState})).min(1).max(16)})
 .refine(r=>new Set(r.actors.map(a=>a.asset_id)).size===r.actors.length,"回执资产 ID 重复");
export const performanceEvidence=z.object({ref:z.string(),receipt_ref:z.string(),receipt_sha256:sha,receipt:performanceReceipt,
 mismatches:z.array(z.string()).max(64)});
export type PerformanceEvidence=z.infer<typeof performanceEvidence>;
export const performanceContinuityView=z.object({hint:z.string(),links:z.array(z.object({
 before:key,after:key,asset_id:key,status:z.enum(["planned","observed-match","mismatch","explicit-reset","unverified"]),
 before_batch:z.string().optional(),after_batch:z.string().optional(),basis:z.enum(["selected","preview","planning"]),
})).max(32)});
export function sameState(a:unknown,b:unknown):boolean{
 if(typeof a==="number"&&typeof b==="number")return Math.abs(a-b)<=1e-6*Math.max(1,Math.abs(a),Math.abs(b));
 if(Array.isArray(a)&&Array.isArray(b))return a.length===b.length&&a.every((x,i)=>sameState(x,b[i]));
 if(a&&b&&typeof a==="object"&&typeof b==="object"){
  const x=a as Record<string,unknown>,y=b as Record<string,unknown>;
  return Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>Object.hasOwn(y,k)&&sameState(x[k],y[k]));
 }
 return a===b;
}
