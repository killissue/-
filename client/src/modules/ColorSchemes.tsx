import { useId, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { normalizeProjectPalette, paletteImportExample, projectPalettePresetIds, projectPalettePresets, type ProjectPalettePresetId } from "../../../shared/project-palette";
import { FavoriteButton, useLibraryFavorites } from "../library-favorites";
import { ResourcePurpose } from "../ResourcePurpose";
import { api } from "../api";
import { type ColorScheme, ColorSwatch, Field, GhostButton, PrimaryButton, TextArea, useInvalidate } from "../app/shared";
import "./palette-picker.css";

const example = JSON.stringify(paletteImportExample, null, 2);
const hexFormat = /^#[0-9a-f]{6}$/i;
const label = (s: ColorScheme) => s.palette?.name ?? (s.variant || `色板 #${s.id}`);
type PalettePreview = Pick<ColorScheme, "palette" | "light" | "dark" | "seed">;
type PaletteDraft = { type: "project"; id: number } | { type: "preset"; id: ProjectPalettePresetId };

function swatchText(hex: string) {
  const rgb = [1, 3, 5].map(i => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return .2126 * rgb[0]! + .7152 * rgb[1]! + .0722 * rgb[2]! > .179 ? "#17151C" : "#FFFFFF";
}

function band(s: PalettePreview) {
  const p = s.palette;
  const colors = p?.colors ?? (Object.keys(s.light).length ? s.light : s.dark);
  const entries = p?.stops
    ? p.stops.map(stop => ({ role: stop.role, at: stop.at, hex: colors[stop.role] }))
    : (p?.order ?? Object.keys(colors)).map(role => ({ role, at: undefined, hex: colors[role] }));
  const valid = entries.filter((e): e is typeof e & { hex: string } => typeof e.hex === "string" && hexFormat.test(e.hex));
  const swatches = valid.length ? valid : [{ role: "seed", at: undefined, hex: hexFormat.test(s.seed) ? s.seed : "#808080" }];
  const stops = p?.stops ? swatches.map(c => `${c.hex} ${c.at}%`) : [];
  return { swatches, stops, pixel: p?.preview === "pixel-dither" && stops.length > 0 };
}

function PaletteCard({ scheme, name, group, checked, uses, disabled, pick }: {
  scheme: PalettePreview; name: string; group: string; checked: boolean; uses?: number; disabled: boolean; pick: () => void;
}) {
  const { swatches, stops, pixel } = band(scheme);
  return <label className="palette-card" data-selected={checked}>
    <input className="palette-radio" type="radio" name={group} checked={checked}
      onChange={pick} aria-label={name} disabled={disabled} />
    <span className="palette-band" aria-hidden="true">
      <span className="palette-band-left">
        {swatches.map(({ role, hex, at }, i) => <span key={`${role}:${i}`} className="palette-swatch" style={{ backgroundColor: hex, color: swatchText(hex) }}>
          {swatches.length <= 8 && <small>{at !== undefined && <>{at}%<br /></>}{hex}</small>}
        </span>)}
      </span>
      <span className="palette-band-preview">
        {stops.length ? <span className="palette-gradient" data-pixel={pixel} style={{ backgroundImage: `linear-gradient(to bottom, ${stops.join(", ")})` }} />
          : swatches.map(({ role, hex }, i) => <span className="palette-plain" key={`${role}:${i}`} style={{backgroundColor:hex}} />)}
        <span className="palette-vertical-name">{name}</span>
      </span>
    </span>
    <span className="palette-card-footer">
      <ResourcePurpose kind="palette" compact />
      <span className="palette-card-name"><strong>{name}</strong><small>{stops.length ? "渐变" : "硬切"} · {Object.keys(scheme.palette?.colors ?? {}).length || swatches.length} 色{uses === undefined ? "" : ` · 确认切换 ${uses} 次`}</small></span>
      {checked && <span className="palette-picked" aria-hidden="true">✓</span>}
    </span>
  </label>;
}

function RoleSwatchList({ title, roles }: { title: string; roles: Record<string, string> }) {
  const entries = Object.entries(roles);
  if (!entries.length) return null;
  return <div><p className="palette-copy">{title}</p><ul className="palette-roles">
    {entries.map(([role, hex]) => <li key={role}><ColorSwatch color={hex} />{role} <code>{hex}</code></li>)}
  </ul></div>;
}

export function ColorSchemesSection({ projectId, compact = false }: { projectId: number; compact?: boolean }) {
  const invalidate = useInvalidate();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useQuery({ queryKey: ["colorSchemes", projectId], queryFn: () => api.listColorSchemes({ project_id: projectId }) });
  const schemes = list.data?.schemes ?? [];
  const savedPalettes = new Set(schemes.map(scheme => JSON.stringify(scheme.palette)));
  const availablePresets = projectPalettePresetIds.filter(id => !savedPalettes.has(JSON.stringify(normalizeProjectPalette(projectPalettePresets[id]))));
  const favorites = useLibraryFavorites();
  const active = schemes.find(s => s.selected);
  const [draft, setDraft] = useState<PaletteDraft | null>(null);
  const current = draft?.type === "project" ? schemes.find(s => s.id === draft.id) : undefined;
  const preset = draft?.type === "preset" ? projectPalettePresets[draft.id] : undefined;
  const draftName = preset?.name ?? (current ? label(current) : "");
  const [importOpen, setImportOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const error = (value: Error) => setErr(value.message);
  const imp = useMutation({
    mutationFn: () => api.importColorScheme({ project_id: projectId, scheme_json: jsonText }),
    onSuccess: r => { setErr(""); setJsonText(""); setImportOpen(false); setConfirmDelete(false); setDraft({ type: "project", id: r.id }); invalidate(); },
    onError: error,
  });
  const select = useMutation({
    mutationFn: async (choice: PaletteDraft | null) => {
      if (choice?.type === "preset") await api.selectPalettePreset({ project_id: projectId, preset_id: choice.id });
      else await api.selectColorScheme({ project_id: projectId, id: choice?.id ?? null });
    },
    onSuccess: (_result, choice) => {
      setOk(choice === null ? "已取消指定，新任务包沿用项目原有规则。" : "已更新项目色板，只影响之后生成的任务包。");
      invalidate(); dialog.current?.close();
    },
    onError: error,
  });
  const del = useMutation({
    mutationFn: (id: number) => api.deleteColorScheme({ id }),
    onSuccess: () => { setErr(""); setConfirmDelete(false); setDraft(null); invalidate(); },
    onError: error,
  });
  const busy = imp.isPending || select.isPending || del.isPending;
  function open() {
    setDraft(active ? { type: "project", id: active.id } : null); setErr(""); setOk(""); setConfirmDelete(false); setImportOpen(false);
    dialog.current?.showModal();
  }
  function pick(choice: PaletteDraft) {
    setDraft(choice); setConfirmDelete(false); setErr("");
  }

  return <>
    {compact ? <button type="button" className="app-button" aria-haspopup="dialog" onClick={open}
      title={active ? "当前色板 · " + label(active) : undefined}>色板</button> : <section className="palette-section">
    <div className="palette-toolbar">
      <div><strong>项目色板</strong><p className="palette-copy">
        {active ? `已指定 · ${label(active)}` : schemes.length ? `${schemes.length} 套项目色板，尚未指定` : "可选预置色板或导入自己的色板。"}
      </p></div>
      <GhostButton onClick={open}>选取色板</GhostButton>
    </div>
    {ok && <p className="palette-copy" role="status">{ok}</p>}
    </section>}
    <dialog ref={dialog} className="palette-dialog" aria-labelledby={titleId} onCancel={event => { if (busy) event.preventDefault(); }}>
      <div className="palette-heading">
        <div><p className="palette-kicker">{compact ? "项目色板" : "视觉规划 / 项目色板"}</p><h2 id={titleId}>选取色板</h2>
          <p className="palette-copy">选一张色板，再确认用于此后的任务包。列表优先显示收藏和确认切换次数较多的色板。</p></div>
        <button className="palette-close" aria-label="关闭色板选取" disabled={busy} onClick={() => dialog.current?.close()}>×</button>
      </div>
      <div className="palette-toolbar">
        <strong>项目色板 <span className="palette-copy"> · {schemes.length} 套</span></strong>
        <GhostButton disabled={busy} onClick={() => { setImportOpen(!importOpen); setErr(""); }}>
          {importOpen ? "收起导入" : "＋ 导入色板"}
        </GhostButton>
      </div>
      {list.isError && <p className="palette-error" role="alert">色板读取失败。<GhostButton onClick={() => void list.refetch()}>重试</GhostButton></p>}
      {list.isPending && <p className="palette-copy">正在读取色板…</p>}
      {schemes.length > 0 && <div className="palette-grid" role="group" aria-label="项目色板列表">
        {schemes.map(s => <div key={s.id} className="palette-card-entry">
          <PaletteCard scheme={s} name={label(s)} group={titleId} checked={s.id === current?.id} disabled={busy}
            uses={favorites.isSuccess ? favorites.palettes[s.id]?.uses ?? 0 : undefined}
            pick={() => pick({ type: "project", id: s.id })} />
          <FavoriteButton item={{ kind: "palette", id: s.id, project_id: projectId }} title={label(s)}
            active={favorites.palettes[s.id]?.favorite === true} disabled={busy || !favorites.isSuccess} />
        </div>)}
      </div>}
      {availablePresets.length > 0 && <>
        <strong>预置色板</strong>
        <div className="palette-grid" role="group" aria-label="预置色板">
          {availablePresets.map(id => {
            const palette = projectPalettePresets[id];
            return <PaletteCard key={id} group={titleId} name={palette.name} scheme={{ palette, light: {}, dark: {}, seed: palette.colors.background }}
              checked={draft?.type === "preset" && draft.id === id} disabled={busy} pick={() => pick({ type: "preset", id })} />;
          })}
        </div>
      </>}
      {importOpen && <div className="palette-import">
        <Field label="色板 JSON" hint="新版填 version、name、colors；可以附 order、stops、preview。旧版 light / dark 仍可导入。">
          <TextArea aria-label="色板 JSON" rows={8} placeholder={example} value={jsonText} onChange={e => setJsonText(e.target.value)} />
        </Field>
        <div className="palette-buttons">
          <PrimaryButton disabled={busy || !jsonText.trim()} onClick={() => imp.mutate()}>保存到列表</PrimaryButton>
          <GhostButton disabled={busy} onClick={() => setJsonText(example)}>载入示例</GhostButton>
          <label className="palette-file">打开 JSON 文件
            <input type="file" accept=".json,application/json" aria-label="打开色板 JSON 文件" disabled={busy} onChange={async e => {
              const file = e.currentTarget.files?.[0]; e.currentTarget.value = "";
              if (!file) return;
              if (file.size > 64 * 1024) return setErr("色板文件不能超过 64 KB");
              try { setJsonText((await file.text()).replace(/^\uFEFF/, "")); setErr(""); }
              catch { setErr("读取 JSON 文件失败"); }
            }} />
          </label>
        </div>
      </div>}
      {current && <details className="palette-details" key={current.id}>
        <summary>色值与用途</summary>
        {current.palette ? <RoleSwatchList title="角色色值" roles={current.palette.colors} />
          : <><RoleSwatchList title="浅色角色" roles={current.light} /><RoleSwatchList title="深色角色" roles={current.dark} /></>}
        <GhostButton danger disabled={busy} onClick={() => {
          if (confirmDelete) del.mutate(current.id); else setConfirmDelete(true);
        }}>{confirmDelete ? "确认删除这套色板" : "删除色板"}</GhostButton>
      </details>}
      {preset && <details className="palette-details" key={preset.name}>
        <summary>色值与用途</summary>
        <RoleSwatchList title="角色色值" roles={preset.colors} />
      </details>}
      {err && <p className="palette-error" role="alert">{err}</p>}
      <div className="palette-bottom">
        <div><strong>{draftName ? `已选 · ${draftName}` : "尚未选取"}</strong><p className="palette-copy">确认后用于本项目之后的制作任务。</p></div>
        <div className="palette-buttons">
          {active && <GhostButton disabled={busy} onClick={() => select.mutate(null)}>取消指定</GhostButton>}
          <GhostButton disabled={busy} onClick={() => dialog.current?.close()}>取消</GhostButton>
          <PrimaryButton disabled={busy || !draftName} onClick={() => { if (draft) select.mutate(draft); }}>使用色板</PrimaryButton>
        </div>
      </div>
    </dialog>
  </>;
}
