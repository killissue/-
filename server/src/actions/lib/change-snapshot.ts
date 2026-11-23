// 受控修改的修改前快照（双模式第二阶段：调试闭环）：登记修改时把允许修改的文件原样保存在
// data/change-snapshots/<修改 id>/，用于前后对照和回退。快照是本机调试材料，不进全量备份。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { type Ctx } from "../../../../runtime/actions";
import { BusinessError } from "./audit";

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_DIFF_CHARS = 4000;

export const snapshotFileSchema = z.object({
  path: z.string(), existed: z.boolean(), sha256: z.string().nullable(), size: z.number().int().nonnegative(),
  // 文件过大时只记哈希，不能回退
  stored: z.boolean(),
});
export const snapshotManifestSchema = z.object({
  change_id: z.number().int().positive(),
  taken_at: z.iso.datetime(),
  files: z.array(snapshotFileSchema),
  reverted: z.object({ at: z.iso.datetime(), note: z.string(), overwritten: z.array(z.string()) }).nullable(),
});
export type SnapshotManifest = z.infer<typeof snapshotManifestSchema>;

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const dirOf = (ctx: Ctx, id: number) => resolve(ctx.paths.data, "change-snapshots", String(id));

export function projectFile(root: string, path: string): string {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new BusinessError(`路径越出项目目录：${path}`);
  return full;
}

function writeManifest(ctx: Ctx, manifest: SnapshotManifest) {
  const file = resolve(dirOf(ctx, manifest.change_id), "manifest.json");
  writeFileSync(`${file}.tmp`, JSON.stringify(snapshotManifestSchema.parse(manifest), null, 2) + "\n", "utf8");
  renameSync(`${file}.tmp`, file);
}

export function takeChangeSnapshot(ctx: Ctx, changeId: number, paths: string[], at: string): SnapshotManifest {
  const dir = dirOf(ctx, changeId);
  mkdirSync(dir, { recursive: true });
  let total = 0;
  const files = paths.map((path, index) => {
    const full = projectFile(ctx.paths.root, path);
    if (!existsSync(full) || !statSync(full).isFile()) return { path, existed: false, sha256: null, size: 0, stored: true };
    const bytes = readFileSync(full);
    const stored = bytes.length <= MAX_FILE_BYTES && total + bytes.length <= MAX_TOTAL_BYTES;
    if (stored) { writeFileSync(resolve(dir, `${index}.bin`), bytes); total += bytes.length; }
    return { path, existed: true, sha256: sha256(bytes), size: bytes.length, stored };
  });
  const manifest: SnapshotManifest = { change_id: changeId, taken_at: at, files, reverted: null };
  writeManifest(ctx, manifest);
  return manifest;
}

export function readChangeSnapshot(ctx: Ctx, changeId: number): SnapshotManifest {
  const file = resolve(dirOf(ctx, changeId), "manifest.json");
  if (!existsSync(file)) throw new BusinessError(`受控修改 #${changeId} 没有修改前快照（在快照功能加入之前登记，或快照已被清理）`);
  return snapshotManifestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}

function storedBytes(ctx: Ctx, manifest: SnapshotManifest, index: number): Buffer | null {
  const file = resolve(dirOf(ctx, manifest.change_id), `${index}.bin`);
  return existsSync(file) ? readFileSync(file) : null;
}

const isText = (bytes: Buffer) => !bytes.subarray(0, 8000).includes(0);
const lines = (bytes: Buffer | null) => (bytes ? bytes.toString("utf8").replace(/\r\n/g, "\n").split("\n") : []);

// 简单的行级差异：去掉相同的首尾行，中间段视为删除与新增（足够回答"改了哪几行"）。
function lineDiff(before: string[], after: string[]) {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const removed = before.slice(start, before.length - end);
  const added = after.slice(start, after.length - end);
  let text = removed.length || added.length ? `@@ 第 ${start + 1} 行起 @@\n${[...removed.map(line => `- ${line}`), ...added.map(line => `+ ${line}`)].join("\n")}` : "";
  if (text.length > MAX_DIFF_CHARS) text = `${text.slice(0, MAX_DIFF_CHARS)}\n…（差异过长，已截断）`;
  return { removed, added, text };
}

export interface FileComparison {
  path: string;
  status: "unchanged" | "modified" | "created" | "deleted";
  before_sha256: string | null;
  after_sha256: string | null;
  added_lines: number;
  removed_lines: number;
  diff: string;
  restorable: boolean;
  changed_lines: string[];
}

export function compareSnapshot(ctx: Ctx, manifest: SnapshotManifest): FileComparison[] {
  return manifest.files.map((entry, index) => {
    const full = projectFile(ctx.paths.root, entry.path);
    const exists = existsSync(full) && statSync(full).isFile();
    const after = exists ? readFileSync(full) : null;
    const afterHash = after ? sha256(after) : null;
    const status = !entry.existed ? (exists ? "created" : "unchanged") : !exists ? "deleted" : afterHash === entry.sha256 ? "unchanged" : "modified";
    const before = entry.existed && entry.stored ? storedBytes(ctx, manifest, index) : null;
    let diff = { removed: [] as string[], added: [] as string[], text: "" };
    if (status !== "unchanged") {
      const textual = (!before || isText(before)) && (!after || isText(after));
      if (textual && (before || !entry.existed)) diff = lineDiff(lines(before), lines(after));
      else diff.text = entry.stored ? "（二进制文件，不显示差异）" : "（文件过大，修改前只记了哈希）";
    }
    return {
      path: entry.path, status, before_sha256: entry.sha256, after_sha256: afterHash,
      added_lines: diff.added.length, removed_lines: diff.removed.length, diff: diff.text,
      restorable: !entry.existed || entry.stored, changed_lines: [...diff.removed, ...diff.added],
    };
  });
}

// 回退：把快照里的文件写回，修改前不存在的文件删除。返回内容被覆盖（与修改前不同）的文件。
export function restoreSnapshot(ctx: Ctx, manifest: SnapshotManifest, note: string, at: string) {
  const blocked = manifest.files.filter(entry => entry.existed && !entry.stored).map(entry => entry.path);
  if (blocked.length) throw new BusinessError(`这些文件修改前过大，只记了哈希，不能自动回退：${blocked.join("、")}`);
  const comparison = compareSnapshot(ctx, manifest);
  const overwritten = comparison.filter(item => item.status !== "unchanged").map(item => item.path);
  const restored: string[] = [];
  const deleted: string[] = [];
  manifest.files.forEach((entry, index) => {
    const full = projectFile(ctx.paths.root, entry.path);
    if (entry.existed) {
      const bytes = storedBytes(ctx, manifest, index);
      if (!bytes) throw new BusinessError(`快照文件缺失：${entry.path}`);
      if (comparison[index]!.status === "unchanged") return;
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, bytes);
      restored.push(entry.path);
    } else if (existsSync(full)) {
      // 删除修改中新建的文件
      unlinkSync(full);
      deleted.push(entry.path);
    }
  });
  writeManifest(ctx, { ...manifest, reverted: { at, note, overwritten } });
  return { restored, deleted, overwritten };
}
