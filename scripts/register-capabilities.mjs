// 把 scripts/capabilities/*.json 登记进能力中心：按 slug 查已有记录，有就更新，没有就新增。
// 需要 Forma 正在运行（默认 http://127.0.0.1:18735，可用 DIRECTOR_URL 改）。走 upsertCapability 动作，会记操作日志。
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.env.DIRECTOR_URL || "http://127.0.0.1:18735";
const dir = resolve(fileURLToPath(new URL(".", import.meta.url)), "capabilities");
async function call(action, args) {
  const response = await fetch(new URL("/actions", base), { method: "POST", headers: await (await import("./lib/control-auth.mjs")).controlAuthHeaders(base, { "Content-Type": "application/json" }), body: JSON.stringify({ action, args }) });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(`${action}：${result.error || response.statusText}`);
  return result.data;
}
const only = process.argv.slice(2);
const files = (await readdir(dir)).filter(name => name.endsWith(".json") && (!only.length || only.includes(name.replace(/\.json$/, "")))).sort();
if (!files.length) { console.error("没有找到要登记的能力文件"); process.exit(1); }
const { capabilities } = await call("listCapabilities", {});
for (const name of files) {
  const entry = JSON.parse(await readFile(resolve(dir, name), "utf8"));
  const existing = capabilities.find(item => item.slug === entry.slug);
  const { id } = await call("upsertCapability", existing ? { ...entry, id: existing.id } : entry);
  console.log(`${existing ? "已更新" : "已登记"}：${entry.name}（${entry.slug}，#${id}）`);
}
