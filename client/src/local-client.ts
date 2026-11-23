import { QueryClient } from "@tanstack/react-query";
import type { ActionDefinition } from "../../runtime/actions";
import type { z } from "zod";

export const spaceQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000 } },
});

function invalidate(keys?: readonly string[] | null) {
  if (!keys?.length) return spaceQueryClient.invalidateQueries();
  return spaceQueryClient.invalidateQueries({predicate: query => keys.includes(String(query.queryKey[0]))});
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
        const response = await fetch("/actions", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-Director-Client": "local" },
          body: JSON.stringify({ action, args }),
          signal: AbortSignal.timeout(60_000),
        });
        const payload = await response.json() as { ok: boolean; data?: unknown; error?: string; invalidated?: boolean; invalidation_keys?: string[] };
        if (!response.ok || !payload.ok) throw new Error(payload.error || `本地服务请求失败（${response.status}）`);
        if (payload.invalidated) void invalidate(payload.invalidation_keys);
        return payload.data;
      };
    },
  }) as ActionClient<T>;
}

const updates = new EventSource("/events");
updates.onmessage = event => {
  const payload: {keys?:string[]|null} = JSON.parse(event.data);
  void invalidate(payload?.keys);
};
updates.onopen = () => { void invalidate(); };
