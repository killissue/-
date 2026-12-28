#!/usr/bin/env bun
// Package heavy library binaries into content-addressed archives that PackManager can install.
// Published packs-v1 payloads are no longer git-tracked; export from a checkout that still has the source files.
// This only writes archives and manifests to --out.
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { exportLibraryPacks } from "../runtime/pack-export";

const { values } = parseArgs({
  args: process.argv.slice(2),
  options: {
    library: { type: "string", default: "library" },
    out: { type: "string", default: "work/packs" },
    "base-url": { type: "string" },
    "min-bytes": { type: "string", default: "65536" },
    version: { type: "string", default: "1" },
    exclude: { type: "string", multiple: true },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  console.log(`用法: bun scripts/export-packs.ts [--library library] [--out work/packs] [--base-url https://...] [--min-bytes 65536] [--version 1] [--exclude local-*]
导出与 PackManager 兼容的资源包 zip 和 catalog.json。目录清单只写相对归档路径，不写死下载域名。
默认跳过 local-*、local-boris.* 与 nopia-anime-fx。不会删除 library/ 中的原件。`);
  process.exit(0);
}

const root = resolve(import.meta.dir, "..");
const result = await exportLibraryPacks({
  libraryDir: resolve(root, values.library ?? "library"),
  outDir: resolve(root, values.out ?? "work/packs"),
  baseUrl: values["base-url"],
  minBytes: Number(values["min-bytes"] ?? 65536),
  version: values.version,
  exclude: values.exclude,
});
console.log(JSON.stringify({
  packs: result.catalog.packs.length,
  archives: result.archives.length,
  skipped: result.skipped.length,
  out: resolve(root, values.out ?? "work/packs"),
}, null, 2));
