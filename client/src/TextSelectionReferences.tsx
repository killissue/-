import { useState } from "react";
import { GuideFavorite, matchesGuide, useGuideIndex } from "./modules/plan/GuideAttach";
import { useLibraryFavorites } from "./library-favorites";
import type { AnnotationDesignResource } from "../../shared/annotation-resources";
import type { TextReferenceInput, TextReferences } from "../../shared/text-review";
import { DesignResourcePicker, DesignResourceReferences } from "./DesignResourceReferences";
import { SkillPicker } from "./SkillPicker";

export type ReferenceChoices = { guides: string[]; skills: string[]; resources: AnnotationDesignResource[] };

export function referenceChoices(references?: TextReferences): ReferenceChoices {
  return { guides: references?.guides?.map(guide=>guide.id) ?? [], skills: references?.skills.map(skill => skill.slug) ?? [], resources: references?.design_resources ?? [] };
}

export function referenceInput(choices: ReferenceChoices): TextReferenceInput {
  return { guide_ids: choices.guides, skill_slugs: choices.skills, design_resource_ids: choices.resources.map(resource => resource.id) };
}

export function TextSelectionReferenceFields({ value, onChange }: {
  value: ReferenceChoices; onChange: (value: ReferenceChoices) => void;
}) {
  const [query, setQuery] = useState("");
  const index = useGuideIndex();
  const favorites = useLibraryFavorites();
  const guides = index.data?.guides ?? [];
  const keyword = query.trim().toLowerCase();
  const shown = guides.filter(g => !value.guides.includes(g.id) &&
    (keyword ? matchesGuide(g, keyword) : favorites.guides[g.id]?.favorite)).slice(0, 12);
  return <>
    <details className="script-reference-guides" open>
      <summary>参考指南</summary>
      <p>只用于当前选段；不改变整场的参考。</p>
      {value.guides.map(id=><button type="button" className="app-button" key={id}
        onClick={()=>onChange({...value,guides:value.guides.filter(guide=>guide!==id)})}>
        {guides.find(guide=>guide.id===id)?.title ?? id} · 移除
      </button>)}
      <label>搜索指南 <input aria-label="搜索选段参考指南" value={query} onChange={e=>setQuery(e.currentTarget.value)} /></label>
      {index.error && <p role="alert">指南读取失败。</p>}
      {keyword && !shown.length && index.isSuccess && <p>没有匹配的可选指南。</p>}
      {shown.map(guide => <span className="inline-flex items-center gap-1" key={guide.id}>
        <button type="button" className="app-button" disabled={value.guides.length >= 16}
          onClick={() => onChange({ ...value, guides: [...value.guides, guide.id] })}>{guide.title}</button>
        <GuideFavorite guide={guide} stats={favorites} />
      </span>)}
    </details>
    <SkillPicker selected={value.skills} label="关联 Skill" description="在整稿要求确定后，应用本段关联的 Skill。"
      onAdd={slug => onChange({ ...value, skills: [...value.skills, slug] })}
      onRemove={slug => onChange({ ...value, skills: value.skills.filter(item => item !== slug) })} />
    <DesignResourcePicker resources={value.resources} label="关联设计资源"
      onChange={resources => onChange({ ...value, resources })} />
  </>;
}

export function TextSelectionReferenceList({ references }: { references: TextReferences }) {
  return <>
    {references.guides?.length ? <p>选段参考指南 · {references.guides.map(guide=><a key={guide.id}
      href={`/guides/${guide.id.split("/").map(encodeURIComponent).join("/")}.md`} target="_blank" rel="noreferrer">{guide.title} </a>)}</p> : null}
    {references.skills.length ? <p className="text-editor-linked-skills">关联 Skill · {references.skills.map(skill => skill.name).join("、")}</p> : null}
    <DesignResourceReferences resources={references.design_resources} audition />
  </>;
}
