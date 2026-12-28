import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { DEFAULT_PACK_ALLOWED_HOSTS, packBaseHost } from "./pack-distribution";

export const PACK_MAX_REDIRECTS = 5;

const PRIVATE_HEADERS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "x-api-key",
  "x-auth-token",
  "x-access-token",
]);

export type PackLookup = (hostname: string) => Promise<string[]>;

export type PackDownloadOptions = {
  allowLocalHttp?: boolean;
  allowedHosts?: string[];
  baseUrl?: string;
  fetchImpl?: (input: string | URL, init?: RequestInit) => Promise<Response>;
  lookupImpl?: PackLookup;
  headers?: Record<string, string>;
};

function hostAllowed(hostname: string, allowed: string[]): boolean {
  return allowed.some(host => {
    if (hostname === host) return true;
    if ((DEFAULT_PACK_ALLOWED_HOSTS as readonly string[]).includes(host)) return false;
    return hostname.endsWith("." + host);
  });
}

export function defaultAllowedPackHosts(baseUrl?: string, extra: string[] = []): string[] {
  const hosts = new Set<string>([...DEFAULT_PACK_ALLOWED_HOSTS, ...extra.map(item => item.trim()).filter(Boolean)]);
  const baseHost = baseUrl ? packBaseHost(baseUrl) : undefined;
  if (baseHost) hosts.add(baseHost);
  return [...hosts];
}

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0:0:0:0:0:0:0:1";
}

function ipv4ToInt(ip: string): number | undefined {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) return;
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

function inCidr(ip: number, prefix: string, bits: number): boolean {
  const base = ipv4ToInt(prefix);
  if (base === undefined) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ip & mask) === (base & mask);
}

export function mappedIpv4(ip: string): string | undefined {
  const lower = ip.toLowerCase();
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(lower);
  if (dotted) return dotted[1];
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(lower);
  if (!hex) return;
  const high = Number.parseInt(hex[1]!, 16);
  const low = Number.parseInt(hex[2]!, 16);
  return `${(high >> 8) & 255}.${high & 255}.${(low >> 8) & 255}.${low & 255}`;
}

export function isBlockedPackAddress(address: string): boolean {
  const raw = address.replace(/^\[|\]$/g, "").toLowerCase();
  const mapped = mappedIpv4(raw);
  const ip = mapped ?? raw;
  if (isIP(ip) === 4) {
    const value = ipv4ToInt(ip);
    if (value === undefined) return true;
    return inCidr(value, "0.0.0.0", 8)
      || inCidr(value, "10.0.0.0", 8)
      || inCidr(value, "100.64.0.0", 10)
      || inCidr(value, "127.0.0.0", 8)
      || inCidr(value, "169.254.0.0", 16)
      || inCidr(value, "172.16.0.0", 12)
      || inCidr(value, "192.168.0.0", 16)
      || inCidr(value, "198.18.0.0", 15)
      || ip === "169.254.169.254"
      || ip === "255.255.255.255";
  }
  if (isIP(ip) === 6) {
    return ip === "::" || ip === "::1"
      || ip.startsWith("fc") || ip.startsWith("fd")
      || ip.startsWith("fe80:")
      || ip.startsWith("ff");
  }
  return true;
}

export function assertPackDownloadUrl(uri: string, options: { allowLocalHttp?: boolean; allowedHosts?: string[] } = {}): URL {
  let url: URL;
  try { url = new URL(uri); }
  catch { throw new Error("资源包下载地址无效"); }
  if (url.username || url.password) throw new Error("资源包下载地址不能包含凭据");
  const local = isLoopbackHostname(url.hostname);
  if (local) {
    if (!options.allowLocalHttp) throw new Error("资源包下载禁止回环地址");
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("资源包下载地址无效");
    return url;
  }
  if (url.protocol !== "https:") throw new Error("资源包下载仅允许 HTTPS");
  const allowed = options.allowedHosts?.length ? options.allowedHosts : defaultAllowedPackHosts();
  if (!hostAllowed(url.hostname, allowed)) throw new Error("资源包下载主机不在允许列表中");
  if (isIP(url.hostname.replace(/^\[|\]$/g, "")) && isBlockedPackAddress(url.hostname))
    throw new Error("资源包下载地址指向受限网络");
  return url;
}

async function defaultLookup(hostname: string): Promise<string[]> {
  const records = await dnsLookup(hostname, { all: true });
  return records.map(item => item.address);
}

export async function assertSafePackHop(uri: string, options: PackDownloadOptions = {}): Promise<URL> {
  const allowedHosts = options.allowedHosts?.length
    ? options.allowedHosts
    : defaultAllowedPackHosts(options.baseUrl, (process.env["FORMA_PACK_ALLOWED_HOSTS"] ?? "").split(","));
  const url = assertPackDownloadUrl(uri, { allowLocalHttp: options.allowLocalHttp, allowedHosts });
  if (isLoopbackHostname(url.hostname)) return url;
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = isIP(hostname) ? [hostname] : await (options.lookupImpl ?? defaultLookup)(hostname);
  if (!addresses.length) throw new Error("资源包下载主机无法解析");
  for (const address of addresses) {
    if (isBlockedPackAddress(address) && !(options.allowLocalHttp && isLoopbackHostname(address)))
      throw new Error("资源包下载地址指向受限网络");
  }
  return url;
}

function stripPrivateHeaders(headers: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (!PRIVATE_HEADERS.has(key.toLowerCase())) next[key] = value;
  }
  return next;
}

function redirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

export async function fetchPackArchive(startUrl: string, options: PackDownloadOptions = {}): Promise<Response> {
  const fetchImpl = options.fetchImpl ?? fetch;
  let current = startUrl;
  let headers = { ...(options.headers ?? {}) };
  let previousHost: string | undefined;
  for (let hop = 0; hop <= PACK_MAX_REDIRECTS; hop++) {
    const url = await assertSafePackHop(current, options);
    if (previousHost && previousHost !== url.host) headers = stripPrivateHeaders(headers);
    previousHost = url.host;
    const response = await fetchImpl(url, { redirect: "manual", headers });
    if (!redirectStatus(response.status)) return response;
    const location = response.headers.get("location");
    if (!location) throw new Error("资源包下载重定向缺少目标地址");
    current = new URL(location, url).href;
  }
  throw new Error("资源包下载重定向次数过多");
}
