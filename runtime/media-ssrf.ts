import { lookup as dnsLookup } from "node:dns/promises";
import { isIP } from "node:net";
import { isBlockedPackAddress, isLoopbackHostname } from "./pack-download";

export type MediaLookup = (hostname: string) => Promise<string[]>;

export function assertExternalVideoUrl(uri: string): URL {
  let url: URL;
  try { url = new URL(uri); }
  catch { throw new Error("外部视频地址无效"); }
  if (url.username || url.password) throw new Error("外部视频地址不能包含凭据");
  if (url.protocol !== "https:") throw new Error("外部视频地址仅允许 HTTPS");
  if (isLoopbackHostname(url.hostname)) throw new Error("外部视频地址禁止回环主机");
  if (isIP(url.hostname.replace(/^\[|\]$/g, "")) && isBlockedPackAddress(url.hostname))
    throw new Error("外部视频地址指向受限网络");
  return url;
}

export async function assertExternalVideoResolved(uri: string, lookup: MediaLookup = defaultLookup) {
  const url = assertExternalVideoUrl(uri);
  const addresses = await lookup(url.hostname);
  if (!addresses.length) throw new Error("外部视频主机无法解析");
  for (const address of addresses) {
    if (isBlockedPackAddress(address)) throw new Error("外部视频地址指向受限网络");
  }
  return url;
}

async function defaultLookup(hostname: string) {
  const records = await dnsLookup(hostname, { all: true });
  return records.map(item => item.address);
}
