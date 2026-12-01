import { useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { AnnotationMode } from "./AnnotationSurface";

const tools = [
  { mode: "point", label: "点画面批注" },
  { mode: "stroke", label: "划线标注" },
  { mode: "rectangle", label: "选区标注" },
  { mode: "frame", label: "当前帧批注" },
] as const;
export type AnnotationTool = typeof tools[number]["mode"];

function AnnotationIcon({mode}: {mode:AnnotationTool}) {
  return <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
    {mode === "point" ? <>
      <circle cx="12" cy="12" r="7.5" />
      <circle cx="12" cy="12" r="2.15" fill="currentColor" stroke="none" />
    </> : mode === "stroke" ? <path d="M3.5 17.5c3.2 0 4.1-7.4 8-6.7 2.5.4 3.1 1.8 5.3-.4L20.5 6m-5.1.4 5.1-.4-.4 5.1" />
      : mode === "rectangle" ? <rect x="4.5" y="6" width="15" height="12" rx="1.1" strokeDasharray="2.2 2.2" />
        : <>
          <path d="M8 4.5H3.5V9m12.5-4.5h4.5V9M3.5 15v4.5H8m12.5-4.5v4.5H16" />
          <rect x="7" y="8.5" width="10" height="7" rx="1.1" fill="currentColor" stroke="none" />
        </>}
  </svg>;
}

type Props = {
  disabled: boolean;
  active: AnnotationMode | null;
  trigger: RefObject<HTMLButtonElement | null>;
  onSelect: (tool: AnnotationTool) => void;
};

function annotationButtons({disabled, active, onSelect}: Props, activeRef?: Props["trigger"]) {
  return tools.map(({mode,label}) => <button key={mode} type="button" disabled={disabled}
    ref={active === mode ? activeRef : undefined}
    aria-label={label} title={label} aria-pressed={mode === "frame" ? undefined : active === mode}
    onClick={() => onSelect(mode)}><AnnotationIcon mode={mode} /></button>);
}

export function ReviewAnnotationTools({focused, ...props}: Props & {focused?: boolean}) {
  const wasInline = useRef(false);
  useLayoutEffect(() => {
    if (Boolean(focused) !== wasInline.current) props.trigger.current?.focus({preventScroll:true});
    wasInline.current = Boolean(focused);
  }, [focused, props.trigger]);
  return focused
    ? <div role="group" className="review-quick-marks" aria-label="快捷画面标注">{annotationButtons(props, props.trigger)}</div>
    : <AnnotationMenu {...props} />;
}

function AnnotationMenu({disabled, active, trigger, onSelect}: Props) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const native = typeof HTMLElement !== "undefined" && Object.hasOwn(HTMLElement.prototype, "popover");
  const invoker = native && "commandForElement" in HTMLButtonElement.prototype;
  const control = invoker ? { commandfor: id, command: "toggle-popover" }
    : native ? { popoverTarget: id } : {};

  return <div className="review-mark-tools"
    onBlur={event => {
      if (!native && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}
    onKeyDown={event => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        if (!native) { setOpen(false); trigger.current?.focus(); }
      }
    }}>
    <button type="button" ref={trigger} {...control} className="review-primary review-mark-trigger" disabled={disabled}
      aria-label="标注工具" title="标注工具" data-active={active ?? undefined} aria-controls={id} aria-expanded={open}
      onClick={!native ? () => setOpen(value => !value) : undefined}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="M12 5H5v14h14v-7M9 15l.8-3.1 7.9-7.9 2.3 2.3-7.9 7.9L9 15Z"/>
      </svg>
    </button>
    <div id={id} ref={panel} role="group" aria-label="标注方式"
      popover={native ? "auto" : undefined} hidden={!native && !open}
      className={native ? "review-mark-menu" : "review-mark-menu is-fallback"}
      onToggle={native ? event => setOpen(event.currentTarget.matches(":popover-open")) : undefined}>
      {annotationButtons({disabled, active, trigger, onSelect:mode => {
        if (native) panel.current?.hidePopover();
        else setOpen(false);
        trigger.current?.focus({ preventScroll: true });
        onSelect(mode);
      }})}
    </div>
  </div>;
}
