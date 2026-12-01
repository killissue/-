import { useId, useRef, useState, type RefObject } from "react";
import type { AnnotationMode } from "./AnnotationSurface";

const tools = [
  { mode: "point", label: "点画面批注" },
  { mode: "stroke", label: "划线标注" },
  { mode: "rectangle", label: "选区标注" },
  { mode: "frame", label: "当前帧批注" },
] as const;
export type AnnotationTool = typeof tools[number]["mode"];

export function ReviewAnnotationTools({ disabled, active, trigger, onSelect }: {
  disabled: boolean;
  active: AnnotationMode | null;
  trigger: RefObject<HTMLButtonElement | null>;
  onSelect: (tool: AnnotationTool) => void;
}) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const native = typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");
  const invoker = native && "commandForElement" in HTMLButtonElement.prototype;
  const control = invoker ? { commandfor: id, command: "toggle-popover" }
    : native ? { popoverTarget: id } : {};

  return (
    <div className="review-mark-tools"
      onBlur={event => {
        if (!native && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          if (!native) { setOpen(false); trigger.current?.focus(); }
        }
      }}>
      <button type="button" ref={trigger} {...control} className="review-primary" disabled={disabled}
        data-active={active ?? undefined} aria-controls={id} aria-expanded={open}
        onClick={!native ? () => setOpen(value => !value) : undefined}>标注工具</button>
      <div id={id} ref={panel} role="group" aria-label="标注方式"
        popover={native ? "auto" : undefined} hidden={!native && !open}
        className={native ? "review-mark-menu" : "review-mark-menu is-fallback"}
        onToggle={native ? event => setOpen(event.currentTarget.matches(":popover-open")) : undefined}>
        {tools.map(({mode,label}) => (
          <button key={mode} type="button" disabled={disabled}
            aria-pressed={mode !== "frame" ? active === mode : undefined}
            onClick={() => {
              if (native) panel.current?.hidePopover();
              else setOpen(false);
              trigger.current?.focus({ preventScroll: true });
              onSelect(mode);
            }}>{label}</button>
        ))}
      </div>
    </div>
  );
}
