import { ColorSchemesSection } from "./ColorSchemes";
import { EmptyNote, Field, Select } from "../app/shared";
import { SceneGuideDirectory } from "./plan/GuideAttach";
import { ProjectPlan } from "./plan/ProjectPlan";
import { usePlanProject } from "./plan/usePlanProject";
import { useEffect } from "react";

type PlanFocus = { anchor: string; nonce: number } | null;

export function PlanModule({ projectId, setProjectId, focus }: {
  projectId: number | null;
  setProjectId: (id: number, replace?: boolean) => void;
  focus?: PlanFocus;
}) {
  const { projects, projectList, project } = usePlanProject(projectId);
  useEffect(() => {
    if (projectId === null && project) setProjectId(project.id, true);
  }, [projectId, project, setProjectId]);

  return <div>
    <h2 className="sr-only">视觉规划</h2>
    {projectList.length ? <div className="mb-5 flex flex-wrap items-end gap-3">
      <div className="min-w-0 max-w-sm flex-[1_1_12rem]">
      <Field label="所属项目">
        <Select aria-label="规划所属项目" value={project?.id ?? ""}
          onChange={event => setProjectId(Number(event.target.value))}>
          {!project ? <option value="" disabled>请选择项目</option> : null}
          {projectList.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </Select>
      </Field>
      </div>
      {project && project.project_mode!=="reverse" && <ColorSchemesSection key={project.id} projectId={project.id} compact />}
    </div> : null}
    {project ? <ProjectPlan key={project.id} reverse={project.project_mode==="reverse"} activeId={project.id} focus={focus} /> : <>
      {!projects.isPending && <SceneGuideDirectory />}
      {projects.isPending ? <p role="status">正在读取项目…</p>
        : projects.isError ? <p role="alert">无法读取项目列表。</p>
        : projectId !== null ? <EmptyNote>该项目不存在或已删除，请选择一个项目。</EmptyNote>
        : <EmptyNote>先在「创作项目」里建一个项目，再为它做视觉规划。</EmptyNote>}
    </>}
  </div>;
}
