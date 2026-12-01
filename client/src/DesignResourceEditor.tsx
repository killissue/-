// 设计资料库条目的新增与编辑表单。本地设计资料可上传海报、源码包和附件；上游 OpenMotion 条目只改文字字段。
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { resourceKinds, type MotionResource, type ResourceKind } from "../../shared/openmotion-resources.mjs";
import { api } from "./api";

type Role = "poster" | "archive" | "file";
type Upload = { role: Role; name: string; label: string; data_base64: string; size: number };
const MAX_BYTES = 10 * 1024 * 1024;
const roleLabel: Record<Role, string> = { poster: "海报", archive: "源码包", file: "附件" };

export function catalogOf(entry: MotionResource): "design-assets" | "openmotion" {
  return entry.origin === "local-design" ? "design-assets" : "openmotion";
}

export function useRefreshDesignCatalog() {
  const client = useQueryClient();
  return () => client.refetchQueries({ queryKey: ["design-resource-catalog"] });
}

function readBase64(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => fail(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

export function DesignResourceEditor({ entry, onClose, initialKind }: { entry: MotionResource | null; onClose: () => void; initialKind?:ResourceKind }) {
  const refresh = useRefreshDesignCatalog();
  const catalog = entry ? catalogOf(entry) : "design-assets";
  const [id, setId] = useState(entry?.id ?? "");
  const [kind, setKind] = useState<ResourceKind>(entry?.kind ?? initialKind ?? "design");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [summary, setSummary] = useState(entry?.summary ?? "");
  const [keywords, setKeywords] = useState((entry?.keywords ?? []).join("、"));
  const [author, setAuthor] = useState(entry?.author ?? "");
  const [source, setSource] = useState(entry?.source ?? "");
  const [guide, setGuide] = useState(entry?.guide ?? "");
  const [keep, setKeep] = useState(entry?.keep ?? "");
  const [replace, setReplace] = useState(entry?.replace ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: () => api.saveDesignResource({
      catalog, id: id.trim(), expected: entry ? (entry as unknown as Record<string, unknown>) : null,
      entry: {
        kind, title, summary, author, source, guide, keep, replace, note,
        keywords: keywords.split(/[、,，\n]/).map(word => word.trim()).filter(Boolean),
      },
      files: uploads.map(({ role, name, label, data_base64 }) => ({ role, name, label, data_base64 })),
    }),
    onSuccess: async () => { await refresh(); onClose(); },
  });

  async function addFiles(role: Role, list: FileList | null) {
    if (!list || !list.length) return;
    try {
      const items = await Promise.all(Array.from(list).map(async file => ({ role, name: file.name, label: "", data_base64: await readBase64(file), size: file.size })));
      const kept = role === "file" ? uploads : uploads.filter(item => item.role !== role);
      const next = [...kept, ...items];
      if (next.reduce((sum, item) => sum + item.size, 0) > MAX_BYTES) { setError("上传文件合计超过 10MB，请压缩后再上传。"); return; }
      setError("");
      setUploads(next);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    }
  }

  return <form className="design-resource-editor" onSubmit={event => { event.preventDefault(); save.mutate(); }}>
    <h3>{entry ? "编辑「" + entry.title + "」" : "新增本地设计资料"}</h3>
    {catalog === "openmotion" ? <p role="note">这是上游 OpenMotion 目录的条目，保存会直接修改 library/guides/openmotion/catalog.json。</p> : null}
    {entry ? null : <label>标识（小写字母、数字、点、下划线、连字符）
      <input value={id} required maxLength={80} pattern="[a-z0-9][a-z0-9._\-]*" autoComplete="off" spellCheck={false} onChange={event => setId(event.target.value)} />
    </label>}
    <label>资源类型
      <select value={kind} onChange={event => setKind(event.target.value as ResourceKind)}>
        {(Object.keys(resourceKinds) as ResourceKind[]).filter(type=>catalog==="design-assets" || type!=="sound").map(type => <option key={type} value={type}>{resourceKinds[type]}</option>)}
      </select>
    </label>
    <label>名称<input value={title} required maxLength={160} onChange={event => setTitle(event.target.value)} /></label>
    <label>简介<textarea value={summary} required maxLength={2000} rows={3} onChange={event => setSummary(event.target.value)} /></label>
    <label>关键词（用顿号或逗号分隔）<input value={keywords} onChange={event => setKeywords(event.target.value)} /></label>
    <label>作者<input value={author} maxLength={200} onChange={event => setAuthor(event.target.value)} /></label>
    <label>来源<input value={source} maxLength={500} onChange={event => setSource(event.target.value)} /></label>
    <label>制作资料（链接或 /guides/ 路径）<input value={guide} maxLength={500} onChange={event => setGuide(event.target.value)} /></label>
    <label>保留<textarea value={keep} maxLength={1000} rows={2} onChange={event => setKeep(event.target.value)} /></label>
    <label>替换<textarea value={replace} maxLength={1000} rows={2} onChange={event => setReplace(event.target.value)} /></label>
    <label>使用范围<textarea value={note} maxLength={1000} rows={2} onChange={event => setNote(event.target.value)} /></label>
    {catalog === "design-assets" ? <fieldset>
      <legend>文件（合计不超过 10MB）</legend>
      <label>海报<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={event => void addFiles("poster", event.target.files)} /></label>
      <label>源码包<input type="file" accept=".zip" onChange={event => void addFiles("archive", event.target.files)} /></label>
      <label>{kind==="sound" ? "附件（至少一条可试听音频）" : "附件"}<input type="file" multiple onChange={event => void addFiles("file", event.target.files)} /></label>
      {uploads.length ? <ul>
        {uploads.map((item, index) => <li key={item.role + item.name + index} className="motion-resource-upload">
          <span>{roleLabel[item.role]}：{item.name}（{(item.size / 1024).toFixed(0)} KB）</span>
          <button type="button" className="app-button" onClick={() => setUploads(uploads.filter((_, other) => other !== index))}>移除</button>
        </li>)}
      </ul> : null}
    </fieldset> : null}
    {error ? <p role="alert">{error}</p> : null}
    {save.error ? <p role="alert">{save.error.message}</p> : null}
    <div className="motion-resource-links">
      <button type="submit" className="app-button" disabled={save.isPending}>{save.isPending ? "正在保存…" : "保存"}</button>
      <button type="button" className="app-button" onClick={onClose}>取消</button>
    </div>
  </form>;
}
