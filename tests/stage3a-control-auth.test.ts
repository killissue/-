import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dir, "..");

test("control auth no longer patches window.fetch and ResourcePackPanel tracks per-pack jobs", () => {
  const auth = readFileSync(resolve(root, "client/src/control-auth.ts"), "utf8");
  expect(auth).toContain("export function apiFetch");
  expect(auth).not.toContain("window.fetch");
  const panel = readFileSync(resolve(root, "client/src/ResourcePackPanel.tsx"), "utf8");
  expect(panel).toContain("AbortController");
  expect(panel).toContain("received_bytes");
  expect(panel).not.toContain("download.isPending || pack.state");
});
