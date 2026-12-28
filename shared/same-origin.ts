/** URL tuple comparison is the fallback for runtimes without the browser Origin API. */
export function isSameOrigin(candidate: string, trusted: string): boolean {
  try {
    type OriginValue = { isSameOrigin(other: OriginValue): boolean };
    const originAPI = (globalThis as typeof globalThis & { Origin?: { from(value: string): OriginValue } }).Origin;
    if (originAPI) return originAPI.from(candidate).isSameOrigin(originAPI.from(trusted));
    const a = new URL(candidate);
    const b = new URL(trusted);
    return a.origin !== "null" && b.origin !== "null" && a.origin === b.origin;
  } catch {
    return false;
  }
}
