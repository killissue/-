import { useId, useRef, useState } from "react";

export function ProjectPopup({ title, children, lazy = false }: { title: string; lazy?: boolean; children: React.ReactNode }) {
  const [mounted, setMounted] = useState(!lazy);
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return <>
    <button type="button" className="app-button" aria-haspopup="dialog"
      onClick={() => { setMounted(true); dialog.current?.showModal(); }}>{title}</button>
    <dialog ref={dialog} aria-labelledby={titleId} className="project-popup" closedby="any">
      <header>
        <h1 id={titleId}>{title}</h1>
        <form method="dialog"><button className="app-button" aria-label={`关闭${title}`}>关闭</button></form>
      </header>
      <div className="project-popup-body">{mounted && children}</div>
    </dialog>
  </>;
}
