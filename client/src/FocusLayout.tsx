import { useId, useState, type ReactNode } from "react";
import "./focus-layout.css";

export function FocusLayoutToggle({ label, active, onToggle }: { label: string; active: boolean; onToggle: () => void }) {
  return <button type="button" className="app-button focus-layout-toggle" aria-label={label}
    aria-pressed={active} onClick={onToggle}>{active ? "退出专注" : "专注"}</button>;
}

// Keep controls mounted when collapsed so a layout toggle does not reset their local state.
export function FocusExtras({ active, label = "更多", children }: { active: boolean; label?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return <div className="focus-extras" data-active={active}>
    {active ? <button className="app-button" type="button" aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(value => !value)}>{label}</button> : null}
    <div id={id} className="focus-extras-content" hidden={active && !open}>{children}</div>
  </div>;
}
