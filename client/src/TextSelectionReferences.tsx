import type { AnnotationDesignResource } from "../../shared/annotation-resources";
import type { TextReferenceInput, TextReferences } from "../../shared/text-review";
import { DesignResourcePicker, DesignResourceReferences } from "./DesignResourceReferences";
import { SkillPicker } from "./SkillPicker";

export type ReferenceChoices = { skills: string[]; resources: AnnotationDesignResource[] };

export function referenceChoices(references?: TextReferences): ReferenceChoices {
  return { skills: references?.skills.map(skill => skill.slug) ?? [], resources: references?.design_resources ?? [] };
}

export function referenceInput(choices: ReferenceChoices): TextReferenceInput {
  return { skill_slugs: choices.skills, design_resource_ids: choices.resources.map(resource => resource.id) };
}

export function TextSelectionReferenceFields({ value, onChange }: {
  value: ReferenceChoices; onChange: (value: ReferenceChoices) => void;
}) {
  return <>
    <SkillPicker selected={value.skills} label="关联 Skill" description="从「能力与资料」选择本段要参考的 Skill。"
      onAdd={slug => onChange({ ...value, skills: [...value.skills, slug] })}
      onRemove={slug => onChange({ ...value, skills: value.skills.filter(item => item !== slug) })} />
    <DesignResourcePicker resources={value.resources} label="关联设计资源"
      onChange={resources => onChange({ ...value, resources })} />
  </>;
}

export function TextSelectionReferenceList({ references }: { references: TextReferences }) {
  return <>
    {references.skills.length ? <p className="text-editor-linked-skills">关联 Skill · {references.skills.map(skill => skill.name).join("、")}</p> : null}
    <DesignResourceReferences resources={references.design_resources} />
  </>;
}
