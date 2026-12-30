// 设计资料库条目的新增与编辑表单。本地设计资料可上传海报、源码包和附件。
import { ResourceStackPicker } from "./ResourceStackPicker";
import { useId, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isProjectCache, resourceKinds, type MotionResource, type ResourceKind } from "../../shared/design-resources.mjs";
import { api } from "./api";
import { DesignResourceArchive, getArchiveImport } from "./DesignResourceArchive";

type Upload = { role: "poster" | "file"; file: File };
const MAX_BYTES = 10 * 1024 * 1024;

export function useRefreshDesignCatalog() {
  const client = useQueryClient();
  return () => client.refetchQueries({ queryKey: ["design-resource-catalog"] });
}

export function readResourceBase64(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => fail(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

export function DesignResourceEditor({ entry, onClose, initialKind, initialCache = false }: { initialCache?: boolean; entry: MotionResource | null; onClose: () => void; initialKind?:ResourceKind }) {
  const refresh = useRefreshDesignCatalog();
  const heading = useId();
  const [id, setId] = useState(entry?.id ?? "");
  const [kind, setKind] = useState<ResourceKind>(entry?.kind ?? initialKind ?? "design");
  const [cache, setCache] = useState(entry ? isProjectCache(entry) : initialCache);
  const [title, setTitle] = useState(entry?.title ?? "");
  const [summary, setSummary] = useState(entry?.summary ?? "");
  const [keywords, setKeywords] = useState((entry?.keywords ?? []).join("、"));
  const [author, setAuthor] = useState(entry?.author ?? "");
  const [source, setSource] = useState(entry?.source ?? "");
  const [guide, setGuide] = useState(entry?.guide ?? "");
  const [keep, setKeep] = useState(entry?.keep ?? "");
  const [replace, setReplace] = useState(entry?.replace ?? "");
  const [note, setNote] = useState(entry?.note ?? "");
  const [stacks, setStacks] = useState(entry?.user_stacks ?? []);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [error, setError] = useState("");

  const save = useMutation({
    mutationFn: async ({ file, scope, paths }: ReturnType<typeof getArchiveImport>) => {
      const availableBytes = MAX_BYTES - uploads.reduce((sum, item) => sum + item.file.size, 0);
      const files: { role: Upload["role"] | "archive"; file: File }[] = [...uploads];
      if (file) {
        if (!/\.zip$/i.test(file.name) || !file.size) throw new Error("请选择非空的 ZIP 资源包。");
        if (scope === "selected") {
          const { selectArchiveFiles } = await import("./design-resource-archive");
          file = await selectArchiveFiles(file, paths, availableBytes);
        } else if (scope !== "whole") {
          throw new Error("请选择资源包的导入范围。");
        }
        if (file.size > availableBytes) throw new Error("资源包与其他附件合计超过 10 MB。");
        files.push({ role: "archive", file });
      }
      return api.saveDesignResource({
        catalog: "design-assets", id: id.trim(), expected: entry ? (entry as unknown as Record<string, unknown>) : null,
        entry: {
          storage: cache ? "project_cache" : "long_term",
          kind, title, summary, author, source, guide, keep, replace, note,
          ...(JSON.stringify(stacks) !== JSON.stringify(entry?.user_stacks ?? []) && {
            user_stacks: stacks.map(({system_id,id,role}) => ({system_id,id,role})),
          }),
          keywords: keywords.split(/[、,，\n]/).map(word => word.trim()).filter(Boolean),
        },
        files: await Promise.all(files.map(async ({ role, file }) => ({
          role, name: file.name, label: "", data_base64: await readResourceBase64(file),
        }))),
      });
    },
    onSuccess: async () => { await refresh(); onClose(); },
  });

  function addFiles(role: Upload["role"], list: FileList | null) {
    if (!list || !list.length) return;
    const kept = role === "file" ? uploads : uploads.filter(item => item.role !== role);
    const next = [...kept, ...Array.from(list, file => ({ role, file }))];
    if (next.reduce((sum, item) => sum + item.file.size, 0) > MAX_BYTES) {
      setError("上传文件合计超过 10 MB，请缩小文件后再上传。");
      return;
    }
    setError("");
    setUploads(next);
  }

  function clearError() {
    if (save.isError) save.reset();
    setError("");
  }

  return <form className="design-resource-editor" aria-labelledby={heading} method="post"
    onChangeCapture={clearError}
    onSubmit={event => {
      event.preventDefault();
      if (save.isPending) return;
      const form = event.currentTarget;
      const archive = getArchiveImport(form);
      if (archive.scope === "selected" && !archive.paths.length) {
        setError("请先勾选至少一个要导入的 ZIP 文件。");
        const target = form.querySelector<HTMLInputElement>('input[name="archivePath"]:enabled')
          ?? form.querySelector<HTMLInputElement>('input[name="archive"]');
        target?.focus();
        return;
      }
      if (uploads.length + Number(Boolean(archive.file)) > 10) {
        setError("海报、资源包和附件合计最多 10 个文件。");
        return;
      }
      setError("");
      save.mutate(archive);
    }}>
    <h3 id={heading}>{entry ? "编辑「" + entry.title + "」" : "新增本地设计资料"}</h3>
    <DesignResourceArchive disabled={save.isPending} onRemove={clearError} />
    {entry ? null : <label>标识（小写字母、数字、点、下划线、连字符）
      <input value={id} required maxLength={80} pattern="[a-z0-9][a-z0-9._\-]*" autoComplete="off" spellCheck={false} onChange={event => setId(event.target.value)} />
    </label>}
    <label>保存分类
      <select value={cache ? "cache" : "long"} onChange={event => setCache(event.target.value === "cache")}>
        <option value="long">长期资料</option>
        <option value="cache">工程文件资料（缓存）</option>
      </select>
    </label>
    <label>资源类型
      <select value={kind} onChange={event => setKind(event.target.value as ResourceKind)}>
        {(Object.keys(resourceKinds) as ResourceKind[]).map(type => <option key={type} value={type}>{resourceKinds[type]}</option>)}
      </select>
    </label>
    <label>名称<input value={title} required maxLength={160} onChange={event => setTitle(event.target.value)} /></label>
    <label>简介<textarea value={summary} required maxLength={2000} rows={3} onChange={event => setSummary(event.target.value)} /></label>
    <ResourceStackPicker value={stacks} onChange={setStacks} disabled={save.isPending} />
    <label>关键词（用顿号或逗号分隔）<input value={keywords} onChange={event => setKeywords(event.target.value)} /></label>
    <label>作者<input value={author} maxLength={200} onChange={event => setAuthor(event.target.value)} /></label>
    <label>来源<input value={source} maxLength={500} onChange={event => setSource(event.target.value)} /></label>
    <label>制作资料（链接或 /guides/ 路径）<input value={guide} maxLength={500} onChange={event => setGuide(event.target.value)} /></label>
    <label>保留<textarea value={keep} maxLength={1000} rows={2} onChange={event => setKeep(event.target.value)} /></label>
    <label>替换<textarea value={replace} maxLength={1000} rows={2} onChange={event => setReplace(event.target.value)} /></label>
    <label>使用范围<textarea value={note} maxLength={1000} rows={2} onChange={event => setNote(event.target.value)} /></label>
    <fieldset disabled={save.isPending}>
      <legend>海报与附件（与资源包合计不超过 10 MB）</legend>
      <label>海报<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" onChange={event => addFiles("poster", event.target.files)} /></label>
      <label>{kind==="sound" ? "附件（至少一条可试听音频）" : kind==="model"?"附件（一个内嵌网格的 GLB，可另加说明）":"附件"}<input type="file" multiple onChange={event => addFiles("file", event.target.files)} /></label>
      {uploads.length ? <ul>
        {uploads.map((item, index) => <li key={item.role + item.file.name + index} className="motion-resource-upload">
          <span>{item.role === "poster" ? "海报" : "附件"}：{item.file.name}（{(item.file.size / 1024).toFixed(0)} KB）</span>
          <button type="button" className="app-button" onClick={() => {
            setError("");
            setUploads(uploads.filter((_, other) => other !== index));
          }}>移除</button>
        </li>)}
      </ul> : null}
    </fieldset>
    {error ? <p role="alert">{error}</p> : null}
    {save.error ? <p role="alert">{save.error.message}</p> : null}
    <div className="motion-resource-links">
      <button type="submit" className="app-button is-primary" disabled={save.isPending}>{save.isPending ? "正在保存…" : "保存"}</button>
      <button type="button" className="app-button is-quiet" disabled={save.isPending} onClick={onClose}>取消</button>
    </div>
  </form>;
}
