import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { api, type ApiRequest } from "../../api";
import { GhostButton, Select } from "../../app/shared";
import { sceneResourceRoles, type SceneResource } from "../../../../shared/scene-resources";

const kindLabels = { skill: "Skill", capability: "能力", asset: "素材" };
const statusLabels = { verified: "已验证", connected: "工具已接通", candidate: "待验证" };

export function useSceneResources(projectId: number, hasScenes: boolean) {
  const [workflowKey, setWorkflowKey] = useState("");
  const directory = useQuery({
    queryKey: ["scenes", projectId, "resource-plans"],
    queryFn: () => api.listSceneResourcePlans({ project_id: projectId }),
  });
  type Operation = ApiRequest<typeof api, "updateSceneResourcePlan">["operation"];
  const update = useMutation({
    mutationFn: (operation: Operation) => api.updateSceneResourcePlan({ project_id: projectId, operation }),
    onSuccess: (_, operation) => { if (operation.kind === "release_workflow") setWorkflowKey(""); },
  });
  const workflowActive = directory.data?.workflow;
  const busy = update.isPending;
  const isScan = update.variables?.kind === "scan";
  const message = !update.isSuccess ? ""
      : isScan ? `已扫描 ${update.data.processed} 个场景，选用 ${update.data.selected} 项资源。`
        : update.variables.kind === "workflow" ? "已指定完整工作流。"
          : update.variables.kind === "release_workflow" ? "已解除完整工作流。"
            : update.variables.kind === "dismiss" ? "已撤销，下次扫描会跳过此项。"
              : update.variables.kind === "restore" ? "该资源已重新参与匹配。"
                : "已保存场景选用。";

  const controls = <div className="scene-resource-controls">
    <div className="scene-resource-actions">
      {!workflowActive && <GhostButton disabled={busy || directory.isPending || directory.isError || !hasScenes}
        onClick={() => update.mutate({ kind: "scan" })}>AI 为全片配资源</GhostButton>}
      {!!directory.data?.workflow_options.length && !workflowActive && <>
        <Select aria-label="选择完整工作流" value={workflowKey} disabled={busy} onChange={event => setWorkflowKey(event.target.value)}>
          <option value="">选择完整工作流</option>
          {directory.data.workflow_options.map(item => <option key={item.key} value={item.key}>{item.title}</option>)}
        </Select>
        <GhostButton disabled={busy || !workflowKey} onClick={() => update.mutate({ kind: "workflow", key: workflowKey })}>使用整套工作流</GhostButton>
      </>}
      {workflowActive && <>
        <p><strong>{workflowActive.title}</strong> · 完整工作流 · 已暂停场景自动选用</p>
        <GhostButton disabled={busy} onClick={() => update.mutate({ kind: "release_workflow" })}>解除整套工作流</GhostButton>
      </>}
    </div>
    <p role="status" className="scene-card-hint">{message}</p>
    {directory.isError && <p role="alert">读取场景资源失败。{directory.error.message}</p>}
    {update.isError && <p role="alert">{update.error.message}</p>}
  </div>;

  function scenePanel(sceneId: number) {
    if (workflowActive || directory.isError || directory.isPending) return null;
    const plan = directory.data?.plans.find(item => item.scene_id === sceneId);
    const showAlternatives = Boolean(plan?.candidates.length || plan?.dismissed.length);
    return <section className="scene-resource-panel" aria-label="场景资源">
      <div className="scene-resource-actions">
        <h3>场景资源</h3>
        <GhostButton disabled={busy} onClick={() => update.mutate({ kind: "scan", scene_id: sceneId })}>AI 为本场景配资源</GhostButton>
      </div>
      {plan?.stale && <p className="scene-card-hint">场景已修改，重新匹配后再使用自动选项。</p>}
      {plan?.selected.length ? <ul className="scene-resource-list">
        {plan.selected.map(item => <ResourceLine key={item.key} item={item} label={
          item.selection === "reference" ? "试制参考" : item.selection === "locked" ? "已锁定" : "自动选用"
        }>
          {item.selection === "auto" && <GhostButton disabled={busy || plan.stale}
            ariaLabel={`锁定 ${item.title}`} onClick={() => update.mutate({ kind: "select", scene_id: sceneId, key: item.key })}>锁定</GhostButton>}
          <GhostButton ariaLabel={`撤销选用 ${item.title}`} disabled={busy} onClick={event => {
            if (event.detail === 0) event.currentTarget.closest("section")?.querySelector("button")?.focus();
            update.mutate({ kind: "dismiss", scene_id: sceneId, key: item.key });
          }}>×</GhostButton>
        </ResourceLine>)}
      </ul> : plan && !showAlternatives ? <p className="scene-card-hint">暂无适配的资源。</p> : null}
      {showAlternatives && plan && <details className="scene-resource-options">
        <summary>候选与已撤销资源 · {plan.candidates.length + plan.dismissed.length}</summary>
        <ul className="scene-resource-list">
          {plan.candidates.map(item => <ResourceLine key={item.key} item={item} label={statusLabels[item.status]}>
            <GhostButton disabled={busy || plan.stale} ariaLabel={`选用 ${item.title}`}
              onClick={() => update.mutate({ kind: "select", scene_id: sceneId, key: item.key })}>
              {item.status === "candidate" ? "用作试制参考" : "选用"}
            </GhostButton>
          </ResourceLine>)}
          {plan.dismissed.map(item => <li key={item.key} className="scene-resource-line">
            <span>{item.title} · 已撤销</span>
            <GhostButton disabled={busy} ariaLabel={`恢复匹配 ${item.title}`}
              onClick={() => update.mutate({ kind: "restore", scene_id: sceneId, key: item.key })}>恢复匹配</GhostButton>
          </li>)}
        </ul>
      </details>}
    </section>;
  }

  return { controls, scenePanel, busy };
}

function ResourceLine({ item, label, children }: { item: SceneResource; label: string; children: React.ReactNode }) {
  return <li className="scene-resource-line">
    <div className="scene-resource-identity">
      {item.thumbnail && <img src={item.thumbnail} alt="" width="48" height="36" loading="lazy" />}
      <div>
        <p>{item.guide ? <a href={item.guide} target="_blank" rel="noreferrer">{item.title}</a> : <strong>{item.title}</strong>}</p>
        <p className="scene-card-hint">{kindLabels[item.kind]} · {sceneResourceRoles[item.role]} · {label}</p>
        <details className="scene-resource-detail">
          <summary>{item.reason.length ? `匹配 ${item.reason.join("、")}` : "查看来源"}</summary>
          <p className="scene-card-hint">{item.source || item.system_id} · {item.version}</p>
          {item.component && <p className="scene-card-hint">部件文件 {item.component.file}</p>}
        </details>
      </div>
    </div>
    <div className="scene-resource-actions">{children}</div>
  </li>;
}
