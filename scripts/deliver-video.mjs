import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { controlAuthHeaders } from "./lib/control-auth.mjs";

export async function deliverVideo(input, endpoint = process.env.DIRECTOR_URL || "http://127.0.0.1:18735") {
  const base = new URL(endpoint);
  if (base.protocol !== "http:" || !["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("只能交付到本机 Forma");
  const response = await fetch(new URL("/api/publish-verified-video", base), {
    method: "POST", headers: await controlAuthHeaders(base, { "Content-Type": "application/json" }),
    body: JSON.stringify(input), signal: AbortSignal.timeout(300_000),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.error || "视频校验与交付失败");
  return result.data;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw new Error("用法：node scripts/deliver-video.mjs <交付规格 JSON>");
    const spec = JSON.parse(await readFile(process.argv[2], "utf8"));
    console.log(JSON.stringify(await deliverVideo(spec), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
