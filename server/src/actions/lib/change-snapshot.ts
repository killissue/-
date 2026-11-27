// 受控修改的修改前快照（双模式第二阶段：调试闭环）：登记修改时把允许修改的文件原样保存在
// data/change-snapshots/<修改 id>/<快照标识>/。快照留在本机，不进入 JSON 备份。
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { z } from "zod";
import { type Ctx } from "../../../../runtime/actions";
import { BusinessError } from "./audit";
import { changeRecordSchema } from "../../../../shared/intent";

// 本机快照标识只写入存储记录。JSON 迁移不包含快照文件。
export const localChangeRecordSchema = changeRecordSchema.extend({ snapshot_key: z.uuid().nullable().optional() });
export type LocalChangeRecord = z.infer<typeof localChangeRecordSchema>;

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
  snapshot_key: z.uuid().optional(),
  taken_at: z.iso.datetime(),
  files: z.array(snapshotFileSchema),
  reverted: z.object({ at: z.iso.datetime(), note: z.string(), overwritten: z.array(z.string()) }).nullable(),
});
export type SnapshotManifest = z.infer<typeof snapshotManifestSchema>;

const sha256 = (data: Buffer) => createHash("sha256").update(data).digest("hex");
const dirOf = (ctx: Ctx, id: number, key?: string) =>
  resolve(ctx.paths.data, "change-snapshots", String(id), key ?? "");

export function projectFile(root: string, path: string): string {
  const full = resolve(root, path);
  const rel = relative(root, full);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new BusinessError(`路径越出项目目录：${path}`);
  return full;
}

function writeManifest(ctx: Ctx, manifest: SnapshotManifest) {
  const file = resolve(dirOf(ctx, manifest.change_id, manifest.snapshot_key), "manifest.json");
  writeFileSync(`${file}.tmp`, JSON.stringify(snapshotManifestSchema.parse(manifest), null, 2) + "\n", "utf8");
  renameSync(`${file}.tmp`, file);
}

export function takeChangeSnapshot(ctx: Ctx, record: LocalChangeRecord): SnapshotManifest {
  const { id, snapshot_key, allowed_files, created_at } = record;
  if (!snapshot_key) throw new BusinessError("本机快照缺少记录标识");
  const dir = dirOf(ctx, id, snapshot_key);
  mkdirSync(dir, { recursive: true });
  let total = 0;
  const files = allowed_files.map((path, index) => {
    const full = projectFile(ctx.paths.root, path);
    if (!existsSync(full) || !statSync(full).isFile()) return { path, existed: false, sha256: null, size: 0, stored: true };
    const bytes = readFileSync(full);
    const stored = bytes.length <= MAX_FILE_BYTES && total + bytes.length <= MAX_TOTAL_BYTES;
    if (stored) { writeFileSync(resolve(dir, `${index}.bin`), bytes); total += bytes.length; }
    return { path, existed: true, sha256: sha256(bytes), size: bytes.length, stored };
  });
  const manifest: SnapshotManifest = { change_id: id, snapshot_key, taken_at: created_at, files, reverted: null };
  writeManifest(ctx, manifest);
  return manifest;
}

export function readChangeSnapshot(ctx: Ctx, record: LocalChangeRecord): SnapshotManifest {
  const { id, snapshot_key, allowed_files, created_at } = record;
  if (snapshot_key === null) throw new BusinessError(`受控修改 #${id} 来自 JSON 备份，没有可用的本机文件快照`);
  const file = resolve(dirOf(ctx, id, snapshot_key), "manifest.json");
  if (!existsSync(file)) throw new BusinessError(`受控修改 #${id} 没有修改前快照（在快照功能加入之前登记，或快照已被清理）`);
  const manifest = snapshotManifestSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  if (manifest.change_id !== id || manifest.snapshot_key !== snapshot_key || manifest.taken_at !== created_at ||
      manifest.files.length !== allowed_files.length || manifest.files.some((entry, index) => entry.path !== allowed_files[index])) {
    throw new BusinessError(`受控修改 #${id} 的本机快照归属不匹配`);
  }
  return manifest;
}

function storedBytes(ctx: Ctx, manifest: SnapshotManifest, index: number): Buffer {
  const entry = manifest.files[index]!;
  const file = resolve(dirOf(ctx, manifest.change_id, manifest.snapshot_key), `${index}.bin`);
  if (!existsSync(file)) throw new BusinessError(`快照文件缺失：${entry.path}`);
  const bytes = readFileSync(file);
  if (bytes.length !== entry.size || sha256(bytes) !== entry.sha256) throw new BusinessError(`快照文件校验失败：${entry.path}`);
  return bytes;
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
  // 逐文件核对快照字节，任何快照丢失或损坏都在写入前拒绝。
  const comparison = compareSnapshot(ctx, manifest);
  const overwritten = comparison.filter(item => item.status !== "unchanged").map(item => item.path);
  const originals = manifest.files.map((entry, index) => entry.existed ? storedBytes(ctx, manifest, index) : null);
  const restored: string[] = [];
  const deleted: string[] = [];
  manifest.files.forEach((entry, index) => {
    const full = projectFile(ctx.paths.root, entry.path);
    if (entry.existed) {
      const bytes = originals[index]!;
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
