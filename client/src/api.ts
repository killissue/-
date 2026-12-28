// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// `import type { Actions }` is type-only by design: the client bundle never
// pulls in any server runtime (bun:sqlite, file APIs, etc.). With
// `verbatimModuleSyntax: true`, dropping `type` is a compile error.

import type { Actions } from "../../server/src/actions";
import type { FirstDraftBrief, FirstDraftResult, TextAssistRequest, TextAssistResult } from "../../shared/text-assist";
import { createActionClient } from "./local-client";
import { apiFetch } from "./control-auth";

export const api = createActionClient<typeof Actions>();

export async function runProductionTool<T>(path: "prepare-video-revision" | "publish-verified-video", input: unknown): Promise<T> {
  const response = await apiFetch("/api/" + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const result = await response.json() as { ok: boolean; data?: T; error?: string };
  if (!response.ok || !result.ok || result.data === undefined) throw new Error(result.error || `操作失败（${response.status}）`);
  return result.data;
}

export async function requestTextAssist(input: TextAssistRequest, signal: AbortSignal): Promise<TextAssistResult> {
  const response = await apiFetch("/api/text-assist", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.any([signal, AbortSignal.timeout(input.manuscript ? 85_000 : 50_000)]),
  });
  const payload = await response.json() as { ok: boolean; data?: TextAssistResult; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || `选段处理失败（${response.status}）`);
  return payload.data;
}

export async function requestImagination(input:{title:string;goal:string;constraints?:string;references?:string},signal:AbortSignal) {
  const response=await apiFetch("/api/first-draft",{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({operation:"imagine",...input}),
    signal:AbortSignal.any([signal,AbortSignal.timeout(50_000)]),
  });
  const payload=await response.json() as {ok:boolean;data?:{intent:string|null;notice?:string};error?:string};
  if(!response.ok || !payload.ok || !payload.data?.intent)
    throw Error(payload.error || payload.data?.notice || "未能生成构思，可以手写或稍后再试。");
  return payload.data.intent;
}

export async function requestFirstDraft(input: FirstDraftBrief & { use_default: boolean }, signal: AbortSignal): Promise<FirstDraftResult> {
  const response = await apiFetch("/api/first-draft", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ operation: "generate", ...input }),
    signal: AbortSignal.any([signal, AbortSignal.timeout(50_000)]),
  });
  const payload = await response.json() as { ok: boolean; data?: FirstDraftResult; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || `初稿生成失败（${response.status}）`);
  return payload.data;
}

// Re-exported for convenience so client code can do
//
//     import { api, type ApiResponse } from "./api";
//     type Article = ApiResponse<typeof api, "listArticles">["articles"][number];
//
// They are also available directly from "./local-client".
export type { ApiRequest, ApiResponse } from "./local-client";
