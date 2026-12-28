import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isBlockedPackAddress, isLoopbackHostname } from "./pack-download";

export type MediaLookup = (hostname: string) => Promise<string[]>;
export type MediaFetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export const MEDIA_MAX_REDIRECTS = 3;

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
  "instance-data",
]);

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa", ".localdomain"];

function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0]!, octets[1]!, octets[2]!, octets[3]!];
}

/** Local Stage B ranges that the pack-download list does not cover. */
function isExtraReservedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;
  if (a === 192 && b === 0 && (octets[2] === 0 || octets[2] === 2)) return true; // 192.0.0.0/24, 192.0.2.0/24
  if (a >= 224) return true; // 224.0.0.0/4 multicast and 240.0.0.0/4 reserved
  return false;
}

function expandIpv6Groups(raw: string): number[] | null {
  const lower = raw.toLowerCase();
  const lastColon = lower.lastIndexOf(":");
  let working = lower;
  if (lastColon !== -1 && lower.slice(lastColon + 1).includes(".")) {
    const ipv4 = parseIpv4Octets(lower.slice(lastColon + 1));
    if (!ipv4) return null;
    const hi = ((ipv4[0] << 8) | ipv4[1]).toString(16);
    const lo = ((ipv4[2] << 8) | ipv4[3]).toString(16);
    working = `${lower.slice(0, lastColon)}:${hi}:${lo}`;
  }
  const halves = working.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - (left.length + right.length);
  if (halves.length === 1 && missing !== 0) return null;
  if (halves.length === 2 && missing < 0) return null;
  const groups = [...left, ...Array<string>(Math.max(0, missing)).fill("0"), ...right];
  if (groups.length !== 8) return null;
  const nums: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    nums.push(parseInt(g, 16));
  }
  return nums;
}

function isReservedIpv6(host: string): boolean {
  const groups = expandIpv6Groups(host);
  if (!groups) return true; // fail closed on malformed IPv6
  if (groups.every((g) => g === 0)) return true; // ::
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true; // ::1
  const g0 = groups[0]!;
  if ((g0 & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g0 & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g0 & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  // IPv4-mapped (::ffff:0:0/96) and IPv4-compatible (::/96) addresses inherit IPv4 rules.
  const mapped = groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff;
  const compatible = groups.slice(0, 6).every((g) => g === 0);
  if (mapped || compatible) {
    const hi = groups[6]!;
    const lo = groups[7]!;
    return isBlockedMediaAddress(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
  }
  // NAT64 well-known prefix 64:ff9b::/96
  if (g0 === 0x64 && groups[1] === 0xff9b && groups.slice(2, 6).every((g) => g === 0)) {
    const hi = groups[6]!;
    const lo = groups[7]!;
    return isBlockedMediaAddress(`${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`);
  }
  return false;
}

/**
 * Union of the remote Stage 3A blocked ranges (pack-download) and the local Stage B ranges.
 * Non-IP input is treated as blocked (fail closed), matching the remote helper.
 */
export function isBlockedMediaAddress(address: string): boolean {
  const raw = address.replace(/^\[|\]$/g, "").toLowerCase().replace(/%.*$/, "");
  if (isBlockedPackAddress(raw)) return true;
  const kind = isIP(raw);
  if (kind === 4) {
    const octets = parseIpv4Octets(raw);
    return !octets || isExtraReservedIpv4(octets);
  }
  if (kind === 6) return isReservedIpv6(raw);
  return true;
}

export function assertExternalVideoUrl(uri: string): URL {
  let url: URL;
  try { url = new URL(uri.trim()); }
  catch { throw new Error("外部视频地址无效"); }
  if (url.username || url.password) throw new Error("外部视频地址不能包含凭据");
  if (url.protocol !== "https:") throw new Error("外部视频地址仅允许 HTTPS");
  const rawHost = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (!rawHost) throw new Error("外部视频地址缺少主机名");
  if (isLoopbackHostname(rawHost)) throw new Error("外部视频地址禁止回环主机");
  const host = rawHost.startsWith("[") && rawHost.endsWith("]") ? rawHost.slice(1, -1) : rawHost;
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix)))
    throw new Error("外部视频地址禁止本机或内网域名");
  if (host.includes(":")) {
    if (isReservedIpv6(host) || isBlockedPackAddress(host)) throw new Error("外部视频地址指向受限网络");
    return url;
  }
  if (/^(0x[0-9a-f]+|\d+)$/i.test(host)) throw new Error("外部视频地址禁止使用纯数字主机");
  if (isIP(host) && isBlockedMediaAddress(host)) throw new Error("外部视频地址指向受限网络");
  if (!host.includes(".")) throw new Error("外部视频地址必须是公网域名");
  return url;
}

async function defaultLookup(hostname: string) {
  const records = await dnsLookup(hostname, { all: true });
  return records.map(item => item.address);
}

/** Syntax/range check, then DNS resolution with every resolved address re-checked (anti DNS rebinding). */
export async function assertExternalVideoResolved(uri: string, lookup: MediaLookup = defaultLookup) {
  const url = assertExternalVideoUrl(uri);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname) ? [hostname] : await lookup(hostname);
  if (!addresses.length) throw new Error("外部视频主机无法解析");
  for (const address of addresses) {
    if (isBlockedMediaAddress(address)) throw new Error("外部视频地址指向受限网络");
  }
  return url;
}

function redirectStatus(status: number) {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/**
 * Fetch that follows redirects manually (at most maxRedirects hops, default 3).
 * Every hop, including the first, passes the syntactic check and the DNS/IP check.
 * Authorization is dropped when a redirect changes host.
 */
export async function fetchExternalVideoWithSafeRedirects(
  fetchImpl: MediaFetchLike,
  initialUrl: string,
  init: RequestInit,
  options: { maxRedirects?: number; lookup?: MediaLookup } = {},
): Promise<Response> {
  const maxRedirects = options.maxRedirects ?? MEDIA_MAX_REDIRECTS;
  let current = (await assertExternalVideoResolved(initialUrl, options.lookup)).toString();
  let headers = new Headers(init.headers ?? {});
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const response = await fetchImpl(current, { ...init, headers, redirect: "manual" });
    if (!redirectStatus(response.status)) return response;
    const location = response.headers.get("location");
    if (!location) throw new Error(`远端返回重定向状态 ${response.status} 但缺少 Location 头`);
    if (hop === maxRedirects) throw new Error(`远端重定向次数超过上限（${maxRedirects}）`);
    const next = (await assertExternalVideoResolved(new URL(location, current).toString(), options.lookup)).toString();
    if (new URL(next).host !== new URL(current).host) {
      const stripped = new Headers(headers);
      stripped.delete("authorization");
      headers = stripped;
    }
    try { await response.body?.cancel(); } catch { /* ignore */ }
    current = next;
  }
  throw new Error("重定向处理异常");
}
