// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { Badge, type ColorScheme, ColorSwatch, Field, fmtDate, GhostButton, PrimaryButton, TextArea, useInvalidate } from "../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

// 配色方案区（与设计系统选择同区）：执行侧以 Material Color Utilities 生成明暗两套方案后粘贴 JSON 导入；
// 服务端校验 seed 为 #RRGGBB、明暗各含 8 个核心角色且均为合法 hex，缺失/非法逐项点名。卡片显示种子色块与明暗角色色块清单，可删除。
export const COLOR_CORE_ROLES = [
  "primary",
  "onPrimary",
  "primaryContainer",
  "secondary",
  "tertiary",
  "error",
  "surface",
  "outline",
] as const;

export function RoleSwatchList({ title, roles }: { title: string; roles: Record<string, string> }) {
  const entries = Object.entries(roles);
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold" style={{ color: "var(--dim)" }}>
        {title}（{entries.length} 个角色）
      </p>
      <div className="flex flex-wrap gap-1.5">
        {entries.map(([role, hex]) => (
          <span
            key={role}
            className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs"
            style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
            title={`${role}: ${hex}`}
          >
            <ColorSwatch color={hex} />
            <span className="font-mono2">{role}</span>
            <span className="font-mono2" style={{ color: "var(--dim)" }}>{hex}</span>
          </span>
        ))}
        {entries.length === 0 ? (
          <span className="text-xs" style={{ color: "var(--dim)" }}>无角色</span>
        ) : null}
      </div>
    </div>
  );
}

export function ColorSchemeCard({ s }: { s: ColorScheme }) {
  const invalidate = useInvalidate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState("");
  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteColorScheme({ id }),
    onSuccess: () => invalidate(),
    onError: (e) => setErr(String(e)),
  });
  return (
    <div
      className="rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          <span
            aria-hidden
            className="inline-block h-7 w-7 shrink-0 rounded-md border"
            style={{ background: s.seed, borderColor: "var(--border)" }}
          />
          <span className="font-mono2">{s.seed}</span>
          {s.variant ? <Badge tone="accent">{s.variant}</Badge> : null}
          <span className="font-mono2 text-xs font-normal" style={{ color: "var(--dim)" }}>
            #{s.id}
          </span>
          <span className="text-xs font-normal" style={{ color: "var(--dim)" }}>
            {fmtDate(s.created_at)}
          </span>
        </p>
        {confirmDelete ? (
          <GhostButton danger onClick={() => del.mutate(s.id)}>
            确认删除？
          </GhostButton>
        ) : (
          <GhostButton danger onClick={() => setConfirmDelete(true)}>
            删除
          </GhostButton>
        )}
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <RoleSwatchList title="浅色 light" roles={s.light} />
        <RoleSwatchList title="深色 dark" roles={s.dark} />
      </div>
      {err ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
      ) : null}
    </div>
  );
}

export function ColorSchemesSection({ projectId }: { projectId: number }) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["colorSchemes", projectId],
    queryFn: () => api.listColorSchemes({ project_id: projectId }),
  });
  const schemes: ColorScheme[] = list.data?.schemes ?? [];
  const [open, setOpen] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");
  const [okMsg, setOkMsg] = useState("");
  const imp = useMutation({
    mutationFn: async () =>
      await api.importColorScheme({
        project_id: projectId,
        scheme_json: jsonText,
      }),
    onSuccess: (r) => {
      setErr("");
      setOkMsg(`已导入配色方案 #${r.id}（种子 ${r.seed}${r.variant ? ` · ${r.variant}` : ""}），任务包 design.colorSchemes 将带入它。`);
      setJsonText("");
      setOpen(false);
      invalidate();
    },
    onError: (e) => {
      setOkMsg("");
      setErr(String(e));
    },
  });
  return (
    <div id="plan-colorschemes">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <span className="block text-sm" style={{ color: "var(--dim)" }}>
          配色方案
          <span className="ml-2 text-xs">
            导入外部生成的明暗配色 JSON。保存的方案会带入新任务包。
          </span>
        </span>
        <GhostButton
          onClick={() => {
            setOpen(!open);
            setErr("");
            setOkMsg("");
          }}
        >
          {open ? "收起导入" : "＋ 导入配色方案"}
        </GhostButton>
      </div>
      {schemes.length === 0 && list.isSuccess && !open ? (
        <p className="text-sm" style={{ color: "var(--dim)" }}>
          还没有配色方案（任务包 design 段不带 colorSchemes）。
        </p>
      ) : null}
      <div className="space-y-3">
        {schemes.map((s) => (
          <ColorSchemeCard key={s.id} s={s} />
        ))}
      </div>
      {open ? (
        <div
          className="mt-3 rounded-md border p-3"
          style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
        >
          <Field
            label="配色方案 JSON"
            hint={`格式 {seed, variant?, light, dark}；seed 须为 #RRGGBB，light 与 dark 必须各含 8 个核心角色（${COLOR_CORE_ROLES.join("、")}）且均为合法 hex，额外角色保留；缺失 / 非法会被逐项点名拒绝`}
          >
            <TextArea
              aria-label="配色方案 JSON"
              rows={9}
              className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
              placeholder={'{\n  "seed": "#6750A4",\n  "variant": "tonal-spot",\n  "light": { "primary": "#65558F", "onPrimary": "#FFFFFF", "primaryContainer": "#E9DDFF", "secondary": "#625B71", "tertiary": "#7E5260", "error": "#BA1A1A", "surface": "#FDF7FF", "outline": "#7A757F" },\n  "dark": { "primary": "#CFBDFE", "onPrimary": "#36275D", "primaryContainer": "#4D3D75", "secondary": "#CBC2DB", "tertiary": "#EFB8C8", "error": "#FFB4AB", "surface": "#141218", "outline": "#948F99" }\n}'}
              value={jsonText}
              onChange={(e) => setJsonText(e.target.value)}
            />
          </Field>
          {err ? (
            <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: "var(--danger)" }}>
              {err}
            </p>
          ) : null}
          <div className="mt-3 flex gap-2">
            <PrimaryButton
              disabled={!jsonText.trim() || imp.isPending}
              onClick={() => imp.mutate()}
            >
              导入方案
            </PrimaryButton>
            <GhostButton onClick={() => setOpen(false)}>取消</GhostButton>
          </div>
        </div>
      ) : null}
      {okMsg ? (
        <p className="mt-2 text-sm" style={{ color: "var(--ok)" }}>{okMsg}</p>
      ) : null}
    </div>
  );
}
