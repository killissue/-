import { useQuery } from "@tanstack/react-query";
import { api } from "../../api";
import type { Project } from "../../app/shared";

export function usePlanProject(projectId: number | null) {
  const projects = useQuery({
    queryKey: ["projects"],
    queryFn: () => api.listProjects({}),
  });
  const projectList: Project[] = projects.data?.projects ?? [];
  const project = projectId === null ? projectList[0] : projectList.find(item => item.id === projectId);
  return { projects, projectList, project };
}
