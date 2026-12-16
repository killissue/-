import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";

export type ClientReadiness =
  | { status: "ready"; message: string }
  | { status: "not_built" | "incomplete"; message: string };

const origin = "http://director.invalid";
const incomplete = (): ClientReadiness => ({
  status: "incomplete",
  message: "界面构建文件不完整，可能还在构建或同步中。",
});

// Only report what the local server can confirm: the Vite entry and its local
// startup assets. This does not claim a browser ran the app or loaded lazy views.
export async function clientReadiness(directory: string): Promise<ClientReadiness> {
  const index = resolve(directory, "index.html");
  try {
    const info = await stat(index);
    if (!info.isFile() || info.size === 0 || info.size > 1024 * 1024) return incomplete();
    const html = await readFile(index, "utf8");
    const assets = new Set<string>();
    let entry = false;
    let unsupported = false;
    const addAsset = (raw: string) => {
      const resolved = new URL(raw, origin);
      if (resolved.origin !== origin) return false;
      const path = decodeURIComponent(resolved.pathname);
      // Mirror the /assets/ static mount, not arbitrary local paths.
      if (!path.startsWith("/assets/") || path.includes("\\") ||
          path.split("/").slice(2).some(segment => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
        unsupported = true;
        return false;
      }
      assets.add(path.slice(1));
      return true;
    };
    const parser = new HTMLRewriter()
      .on("script[src]", { element(node) {
        const src = node.getAttribute("src");
        if (src && addAsset(src)) entry = true;
      } })
      .on("link[href]", { element(node) {
        const rel = node.getAttribute("rel")?.toLowerCase().split(/\s+/) ?? [];
        const href = node.getAttribute("href");
        if (href && (rel.includes("modulepreload") || rel.includes("stylesheet"))) addAsset(href);
      } });
    await parser.transform(new Response(html)).text();
    if (!entry || unsupported || assets.size > 100) return incomplete();
    const files = await Promise.all([...assets].map(path => stat(resolve(directory, path)).catch(() => null)));
    return files.every(file => file?.isFile() && file.size > 0)
      ? { status: "ready", message: "界面入口及启动资源齐全。" }
      : incomplete();
  } catch (error) {
    return ((error as NodeJS.ErrnoException).code === "ENOENT")
      ? { status: "not_built", message: "没有找到已构建的界面入口。" }
      : incomplete();
  }
}

export function clientUnavailable(ui: Exclude<ClientReadiness, { status: "ready" }>, request: Request, securityHeaders: HeadersInit) {
  const headers = new Headers(securityHeaders);
  headers.set("Cache-Control", "no-store");
  headers.set("Vary", "Accept");
  headers.set("Retry-After", "5");
  // Curl/API clients still receive a machine-readable local diagnosis.
  if (!request.headers.get("accept")?.includes("text/html")) {
    headers.set("Content-Type", "application/json; charset=utf-8");
    return new Response(request.method === "HEAD" ? null : JSON.stringify({ ok: false, error: ui.message, api: { status: "ready" }, ui }), { status: 503, headers });
  }
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Content-Language", "zh-CN");
  headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'");
  return new Response(request.method === "HEAD" ? null : `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Forma · 等待界面构建</title>
<style>
*{box-sizing:border-box}html{color-scheme:light}body{margin:0;background:#e8ece6;color:#1c302a;font:16px/1.65 system-ui,sans-serif}
main{max-width:36rem;margin:clamp(2.5rem,12vh,8rem) auto;padding:1.65rem;background:#fffdf7;border:1px solid #c6d4cb;border-radius:1rem;width:calc(100% - 2rem)}
p{margin:.8rem 0}h1{font-size:clamp(1.55rem,5.3vw,2.1rem);line-height:1.22;margin:.55rem 0 1rem}
small{font-weight:700;color:#2f654d}code{display:block;background:#e9eee8;padding:.6rem .8rem;border-radius:.35rem;color:#1b382d}
.actions{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1.25rem}a{display:inline-flex;align-items:center;min-height:44px;padding:.45rem .8rem;border-radius:.45rem;font-weight:650;color:#24553f}
a.primary{background:#24553f;color:#fffdf7;text-decoration:none}a:focus-visible{outline:3px solid #81530e;outline-offset:2px}
</style>
<main><small>Forma · 本地服务已启动</small><h1>界面还没准备好</h1><p>${ui.status === "not_built" ? "当前安装没有已构建的界面。" : "当前构建缺少界面启动文件。"}</p>
<p>如果正在构建或同步，完成后重新打开即可。否则在已安装依赖的项目目录执行：</p><code>npm run build</code>
<div class="actions"><a class="primary" href="">重新检查</a><a href="/api/health">查看服务状态</a></div></main></html>`, { status: 503, headers });
}
