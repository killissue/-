import { useEffect, useRef, useState } from "react";
import type { ArchiveFile } from "./design-resource-archive";

type Scope = "" | "whole" | "selected";

export function getArchiveImport(form: HTMLFormElement) {
  const data = new FormData(form);
  const file = data.get("archive");
  return {
    file: file instanceof File && file.name ? file : null,
    scope: data.get("archiveScope"),
    paths: data.getAll("archivePath").map(String),
  };
}

export function DesignResourceArchive({ disabled, onRemove }: { disabled: boolean; onRemove: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [archive, setArchive] = useState<File | null>(null);
  const [scope, setScope] = useState<Scope>("");
  const [files, setFiles] = useState<ArchiveFile[] | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState(new Set<string>());

  useEffect(() => {
    if (!archive || scope !== "selected" || files || error) return;
    let current = true;
    void import("./design-resource-archive")
      .then(({ listArchiveFiles }) => listArchiveFiles(archive))
      .then(items => { if (current) setFiles(items); })
      .catch(() => { if (current) setError("无法读取 ZIP 的文件列表，请重新选择可打开的 ZIP。"); });
    return () => { current = false; };
  }, [archive, scope, files, error]);

  function changeArchive(file: File | null) {
    setArchive(file);
    setScope("");
    setFiles(null);
    setError("");
    setSelected(new Set());
  }

  return <fieldset disabled={disabled}>
    <legend>资源包导入（可选）</legend>
    <label>选择资源包（ZIP）
      <input ref={input} name="archive" type="file" accept=".zip" onChange={event => changeArchive(event.currentTarget.files?.[0] ?? null)} />
    </label>
    {archive ? <>
      <div className="motion-resource-upload">
        <span>{archive.name}（{(archive.size / 1048576).toFixed(2)} MB）</span>
        <button type="button" className="app-button" onClick={() => {
          if (input.current) input.current.value = "";
          changeArchive(null);
          onRemove();
          input.current?.focus();
        }}>移除资源包</button>
      </div>
      <fieldset className="design-resource-archive">
        <legend>导入范围（必选）</legend>
        <label><input type="radio" name="archiveScope" value="whole" required checked={scope === "whole"}
          onChange={() => setScope("whole")} />整包导入</label>
        <label><input type="radio" name="archiveScope" value="selected" required checked={scope === "selected"}
          onChange={() => setScope("selected")} />只导入所选内容</label>
        {scope === "whole" ? <p>保存原 ZIP，保留包内全部文件。</p> : null}
        {scope === "selected" ? <>
          <p>勾选目标效果和它需要的素材、配置或说明。保存时会生成只含所选文件的 ZIP，并保留原目录结构。</p>
          {error ? <p role="alert">{error}</p> : null}
          {!files && !error ? <p role="status">正在读取 ZIP 文件列表…</p> : null}
          {files?.length === 0 ? <p role="status">这个 ZIP 里没有文件。</p> : null}
          {files?.length ? <>
            <p role="status">已选 {selected.size} 个文件</p>
            <ul className="design-resource-archive-files" aria-label="ZIP 文件">
              {files.map(({ path, unavailable }, index) => <li key={index}>
                <label>
                  <input type="checkbox" name="archivePath" value={path} disabled={Boolean(unavailable)}
                    checked={selected.has(path)} onChange={event => {
                      const checked = event.currentTarget.checked;
                      setSelected(previous => {
                        const next = new Set(previous);
                        if (checked) next.add(path);
                        else next.delete(path);
                        return next;
                      });
                    }} />
                  <span>{path}{unavailable ? `（${unavailable}）` : null}</span>
                </label>
              </li>)}
            </ul>
          </> : null}
        </> : null}
      </fieldset>
    </> : null}
  </fieldset>;
}
