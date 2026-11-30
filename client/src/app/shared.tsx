import { invalidateLocalQueries } from "../local-client";
// 由 App.tsx 迁出（前端拆分第 1 组，2026-11-23）：共享类型、文案常量、格式化与基础组件。逻辑未改。
import { PRIMARY_MODULES } from "../SectionNavigation";
import { api, type ApiResponse } from "../api";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode } from "react";

// ---------- 类型 ----------
export type Project = ApiResponse<typeof api, "listProjects">["projects"][number];
export type Scene = ApiResponse<typeof api, "listScenes">["scenes"][number];
export type Capability = ApiResponse<typeof api, "listCapabilities">["capabilities"][number];
export type Review = ApiResponse<typeof api, "listReviews">["reviews"][number];
export type Lesson = ApiResponse<typeof api, "listLessons">["lessons"][number];
export type Guide = ApiResponse<typeof api, "listGuides">["guides"][number];
export type GuideRec = ApiResponse<typeof api, "recommendGuides">["recommendations"][number];
export type Recipe3d = ApiResponse<typeof api, "listRecipes3d">["recipes"][number];
export type ColorScheme = ApiResponse<typeof api, "listColorSchemes">["schemes"][number];
export type Run = ApiResponse<typeof api, "listRuns">["runs"][number];
export type RunBatch = Run["batches"][number];
export type Annotation = ApiResponse<typeof api, "listAnnotations">["annotations"][number];
export type Receipt = ApiResponse<typeof api, "listReceipts">["receipts"][number];
export type Comparison = ApiResponse<typeof api, "listComparisons">["comparisons"][number];
export type Suggestion = ApiResponse<typeof api, "getProject">["suggestions"][number];
export type ComparisonSceneCol = ApiResponse<typeof api, "getComparison">["scenes"][number];
export type RunStatus = Run["status"];
export type LessonStatus = Lesson["status"];
export type CapStatus = Capability["status"];

export const MODULES = PRIMARY_MODULES;

export const FACE_LABEL: Record<string, string> = {
  skill: "技能",
  mcp: "MCP",
  cli: "CLI",
  file: "文件",
};
export const FACES = ["skill", "mcp", "cli", "file"] as const;

export const CAP_STATUS_LABEL: Record<CapStatus, string> = {
  "registered-manual": "仅登记·手动调用",
  wired: "已接通",
};

export const LESSON_STATUS_LABEL: Record<LessonStatus, string> = {
  candidate: "候选",
  verified: "已验证",
  failed: "失败",
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  pending: "待领取",
  claimed: "已领取",
  running: "执行中",
  done: "已完成",
  failed: "失败",
};

export const RUN_STATUS_COLOR: Record<RunStatus, string> = {
  pending: "var(--dim)",
  claimed: "var(--warning)",
  running: "var(--info)",
  done: "var(--ok)",
  failed: "var(--danger)",
};

export function RunStatusBadge({ status }: { status: RunStatus }) {
  const color = RUN_STATUS_COLOR[status];
  return (
    <span
      className="inline-block rounded-full border px-2 py-0.5 text-xs font-semibold"
      style={{ borderColor: color, color }}
    >
      {RUN_STATUS_LABEL[status]}
    </span>
  );
}

export const ANNOTATION_KIND_LABEL: Record<Annotation["kind"], string> = {
  problem: "问题",
  change: "修改",
  keep: "保留",
};

export const ANNOTATION_STATUS_LABEL: Record<Annotation["status"], string> = {
  open: "待处理",
  addressed: "已回应 · 待确认",
  resolved: "已解决",
};

export const RECEIPT_BY_LABEL: Record<Receipt["executed_by"], string> = {
  ai: "AI 执行",
  human: "人工执行",
  tool: "其他工具",
};

export const RECEIPT_VERIFIED_LABEL: Record<Receipt["verified"], string> = {
  passed: "✓ 验证通过",
  failed: "✗ 验证未通过",
  unverified: "未验证",
};

// ---------- 小工具 ----------
export function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString("zh-CN", { hour12: false });
}

export function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ---------- 共享 UI ----------
export function Badge({
  children,
  tone = "dim",
}: {
  children: ReactNode;
  tone?: "dim" | "accent" | "danger" | "ok";
}) {
  const color =
    tone === "accent"
      ? "var(--accent)"
      : tone === "danger"
        ? "var(--danger)"
        : tone === "ok"
          ? "var(--ok)"
          : "var(--dim)";
  return (
    <span
      className="inline-block rounded-full border px-2 py-0.5 text-xs"
      style={{ borderColor: color, color }}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm" style={{ color: "var(--dim)" }}>
        {label}
        {hint ? <span className="ml-2 text-xs">{hint}</span> : null}
      </span>
      {children}
    </label>
  );
}

export const inputCls =
  "w-full rounded-md border px-3 py-2 text-base";
export const inputStyle = {
  background: "var(--surface2)",
  borderColor: "var(--border)",
  color: "var(--text)",
} as const;

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={inputCls} style={inputStyle} />;
}
export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={inputCls} style={inputStyle} />;
}
export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={inputCls} style={inputStyle} />;
}

export function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="app-primary-solid rounded-md px-4 py-2 text-sm font-semibold disabled:opacity-40"
    >
      {children}
    </button>
  );
}

export function GhostButton({
  children,
  onClick,
  danger,
  ariaLabel,
  disabled,
}: {
  children: ReactNode;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  danger?: boolean;
  ariaLabel?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      disabled={disabled}
      className="rounded-md border px-3 py-1.5 text-sm disabled:opacity-40"
      style={{
        borderColor: "var(--border)",
        color: danger ? "var(--danger)" : "var(--text)",
        background: "transparent",
      }}
    >
      {children}
    </button>
  );
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-2xl font-bold">{children}</h2>
      {right}
    </div>
  );
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return (
    <p
      className="rounded-md border border-dashed px-4 py-6 text-center text-sm"
      style={{ borderColor: "var(--border)", color: "var(--dim)" }}
    >
      {children}
    </p>
  );
}

export function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void invalidateLocalQueries(undefined, [], qc);
  };
}

export function ColorSwatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="inline-block h-4 w-4 shrink-0 rounded-sm border"
      style={{
        background: color || "transparent",
        borderColor: "var(--border)",
      }}
    />
  );
}

export function intOr(v: string, fallback: number): number {
  const n = Number.parseInt(v, 10);
  return Number.isNaN(n) ? fallback : n;
}

export function Chip({ children, accent }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className="font-mono2 inline-block rounded border px-1.5 py-0.5 text-xs"
      style={{
        borderColor: accent ? "var(--accent-dim)" : "var(--border)",
        color: accent ? "var(--accent)" : "var(--dim)",
        background: "var(--surface2)",
      }}
    >
      {children}
    </span>
  );
}

export function ScoreDots({ label, value }: { label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span style={{ color: "var(--dim)" }}>{label}</span>
      <span className="font-mono2 font-bold" style={{ color: "var(--accent)" }}>
        {value}/5
      </span>
    </span>
  );
}
