import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  buildStudioRecipe, initialStudioSettings, studioMotionDuration, studioMotionEnd, studioPresets,
  type StudioPreviewRequest, type StudioSettings,
} from "../../shared/studio3d";
import { api } from "./api";
import { copyText } from "./app/shared";

const controls = {
  subject: "主体", surface: "表面材质", light: "67js 布光", hdri: "环境光", look: "调色", backdrop: "背景", camera: "机位", move: "运镜",
} satisfies Record<keyof StudioSettings, string>;

async function renderFrame(request: StudioPreviewRequest, signal: AbortSignal) {
  const response = await fetch("/api/studio-preview", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(request), signal,
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(payload?.error || "67js 预览失败，请重试。");
  }
  return response.blob();
}

export default function Studio3d({ projectId, runId }: { projectId: number; runId?: number }) {
  const client = useQueryClient();
  const groupId = useId();
  const [settings, setSettings] = useState(initialStudioSettings);
  const [savedId, setSavedId] = useState(0);
  const [time, setTime] = useState(0);
  const [notice, setNotice] = useState("");
  const [request, setRequest] = useState<StudioPreviewRequest>({ source: "template", settings: initialStudioSettings, time: 0 });
  const [rendered, setRendered] = useState<{ request: StudioPreviewRequest; url?: string; error?: string }>();
  const recipes = useQuery({ queryKey: ["recipes3d", projectId], queryFn: () => api.listRecipes3d({ project_id: projectId }) });
  const available = recipes.data?.recipes.filter(item => item.valid) ?? [];
  const picked = available.find(item => item.id === savedId);
  const duration = picked ? studioMotionEnd(picked.recipe ?? {}) : settings.move === "still" ? 0 : studioMotionDuration;
  const now = Math.min(time, duration);
  const wanted: StudioPreviewRequest = picked ? { source: "project", project_id: projectId, recipe_id: picked.id, content_hash: picked.content_hash, time: now }
    : { source: "template", settings, time: now };
  const stale = JSON.stringify(request) !== JSON.stringify(wanted);
  const frame = rendered?.request === request ? rendered : undefined;
  const rendering = !frame;
  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;
    void renderFrame(runId ? { ...request, run_id: runId, project_id: projectId } : request, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setRendered({ request, url });
    }).catch(error => {
      if (!controller.signal.aborted) setRendered({ request, error: error instanceof Error ? error.message : "67js 预览失败，请重试。" });
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [request, runId, projectId]);
  const save = useMutation({ mutationFn: () => api.upsertRecipe3d({ project_id: projectId,
    title: `3D 影棚 · ${studioPresets.subject[settings.subject]}${settings.surface === "brushed" ? " · 拉丝金属" : ""}`, recipe: buildStudioRecipe(settings) }),
    onSuccess: async data => {
      await client.invalidateQueries({ queryKey: ["recipes3d", projectId] });
      setSavedId(data.id);
      setNotice(`已保存配方 #${data.id}`);
      setRequest({ source: "project", project_id: projectId, recipe_id: data.id, content_hash: data.content_hash, time: now });
    },
  });

  function chooseRecipe(id: number) {
    setSavedId(id);
    setTime(0);
    setNotice("");
    const selected = available.find(item => item.id === id);
    setRequest(selected ? { source: "project", project_id: projectId, recipe_id: id, content_hash: selected.content_hash, time: 0 }
      : { source: "template", settings, time: 0 });
  }

  return <section className="cds-studio" aria-label="3D 影棚">
    <figure className="cds-studio-view">
      <div className="cds-studio-screen">
        {frame?.url ? <img src={frame.url} width={864} height={486}
          alt={request.source === "template" ? `${studioPresets.subject[request.settings.subject]}的 67js 影棚画面` : `项目三维配方 ${request.recipe_id} 的 67js 画面`} /> :
          <span>{rendering ? "67js 正在渲染…" : "预览不可用"}</span>}
      </div>
      <figcaption className="cds-muted">
        {rendering ? "正在生成预览" : frame.url ? `67js 预览 · ${request.time.toFixed(1)} 秒${stale ? " · 设置有更新" : ""}` : "67js 预览"}
      </figcaption>
    </figure>
    <aside className="cds-stage cds-studio-controls" aria-label="影棚设置">
      <h3>3D 影棚</h3>
      <div className="cds-studio-field"><label htmlFor={`${groupId}-recipe`}>场景配方</label>
        <select id={`${groupId}-recipe`} value={picked?.id ?? 0} onChange={event => chooseRecipe(Number(event.target.value))} disabled={rendering || save.isPending}>
        <option value={0}>预制影棚</option>
        {available.map(item => <option key={item.id} value={item.id}>{item.title} · #{item.id}</option>)}
      </select></div>
      {!picked ? <fieldset className="cds-studio-presets" disabled={save.isPending}>
        <legend>影棚预设</legend>
        {(Object.keys(controls) as (keyof StudioSettings)[]).map(key =>
          <div className="cds-studio-field" key={key}><label htmlFor={`${groupId}-${key}`}>{controls[key]}</label>
            <select id={`${groupId}-${key}`} value={settings[key] ?? "original"} disabled={key === "backdrop" && settings.hdri !== "none"}
            onChange={event => {
              setSettings({ ...settings, [key]: event.target.value });
              if (key === "move") setTime(0);
            }}>
            {Object.entries(studioPresets[key]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></div>)}
        {settings.surface === "brushed" ? <p className="cds-muted">仅替换金属件的表面纹理，保留珐琅、镜面与底座。</p> : null}
      </fieldset> : <p className="cds-muted">配方 #{picked.id} · {picked.counts.nodes} 个节点 · {picked.counts.materials} 种材质</p>}
      {duration > 0 ? <label>运镜时刻 · {now.toFixed(1)} 秒<input type="range" aria-label="运镜时刻" min={0} max={duration} step={0.1}
        value={now} onChange={event => setTime(Number(event.target.value))} /></label> : null}
      <div className="cds-actions">
        <button type="button" className="app-button is-primary" disabled={rendering || save.isPending} onClick={() => setRequest(wanted)}>更新预览</button>
        {!picked ? <button type="button" className="app-button" disabled={save.isPending || rendering} onClick={() => save.mutate()}>另存为项目配方</button> :
          <button type="button" className="app-button" onClick={async () => {
            const copied = await copyText(`Forma 项目 #${projectId} 的三维配方 #${picked.id}（${picked.title}）。用 listRecipes3d 读取当前配方，用 67js MCP 的 scene_create 和 scene_apply 修改并检查预览，再用 scene_export_recipe 导出。若直接调用 scene_create 时遇到 environment.fogDensity 为 null，省略这一字段以保留自动雾。请保留未要求改动的节点、镜头和项目约束，使用 upsertRecipe3d 写回前核对 content_hash。`);
            setNotice(copied ? "已复制配方位置和编辑方式" : "剪贴板不可用，请告知 AI 项目编号和配方编号。");
          }}>复制给 AI</button>}
      </div>
      <p className="cds-notice" role="status">{notice}</p>
      {frame?.error || recipes.isError || save.isError ? <p role="alert">{save.error?.message ?? frame?.error ?? recipes.error?.message}</p> : null}
    </aside>
  </section>;
}
