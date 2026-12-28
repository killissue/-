import { setCreationTargets } from "./CreationLabel";
import { QueryClient } from "@tanstack/react-query";
import type { ActionDefinition } from "../../shared/action-definition";
import type { z } from "zod";
import { derivedQueryScopeSet } from "../../shared/local-query-scopes";
import { apiFetch } from "./control-auth";

export const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000 } },
});

export function invalidateLocalQueries(keys?: readonly string[] | null, derived?: readonly string[], queryClient = spaceQueryClient) {
  const normal = keys?.length ? new Set(keys) : null;
  const changed = derived && new Set(derived);
  return queryClient.invalidateQueries({predicate: query => {
    const key = String(query.queryKey[0]);
    if (key === "reverse-package" && normal) return ["reverse-package","scenes","projects","project","text-review","annotations","review-cases","runs"].some(scope=>normal.has(scope));
    if (key === "review-boundaries" && normal) return ["scenes","runs","projects"].some(scope => normal.has(scope));
    if (key === "review-mailbox" && normal) return ["annotations", "runs", "projects", "text-review"].some(scope => normal.has(scope));
    if (changed && derivedQueryScopeSet.has(key)) return changed.has(key);
    return normal === null || normal.has(key);
  }});
}

// The server sends the same mutation over its response and SSE. Do not refetch
// both times in the initiating tab; other tabs still consume the SSE event.
const seenEvents = new Set<string>();
function invalidateChange(keys?: readonly string[] | null, derived?: readonly string[], eventId?: string) {
  if (eventId) {
    if (seenEvents.has(eventId)) return;
    seenEvents.add(eventId);
    if (seenEvents.size > 256) seenEvents.delete(seenEvents.values().next().value!);
  }
  return invalidateLocalQueries(keys, derived);
}

type ActionClient<T> = {
  [K in keyof T]: T[K] extends ActionDefinition<infer Req, infer Res>
    ? (args: z.input<Req>) => Promise<z.output<Res>> : never;
};

export type ApiRequest<T, K extends keyof T> = T[K] extends (args: infer P) => unknown ? P : never;
export type ApiResponse<T, K extends keyof T> = T[K] extends (...args: any[]) => Promise<infer R> ? R : never;

export function createActionClient<T>(): ActionClient<T> {
  return new Proxy({}, {
    get(_target, action) {
      if (typeof action !== "string" || action === "then") return undefined;
      return async (args: unknown) => {
        const response = await apiFetch("/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Director-Client": "local" },
          body: JSON.stringify({ action, args }),
          signal: AbortSignal.timeout(60_000),
        });
        const payload = await response.json() as { ok: boolean; data?: unknown; error?: string; invalidated?: boolean; invalidation_keys?: string[]; derived_invalidation_keys?: string[]; invalidation_event_id?: string };
        if (!response.ok || !payload.ok) throw new Error(payload.error || `本地服务请求失败（${response.status}）`);
        if (payload.invalidated) void invalidateChange(payload.invalidation_keys, payload.derived_invalidation_keys, payload.invalidation_event_id);
        return payload.data;
      };
    },
  }) as ActionClient<T>;
}

const updates = new EventSource("/events");
updates.addEventListener("creation", event => setCreationTargets(JSON.parse(event.data)));
updates.onerror = () => setCreationTargets([]);
updates.onmessage = event => {
  const payload: {keys?:string[]|null; derived?:string[]; eventId?:string} = JSON.parse(event.data);
  void invalidateChange(payload?.keys, payload?.derived, payload?.eventId);
};
// Recheck all reads on connection/reconnection; scopes cannot replay unseen events.
updates.onopen = () => { void invalidateLocalQueries(); };
