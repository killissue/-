import { useId, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { builtInSkillKind, registeredSkillKind, manuscriptSkill } from "../../shared/skill-kind";
import { api } from "./api";
import { favoriteFirst } from "../../shared/library-ranking.mjs";
import { useCapabilityUsage, useLibraryFavorites } from "./library-favorites";
import "./skill-picker.css";

export function SkillPicker({ selected, onAdd, onRemove, description, maximum, label = "追加 Skill" }: {
  selected: string[]; onAdd: (slug: string) => void; onRemove: (slug: string) => void;
  description: string; maximum?: number; label?: string;
}) {
  const field = useId();
  const [open, setOpen] = useState(false);
  const [next, setNext] = useState("");
  const catalog = useQuery({ queryKey: ["capabilities", ""], queryFn: () => api.listCapabilities({}), enabled: open || selected.length > 0 });
  const options = catalog.data?.capabilities.filter(item => manuscriptSkill(item) && item.slug.length <= 256) ?? [];
  const favorites = useLibraryFavorites(open);
  const { compare } = useCapabilityUsage(open);
  const isFavorite = (item: { id: number }) => favorites.capabilities.has(item.id);
  const available = favoriteFirst(options.filter(item => !selected.includes(item.slug)), isFavorite, compare);
  const atLimit = maximum !== undefined && selected.length >= maximum;
  const canAdd = !atLimit && available.some(item => item.slug === next);

  return <details className="skill-picker" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{label}{selected.length ? ` · ${selected.length}` : ""}</summary>
    <div className="skill-picker-fields">
      <p className="skill-picker-hint">{description}</p>
      {selected.length ? <ul className="skill-picker-list" aria-label="已追加的 Skill">
        {selected.map(slug => {
          const name = options.find(item => item.slug === slug)?.name ?? slug;
          return <li key={slug}><span>{name}</span><button type="button" className="app-button" aria-label={`移除 ${name}`}
            onClick={() => onRemove(slug)}>移除</button></li>;
        })}
      </ul> : null}
      {catalog.isError ? <p role="alert">Skill 列表读取失败。 <button type="button" className="app-button" onClick={() => void catalog.refetch()}>重试</button></p>
        : catalog.isPending ? <p className="skill-picker-hint">正在读取 Skill…</p>
        : atLimit ? <p className="skill-picker-hint">最多追加 {maximum} 项 Skill。</p>
        : available.length ? <div>
          <label htmlFor={field}>已登记 Skill</label>
          <div className="skill-picker-row">
            <select id={field} value={next} onChange={event => setNext(event.target.value)}>
              <option value="">选择 Skill</option>
              {available.map(item => <option key={item.slug} value={item.slug}>{isFavorite(item) ? "★ " : ""}{item.name}{item.kind === builtInSkillKind ? " · 内置" : registeredSkillKind(item.kind) === "skill-pack" ? " · Skill 包" : ""}</option>)}
            </select>
            <button type="button" className="app-button" disabled={!canAdd} onClick={() => {
              onAdd(next);setNext("");
            }}>追加</button>
          </div>
        </div> : !options.length ? <p className="skill-picker-hint">请先在<a href="/?module=capabilities">能力与资料</a>的「Skill」页登记。</p> : null}
    </div>
  </details>;
}
