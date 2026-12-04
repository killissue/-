import { BlobReader, BlobWriter, ZipReader, ZipWriter, type FileEntry } from "@zip.js/zip.js";

export type ArchiveFile = { path: string; unavailable?: string };

const MAX_EXPANDED_BYTES = 100 * 1024 * 1024;

function pathKey(path: string) {
  return path.normalize("NFC").toLowerCase();
}

function isPortablePath(path: string) {
  return path.split("/").every(part =>
    part && part !== "." && part !== ".." && !/[\\:*?"<>|\u0000-\u001f]/u.test(part) && !/[. ]$/u.test(part),
  );
}

async function listFiles(reader: ZipReader<Blob>) {
  const files = (await reader.getEntries()).filter((entry): entry is FileEntry => !entry.directory);
  const counts = new Map<string, number>();
  for (const { filename } of files) {
    const key = pathKey(filename);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return files.map(entry => {
    const path = entry.filename;
    let unavailable: string | undefined;
    if (!isPortablePath(path) || entry.symlink) unavailable = "路径或文件类型不支持";
    else if (counts.get(pathKey(path)) !== 1) unavailable = "包内文件名重复";
    else if (entry.encrypted) unavailable = "文件已加密";
    return { entry, path, unavailable };
  });
}

export async function listArchiveFiles(archive: File): Promise<ArchiveFile[]> {
  const reader = new ZipReader(new BlobReader(archive));
  try {
    return (await listFiles(reader)).map(({ path, unavailable }) => ({ path, unavailable }));
  } finally {
    await reader.close();
  }
}

export async function selectArchiveFiles(archive: File, selected: readonly string[], maxBytes: number): Promise<File> {
  const reader = new ZipReader(new BlobReader(archive), { useWebWorkers: false, checkCrc32: true });
  try {
    const requested = new Set(selected);
    const files = (await listFiles(reader)).filter(file => requested.has(file.path));
    if (!files.length || files.length !== requested.size || files.some(file => file.unavailable)) {
      throw new Error("请重新勾选可导入的 ZIP 文件。");
    }
    const totalExpanded = files.reduce((sum, { entry }) => sum + entry.uncompressedSize, 0);
    if (totalExpanded > MAX_EXPANDED_BYTES) throw new Error("所选文件解压后合计超过 100 MB，请缩小选择范围。");

    let archiveBytes = 0;
    const writer = new ZipWriter(new BlobWriter("application/zip"), { useWebWorkers: false });
    for (const { entry, path } of files) {
      const chunks: Uint8Array[] = [];
      let size = 0;
      await entry.getData(new WritableStream<Uint8Array>({
        write(chunk) {
          size += chunk.byteLength;
          if (size > entry.uncompressedSize) throw new Error(`「${path}」的实际大小与 ZIP 记录不符。`);
          chunks.push(chunk);
        },
      }));
      if (size !== entry.uncompressedSize) throw new Error(`「${path}」的实际大小与 ZIP 记录不符。`);
      const written = await writer.add(path, new BlobReader(new Blob(chunks)));
      archiveBytes += written.compressedSize;
      if (archiveBytes > maxBytes) throw new Error("所选 ZIP 内容与其他附件合计超过 10 MB，请减少所选文件。");
    }
    const output = await writer.close();
    const stem = archive.name.replace(/\.zip$/i, "").slice(0, 145);
    return new File([output], `${stem}-selected.zip`, { type: output.type });
  } finally {
    await reader.close();
  }
}
