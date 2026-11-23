// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { type ReactNode } from "react";

// 渐进折叠区：默认收起；折叠头带状态徽标（badges 非空时逐个显示，空时显示「未设置」）
export function AdvancedFold({
  label,
  badges,
  open,
  onToggle,
  children,
}: {
  label: string;
  badges: string[];
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <div
      className="mt-3 rounded-md border"
      style={{ borderColor: "var(--border)", background: "var(--surface)" }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={
          badges.length > 0 ? `${label}（已设置：${badges.join("、")}）` : label
        }
        onClick={onToggle}
        className="flex w-full flex-wrap items-center gap-2 px-3 py-2 text-left"
      >
        <span className="text-sm font-semibold">
          {open ? "▾" : "▸"} {label}
        </span>
        {badges.map((b) => (
          <span
            key={b}
            className="rounded-full border px-2 py-0.5 text-xs font-semibold"
            style={{ borderColor: "var(--accent-dim)", color: "var(--accent)" }}
          >
            {b}
          </span>
        ))}
        {badges.length === 0 ? (
          <span className="text-xs" style={{ color: "var(--dim)" }}>
            未设置
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          className="border-t px-3 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
