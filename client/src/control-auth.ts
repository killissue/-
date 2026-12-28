const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function requestUrl(input: RequestInfo | URL): URL | undefined {
  try {
    if (typeof input === "string") return new URL(input, window.location.origin);
    if (input instanceof URL) return input;
    return new URL(input.url, window.location.origin);
  } catch {
    return undefined;
  }
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== "undefined" && input instanceof Request) return input.method.toUpperCase();
  return "GET";
}

export function installControlAuth(token = document.querySelector<HTMLMetaElement>('meta[name="director-control-token"]')?.content) {
  if (!token) return;
  const original = window.fetch.bind(window);
  const wrapped = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = requestUrl(input);
    const method = requestMethod(input, init);
    if (!url || url.origin !== window.location.origin || !MUTATING.has(method)) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has("Authorization")) headers.set("Authorization", `Bearer ${token}`);
    return original(input, { ...init, headers });
  }) as typeof fetch;
  window.fetch = wrapped;
}
