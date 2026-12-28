import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { localCreativeOptions, type CreativeContext, type CreativeOption, type CreativeResult } from "../../shared/creative-suggestions";
import "./creative-suggestions.css";
import { apiFetch } from "./control-auth";

async function askForSuggestions(input: CreativeContext, signal: AbortSignal) {
  const response = await apiFetch("/api/creative-suggestions", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), signal,
  });
  const payload = await response.json() as { ok: boolean; data?: CreativeResult; error?: string };
  if (!response.ok || !payload.ok || !payload.data) throw new Error(payload.error || "在线建议暂不可用。");
  return payload.data;
}

export function CreativeSuggestions({ projectId, input, onChoose, label, checkpoint, collapsible = false }: {
  projectId: number; input: CreativeContext; onChoose: (option: CreativeOption) => boolean | void; label: string; checkpoint?: CreativeOption; collapsible?: boolean;
}) {
  const hintId = useId();
  const storageKey = `director.creative-suggestions.${projectId}.${input.kind}`;
  const [active, setActive] = useState(() => {
    try { return sessionStorage.getItem(storageKey) === "on"; } catch { return false; }
  });
  const [expanded, setExpanded] = useState(false);
  const [local, setLocal] = useState(false);
  const [choice, setChoice] = useState("");
  const ideas = useQuery({ queryKey: ["creative-suggestions", projectId, input], queryFn: ({ signal }) => askForSuggestions(input, signal),
    enabled: active && (!collapsible || expanded), staleTime: "static", gcTime: 10 * 60_000, retry: false });
  const result = active ? ideas.data : undefined;
  const suggestions = [...(checkpoint ? [checkpoint] : []), ...(result?.suggestions ?? (local ? localCreativeOptions(input) : []))];

  function toggle() {
    const next = !active;
    setActive(next);
    try { sessionStorage.setItem(storageKey, next ? "on" : "off"); } catch { /* 保留当前面板设置 */ }
  }

  const content = <>
    <div className="creative-suggestions-heading">
      {collapsible ? null : <strong>{label}</strong>}
      {!active && <button type="button" className="app-button" aria-pressed={local} onClick={() => setLocal(value => !value)}>通用提示</button>}
      <button type="button" className="app-button" aria-pressed={active} aria-describedby={hintId} onClick={toggle}>主动 AI</button>
    </div>
    <p id={hintId} className="creative-suggestions-hint">主动 AI 仅发送文字上下文给 Codex，不读取画面或声音。</p>
    {(choice || result) && <p className="creative-suggestions-hint" role="status">{choice || (result?.source === "model" ? "Codex 建议已就绪" : "通用提示")}</p>}
    {active && ideas.isFetching ? <progress aria-label="正在生成创作建议" /> : null}
    {active && ideas.isError ? <p className="creative-suggestions-hint" role="alert">{ideas.error.message} <button type="button" className="app-button" onClick={() => void ideas.refetch()}>重试</button></p> : null}
    {result?.notice ? <p className="creative-suggestions-hint">{result.notice} <button type="button" className="app-button" disabled={ideas.isFetching} onClick={() => void ideas.refetch()}>重试</button></p> : null}
    {suggestions.length > 0 && <ul>{suggestions.map(option => <li key={option.text}>
      <div><strong>{option.title}</strong><p>{option.text}</p></div>
      <button type="button" className="app-button" aria-label={`采用「${option.title}」`} onClick={() => {
        setChoice(onChoose(option) === false ? "草稿已接近字数上限，请精简后再带入。" : `已带入「${option.title}」`);
      }}>带入草稿</button>
    </li>)}</ul>}
  </>;

  if (collapsible) return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>{label}</summary>
    <div className="creative-suggestions">{content}</div>
  </details>;
  return <section className="creative-suggestions" aria-label={label}>{content}</section>;
}
