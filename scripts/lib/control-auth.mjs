import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const cache = new Map();

function readTokenFile(path) {
  try {
    const token = readFileSync(path, "utf8").trim();
    return token || undefined;
  } catch {
    return undefined;
  }
}

function portOf(base) {
  try {
    const url = new URL(base);
    return url.port || (url.protocol === "http:" ? "80" : "");
  } catch {
    return "";
  }
}

export async function resolveControlToken(base = process.env.DIRECTOR_URL || "http://127.0.0.1:18735") {
  if (process.env.DIRECTOR_CONTROL_TOKEN) return process.env.DIRECTOR_CONTROL_TOKEN;
  const key = String(base);
  if (cache.has(key)) return cache.get(key);
  const port = portOf(base);
  const dataDir = process.env.FORMA_DATA_DIR ? resolve(process.env.FORMA_DATA_DIR)
    : process.env.DIRECTOR_DATA_DIR ? resolve(process.env.DIRECTOR_DATA_DIR)
    : resolve(root, "data");
  const token = readTokenFile(resolve(dataDir, "control-token"))
    ?? (port ? readTokenFile(resolve(dataDir, "tokens", `forma-director-${port}.token`)) : undefined)
    ?? (dataDir === resolve(root, "data") ? undefined : readTokenFile(resolve(root, "data", "control-token")));
  if (token) cache.set(key, token);
  return token;
}

export async function controlAuthHeaders(base, headers = {}) {
  const token = await resolveControlToken(base);
  return token ? { ...headers, Authorization: `Bearer ${token}` } : { ...headers };
}
