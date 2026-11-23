import { createHash } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";

const hash = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const inside = (base: string, path: string) => {
  const rel = relative(base, path);
  return rel !== "" && !isAbsolute(rel) && rel !== ".." && !rel.startsWith("../") && !rel.startsWith("..\\");
};

export type Integration67js = {
  status: "wired" | "registered-manual";
  version?: string;
  backend?: string;
  verified_at?: string;
  evidence?: string;
  reason?: string;
};

/** Health reports the last successful local verification, never a hardcoded wired flag. */
export function get67jsIntegration(root: string): Integration67js {
  const directory = resolve(root, "integrations/67js");
  try {
    const configBytes = readFileSync(resolve(directory, "config.json"));
    const config = JSON.parse(configBytes.toString("utf8"));
    const engine = JSON.parse(readFileSync(resolve(directory, "node_modules/67js/package.json"), "utf8"));
    if (config.schemaVersion !== 1 || config.packageVersion !== "0.19.0" || engine.version !== config.packageVersion || !["cpu", "gpu"].includes(config.backend)) throw new Error("运行版本或配置不匹配");
    if (!existsSync(config.browser) || !existsSync(resolve(directory, "node_modules/67js/bin/67js-mcp.mjs"))) throw new Error("浏览器或引擎文件缺失");
    const receipt = JSON.parse(readFileSync(resolve(directory, "verified.json"), "utf8"));
    if (receipt.schemaVersion !== 1 || receipt.version !== engine.version || receipt.backend !== config.backend || receipt.config_sha256 !== hash(configBytes) || !Number.isFinite(Date.parse(receipt.verified_at))) throw new Error("配置已变化或尚未完成本机验证");
    for (const executable of [receipt.ffmpeg, receipt.ffprobe]) {
      if (typeof executable !== "string" || !existsSync(executable) || !inside(realpathSync(directory), realpathSync(executable))) throw new Error("本机编码工具缺失或已移动");
    }
    const manifestPath = resolve(root, receipt.manifest);
    if (!inside(resolve(root, "deliverables"), manifestPath)) throw new Error("验证证据不在本地交付目录");
    const manifestBytes = readFileSync(manifestPath);
    if (receipt.manifest_sha256 !== hash(manifestBytes)) throw new Error("验证证据已变化");
    const manifest = JSON.parse(manifestBytes.toString("utf8"));
    if (manifest.version !== engine.version || manifest.backend !== config.backend || !manifest.checks?.preview || !manifest.checks?.review || !manifest.checks?.render || !manifest.checks?.videoDecoded) throw new Error("验证未覆盖预览、审核与视频解码");
    if (!Array.isArray(manifest.artifacts) || manifest.artifacts.length < 3) throw new Error("验证产物不完整");
    for (const artifact of manifest.artifacts) {
      if (typeof artifact.path !== "string" || !inside(resolve(root, "deliverables"), resolve(artifact.path)) || !existsSync(artifact.path)) throw new Error("验证产物缺失");
      if (hash(readFileSync(artifact.path)) !== artifact.sha256) throw new Error("验证产物已变化");
    }
    return { status: "wired", version: engine.version, backend: config.backend, verified_at: receipt.verified_at, evidence: receipt.manifest };
  } catch (error) {
    return { status: "registered-manual", reason: error instanceof Error && !error.message.startsWith("ENOENT") ? error.message : "尚未完成本机67js安装与验证" };
  }
}
