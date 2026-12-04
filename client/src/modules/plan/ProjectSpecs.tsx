import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api";
import { GhostButton, TextInput } from "../../app/shared";
import { ColorSchemesSection } from "../ColorSchemes";

const presets = [{ id: "wide", label: "横屏" }, { id: "vertical", label: "竖屏" }];
const formatLabel = (value: string) => presets.find(preset => preset.id === value)?.label ?? value;
type FormatRow = { value: string; custom: boolean };

export function ProjectSpecs({ projectId, fps, fpsText, setFpsDraft, formats, hasScenes }: {
  projectId: number; fps: number; fpsText: string; setFpsDraft: (value: string | null) => void;
  formats: string[]; hasScenes: boolean;
}) {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ["scenes", projectId] }, { cancelRefetch: false });
  const [draft, setDraft] = useState<FormatRow[] | null>(null);
  const rows = draft ?? formats.map(value => ({ value, custom: !presets.some(preset => preset.id === value) }));
  const customRows = rows.map((row, index) => ({ ...row, index })).filter(row => row.custom);
  const values = rows.map(row => row.value.trim());
  const formatsChanged = values.length !== formats.length || values.some((value, index) => value !== formats[index]);
  const formatError = !values.length ? "至少选择一种画幅。"
    : values.length > 8 ? "最多可设置 8 种画幅。"
    : values.some(value => !/^[A-Za-z][A-Za-z0-9_-]*$/.test(value)) ? "名称须以英文字母开头，只能包含字母、数字、下划线和连字符。"
    : new Set(values).size !== values.length ? "画幅名称重复。"
    : "";
  const nextFps = Number(fpsText);
  const validFps = Number.isInteger(nextFps) && nextFps >= 1 && nextFps <= 120;
  const saveFps = useMutation({
    mutationFn: (value: number) => api.setProjectFps({ project_id: projectId, fps: value,
      ...(hasScenes ? { reinterpret_existing: true as const } : {}) }),
    onSuccess: async () => { await refresh(); setFpsDraft(null); },
  });
  const saveFormats = useMutation({
    mutationFn: (names: string[]) => api.setProjectFormats({ project_id: projectId, formats: names }),
    onSuccess: async () => { await refresh(); setDraft(null); },
  });

  return <details id="plan-specs" className="plan-compact-panel">
    <summary><span>项目规格</span> <small>{fps} FPS · {formats.map(formatLabel).join("、")}</small></summary>
    <div className="plan-spec-fields">
      <div className="plan-spec-line">
        <label className="plan-spec-fps">场景计时帧率
          <TextInput type="number" min={1} max={120} step={1} value={fpsText}
            disabled={saveFps.isPending} onChange={event => setFpsDraft(event.currentTarget.value)} />
        </label>
        {nextFps !== fps && <GhostButton disabled={!validFps || saveFps.isPending} onClick={() => {
          if (hasScenes && !window.confirm(`按 ${nextFps} FPS 重新换算已有场景的时长？已创建的制作任务保留原计时。`)) return;
          saveFps.mutate(nextFps);
        }}>保存帧率</GhostButton>}
        {!validFps && <span role="status">请输入 1 到 120 的整数。</span>}
        {saveFps.error && <span role="alert">{saveFps.error.message}</span>}
      </div>
      <fieldset className="plan-spec-formats" disabled={saveFormats.isPending}>
        <legend>规划画幅</legend>
        <div className="plan-spec-line">
          {presets.map(({ id, label }) => {
            const checked = rows.some(row => !row.custom && row.value === id);
            return <label key={id}><input type="checkbox" checked={checked} disabled={!checked && rows.length >= 8}
              onChange={() => setDraft(checked ? rows.filter(row => row.custom || row.value !== id) : [...rows, { value: id, custom: false }])} /> {label}</label>;
          })}
        </div>
        <details className="plan-spec-custom">
          <summary>自定义画幅{customRows.length > 0 && <small> · {customRows.length}</small>}</summary>
          {customRows.map((row, number) => <div className="plan-spec-line" key={row.index}>
            <TextInput aria-label={`自定义画幅 ${number + 1}`} placeholder="例如 square" value={row.value}
              onChange={event => {
                const value = event.currentTarget.value;
                setDraft(rows.map((item, index) => index === row.index ? { ...item, value } : item));
              }} />
            <GhostButton ariaLabel={`移除自定义画幅 ${number + 1}`} onClick={() => setDraft(rows.filter((_, index) => index !== row.index))}>移除</GhostButton>
          </div>)}
          <GhostButton disabled={rows.length >= 8} onClick={() => setDraft([...rows, { value: "", custom: true }])}>添加自定义画幅</GhostButton>
        </details>
        {formatsChanged && <GhostButton disabled={Boolean(formatError)} onClick={() => saveFormats.mutate(values)}>保存画幅</GhostButton>}
        {formatError && <p role="status">{formatError}</p>}
        {saveFormats.error && <p role="alert">{saveFormats.error.message}</p>}
      </fieldset>
      <ColorSchemesSection projectId={projectId} />
    </div>
  </details>;
}
