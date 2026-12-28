import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { BusinessError } from "../server/src/actions/lib/audit";
import { CanvasWriteError } from "../shared/canvas-write-error";
import { CreativePathAssetError } from "../server/src/creative-path-assets";
import { z } from "zod";

export const CONTROL_TOKEN_FILENAME = "control-token";
export const CONTROL_TOKEN_HEADER = "authorization";

export const ISOLATED_CONTENT_PREFIXES = [
  "/guides/",
  "/design-systems/",
  "/viz3d-run/",
  "/handover/",
  "/architecture/",
  "/research/",
  "/deliverables/",
  "/packs/",
] as const;

/** Opaque-origin sandbox: scripts may run, same-origin API calls cannot. */
export const ISOLATED_HTML_CSP = [
  "sandbox allow-scripts",
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval' blob: data: http://127.0.0.1:* http://localhost:*",
  "style-src 'unsafe-inline' http://127.0.0.1:* http://localhost:*",
  "img-src 'self' data: blob: http://127.0.0.1:* http://localhost:*",
  "media-src 'self' blob: data: http://127.0.0.1:* http://localhost:*",
  "font-src 'self' data: http://127.0.0.1:* http://localhost:*",
  "connect-src http://127.0.0.1:* http://localhost:*",
  "worker-src blob:",
  "frame-ancestors 'self'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export const ISOLATED_STATIC_CSP = "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; media-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'";

const WINDOWS_PATH = /(?:[A-Za-z]:\\|\\\\)[^\s"'`]+/g;
const UNIX_PATH = /(?:\/(?:home|Users|usr|var|tmp|opt|private|mnt|data|workspace)\/)[^\s"'`]+/g;
const FILE_URL = /file:\/\/[^\s"'`]+/g;

export type HttpErrorBody = {
  ok: false;
  error: string;
  error_detail?: unknown;
};

export function createControlToken(): string {
  return randomBytes(32).toString("base64url");
}

export function controlTokenPath(dataDirectory: string): string {
  return resolve(dataDirectory, CONTROL_TOKEN_FILENAME);
}

export function portTokenDir(dataDirectory: string): string {
  return resolve(dataDirectory, "tokens");
}

export function portTokenPath(port: number, dataDirectory: string): string {
  return resolve(portTokenDir(dataDirectory), `forma-director-${port}.token`);
}

function writeSecretFile(path: string, token: string) {
  writeFileSync(path, token, { encoding: "utf8", mode: 0o600 });
  try { chmodSync(path, 0o600); } catch { /* Windows and some mounts ignore mode bits. */ }
}

export function writeControlToken(dataDirectory: string, token: string, port?: number): string {
  mkdirSync(dataDirectory, { recursive: true });
  const path = controlTokenPath(dataDirectory);
  writeSecretFile(path, token);
  if (port) {
    const tokenDir = portTokenDir(dataDirectory);
    mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
    try { chmodSync(tokenDir, 0o700); } catch { /* Windows and some mounts ignore mode bits. */ }
    writeSecretFile(portTokenPath(port, dataDirectory), token);
  }
  return path;
}

export function readBearerToken(header: string | null): string | undefined {
  if (!header) return;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1];
}

export function tokensMatch(expected: string, actual: string | undefined): boolean {
  if (!actual) return false;
  const left = Buffer.from(expected);
  const right = Buffer.from(actual);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function isMutatingMethod(method: string): boolean {
  return method === "POST" || method === "PUT" || method === "PATCH" || method === "DELETE";
}

export function readCookieToken(header: string | null): string | undefined {
  if (!header) return;
  for (const part of header.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === "director_control") return rest.join("=") || undefined;
  }
}

export function authorizeMutatingRequest(request: Request, token: string): boolean {
  return tokensMatch(token, readBearerToken(request.headers.get(CONTROL_TOKEN_HEADER)))
    || tokensMatch(token, readCookieToken(request.headers.get("cookie")));
}

export function controlCookie(token: string): string {
  return `director_control=${token}; Path=/; HttpOnly; SameSite=Strict`;
}

export function isIsolatedContentPath(pathname: string): boolean {
  return ISOLATED_CONTENT_PREFIXES.some(prefix => pathname.startsWith(prefix));
}

export function isolatedContentHeaders(pathname: string, contentType: string): Record<string, string> {
  if (!isIsolatedContentPath(pathname)) return {};
  const type = contentType.toLowerCase();
  const html = type.includes("text/html") || /\.html?$/i.test(pathname);
  const svg = type.includes("image/svg+xml") || /\.svg$/i.test(pathname);
  return {
    "Content-Security-Policy": html ? ISOLATED_HTML_CSP : ISOLATED_STATIC_CSP,
    "Cross-Origin-Resource-Policy": "same-origin",
    ...(html || svg ? { "Access-Control-Allow-Origin": "null" } : {}),
    "X-Frame-Options": "SAMEORIGIN",
  };
}

export function sanitizeErrorMessage(message: string): string {
  return message
    .replace(FILE_URL, "[path]")
    .replace(WINDOWS_PATH, "[path]")
    .replace(UNIX_PATH, "[path]")
    .replace(/[A-Za-z]:\\[^\s"'`]+/g, "[path]");
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && status >= 400 && status <= 599 ? status : undefined;
}

function isSystemError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" && /^E[A-Z0-9]+$/.test(code);
}

export function classifyHttpError(error: unknown): { status: number; body: HttpErrorBody } {
  if (error instanceof CreativePathAssetError) {
    return { status: error.status, body: { ok: false, error: sanitizeErrorMessage(error.message) } };
  }
  if (error instanceof CanvasWriteError) {
    return { status: 400, body: { ok: false, error: sanitizeErrorMessage(error.message), error_detail: error.detail } };
  }
  if (error instanceof BusinessError || error instanceof z.ZodError || error instanceof SyntaxError) {
    const message = error instanceof z.ZodError ? "请求格式有误" : error.message;
    return { status: 400, body: { ok: false, error: sanitizeErrorMessage(message) } };
  }
  const explicit = statusOf(error);
  const raw = error instanceof Error ? error.message : String(error);
  const sanitized = sanitizeErrorMessage(raw);
  if (explicit && explicit < 500) return { status: explicit, body: { ok: false, error: sanitized } };
  if (explicit && explicit >= 500) return { status: explicit, body: { ok: false, error: "内部错误" } };
  if (isSystemError(error) || error instanceof TypeError || error instanceof RangeError || sanitized !== raw) {
    return { status: 500, body: { ok: false, error: "内部错误" } };
  }
  if (error instanceof Error) return { status: 400, body: { ok: false, error: sanitized } };
  return { status: 500, body: { ok: false, error: "内部错误" } };
}

export function createConcurrencyGuard(limit: number) {
  let active = 0;
  return {
    get active() { return active; },
    tryAcquire(): boolean {
      if (active >= limit) return false;
      active += 1;
      return true;
    },
    release() {
      if (active > 0) active -= 1;
    },
  };
}

export const REVIEW_VIDEO_EDIT_TIMEOUT_SEC = 180;
export const REVIEW_VIDEO_EDIT_CONCURRENCY = 1;
