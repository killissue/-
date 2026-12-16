// 由 App.tsx 迁出（前端拆分第 3 组，2026-11-23），逻辑未改。
import { api } from "../../api";
import { Badge, Chip, copyText, EmptyNote, Field, fmtDate, GhostButton, PrimaryButton, type Receipt, RECEIPT_BY_LABEL, RECEIPT_VERIFIED_LABEL, type Recipe3d, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

// 三维配方（67js.scene）已验证模板：67js 官方文档原例（box 几何 + 蓝材质 + group/mesh 两节点），本机 MCP 实测 scene_create 成功
export const RECIPE3D_TEMPLATE = JSON.stringify(
  {
    format: "67js.scene",
    schemaVersion: 1,
    geometries: [{ id: "cube", type: "box", bevel: 0 }],
    materials: [{ id: "blue", color: [0.1, 0.3, 0.8] }],
    nodes: [
      { id: "group", label: "Assembly" },
      { id: "mesh", parent: "group", geometry: "cube", material: "blue" },
    ],
  },
  null,
  2,
);

// 单张三维配方卡：计数与校验状态、全文查看/复制、关联的执行记录（收据）、导入执行证据
export function Recipe3dCard({
  r,
  receipts,
  onEdit,
}: {
  r: Recipe3d;
  receipts: Receipt[];
  onEdit: (r: Recipe3d) => void;
}) {
  const invalidate = useInvalidate();
  const [copied, setCopied] = useState(false);
  const [showJson, setShowJson] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [err, setErr] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [evidenceText, setEvidenceText] = useState("");
  const [evidenceHash, setEvidenceHash] = useState("");
  const [importErr, setImportErr] = useState("");
  const [importOk, setImportOk] = useState(false);
  const [importDrift, setImportDrift] = useState(false);

  const del = useMutation({
    mutationFn: async (id: number) => await api.deleteRecipe3d({ id }),
    onSuccess: () => invalidate(),
    onError: (e) => setErr(String(e)),
  });
  const importEvidence = useMutation({
    mutationFn: async () =>
      await api.importRecipeEvidence({
        recipe_id: r.id,
        evidence_json: evidenceText,
        ...(evidenceHash.trim() ? { recipe_hash: evidenceHash.trim() } : {}),
      }),
    onSuccess: (res) => {
      setImportErr("");
      setImportOk(true);
      setImportDrift(res.drift);
      setEvidenceText("");
      setEvidenceHash("");
      invalidate();
    },
    onError: (e) => {
      setImportOk(false);
      setImportErr(String(e));
    },
  });

  return (
    <div
      className="rounded-lg border p-4"
      style={{ background: "var(--surface)", borderColor: "var(--border)" }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-display text-lg font-bold">
          {r.title}
          <span className="font-mono2 ml-3 text-xs font-normal" style={{ color: "var(--dim)" }}>
            #{r.id}
          </span>
        </p>
        <div className="flex gap-2">
          <GhostButton
            onClick={async () => {
              const ok = await copyText(JSON.stringify(r.recipe, null, 2));
              setCopied(ok);
            }}
          >
            {copied ? "已复制 ✓" : "复制 JSON"}
          </GhostButton>
          <GhostButton onClick={() => setShowJson(!showJson)}>
            {showJson ? "收起 JSON" : "查看 JSON"}
          </GhostButton>
          <GhostButton onClick={() => onEdit(r)}>编辑</GhostButton>
          {confirmDelete ? (
            <GhostButton danger onClick={() => del.mutate(r.id)}>
              确认删除？
            </GhostButton>
          ) : (
            <GhostButton danger onClick={() => setConfirmDelete(true)}>
              删除
            </GhostButton>
          )}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {r.valid ? (
          <Badge tone="ok">✓ 校验通过</Badge>
        ) : (
          <Badge tone="danger">校验未通过</Badge>
        )}
        <Chip>几何 {r.counts.geometries}</Chip>
        <Chip>材质 {r.counts.materials}</Chip>
        <Chip>节点 {r.counts.nodes}</Chip>
        <Chip>format 67js.scene</Chip>
        <Chip>哈希 {r.content_hash.slice(0, 8)}</Chip>
        <Chip accent>执行记录 {receipts.length} 条</Chip>
        <span className="text-xs" style={{ color: "var(--dim)" }}>
          更新于 {fmtDate(r.updated_at)}
        </span>
      </div>
      {r.warnings.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm" style={{ color: "var(--accent)" }}>
          {r.warnings.map((w, i) => (
            <li key={i}>⚠ {w}</li>
          ))}
        </ul>
      ) : null}
      {r.errors.length > 0 ? (
        <ul className="mt-2 space-y-1 text-sm" style={{ color: "var(--danger)" }}>
          {r.errors.map((w, i) => (
            <li key={i}>{w}</li>
          ))}
        </ul>
      ) : null}
      {err ? (
        <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
      ) : null}
      {showJson ? (
        <pre
          className="font-mono2 mt-3 max-h-72 overflow-auto whitespace-pre-wrap rounded-md border p-3 text-xs"
          style={{ background: "var(--surface2)", borderColor: "var(--border)" }}
        >
          {JSON.stringify(r.recipe, null, 2)}
        </pre>
      ) : null}

      {/* 执行记录：关联到本配方的画面时刻验证记录 */}
      <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--border)" }}>
        <p className="text-sm font-semibold">执行记录</p>
        {receipts.length === 0 ? (
          <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
            还没有关联到这条配方的执行记录。用下方「导入执行证据」把一次真实执行的产物回填进来，或在「执行与审片」模块保存验证记录时关联本配方。
          </p>
        ) : (
          <ul className="mt-2 space-y-2">
            {receipts.map((rc) => (
              <li key={rc.id} className="flex flex-wrap items-baseline gap-2 text-sm">
                <Badge
                  tone={
                    rc.verified === "passed"
                      ? "ok"
                      : rc.verified === "failed"
                        ? "danger"
                        : "dim"
                  }
                >
                  {RECEIPT_VERIFIED_LABEL[rc.verified]}
                </Badge>
                {rc.drift ? <Badge tone="danger">漂移 · 证据基于旧版配方</Badge> : null}
                <span>{rc.executor_text || RECEIPT_BY_LABEL[rc.executed_by]}</span>
                <span className="text-xs" style={{ color: "var(--dim)" }}>
                  {fmtDate(rc.created_at)}
                </span>
                {rc.tool_chain ? (
                  <span className="font-mono2 min-w-0 text-xs" style={{ color: "var(--dim)" }}>
                    工具链：{rc.tool_chain}
                  </span>
                ) : null}
                {rc.note ? <span className="min-w-0">{rc.note}</span> : null}
                {rc.outputs.length > 0 ? (
                  <span className="font-mono2 w-full text-xs" style={{ color: "var(--dim)" }}>
                    产物：{rc.outputs.map((o) => `${o.label} → ${o.ref}`).join("；")}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        )}

        {/* 导入执行证据：粘贴 {executor, toolChain, outputs, verified, note}，服务端逐项校验后生成关联收据 */}
        <div className="mt-3">
          {importOpen ? (
            <div
              className="rounded-md border p-3"
              style={{ borderColor: "var(--border)", background: "var(--surface2)" }}
            >
              <Field
                label="执行证据 JSON"
                hint='格式：{ "executor": "…", "toolChain": "…", "outputs": [{ "label": "…", "ref": "…" }], "verified": true, "note": "…" }——executor 与 toolChain 必填非空、outputs 至少 1 条且 label/ref 齐全、verified 必须为布尔值，缺哪项服务端会点名拒绝'
              >
                <TextArea
                  aria-label={`配方${r.id}执行证据 JSON`}
                  rows={7}
                  className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
                  placeholder={'{\n  "executor": "Codex（本地执行）",\n  "toolChain": "scene_create → scene_review → scene_render_submit",\n  "outputs": [{ "label": "审核网格图", "ref": "viz3d-run/e2e/review.png" }],\n  "verified": true,\n  "note": "三视图与标签正确"\n}'}
                  value={evidenceText}
                  onChange={(e) => setEvidenceText(e.target.value)}
                />
              </Field>
              <Field
                label="执行时配方哈希（可选）"
                hint={`填执行这批证据时所依据的配方 content_hash（当前配方为 ${r.content_hash.slice(0, 8)}…）：与当前哈希不一致时，生成的收据会带「漂移」标记，提示证据基于旧版配方；留空则不做漂移比对`}
              >
                <input
                  aria-label={`配方${r.id}执行时哈希`}
                  className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
                  style={{ background: "var(--surface)", borderColor: "var(--border)" }}
                  placeholder={r.content_hash}
                  value={evidenceHash}
                  onChange={(e) => setEvidenceHash(e.target.value)}
                />
              </Field>
              {importErr ? (
                <p className="mt-2 whitespace-pre-wrap text-sm" style={{ color: "var(--danger)" }}>
                  {importErr}
                </p>
              ) : null}
              {importOk ? (
                <p className="mt-2 text-sm" style={{ color: "var(--ok)" }}>
                  已导入：生成了一条关联本配方的画面时刻验证记录，见上方执行记录。
                  {importDrift
                    ? "注意：传入的执行时哈希与配方当前哈希不一致，这条收据已带「漂移」标记。"
                    : ""}
                </p>
              ) : null}
              <div className="mt-3 flex gap-2">
                <PrimaryButton
                  disabled={!evidenceText.trim() || importEvidence.isPending}
                  onClick={() => importEvidence.mutate()}
                >
                  导入并生成收据
                </PrimaryButton>
                <GhostButton onClick={() => setImportOpen(false)}>收起</GhostButton>
              </div>
            </div>
          ) : (
            <GhostButton
              onClick={() => {
                setImportOpen(true);
                setImportOk(false);
                setImportErr("");
              }}
            >
              ＋ 导入执行证据
            </GhostButton>
          )}
        </div>
      </div>
    </div>
  );
}

// 视觉规划区内的「三维配方」分区（按当前项目切换）：配方全文存 Forma，保存时服务端按 67js.scene 契约校验
export function Recipes3dSection({ projectId }: { projectId: number }) {
  const invalidate = useInvalidate();
  const list = useQuery({
    queryKey: ["recipes3d", projectId],
    queryFn: () => api.listRecipes3d({ project_id: projectId }),
  });
  const recipes: Recipe3d[] = list.data?.recipes ?? [];
  const receiptsQ = useQuery({
    queryKey: ["receipts", projectId],
    queryFn: () => api.listReceipts({ project_id: projectId }),
  });
  const allReceipts: Receipt[] = receiptsQ.data?.receipts ?? [];
  const [editing, setEditing] = useState<number | "new" | null>(null);
  const [title, setTitle] = useState("");
  const [jsonText, setJsonText] = useState("");
  const [err, setErr] = useState("");

  const upsert = useMutation({
    mutationFn: async () =>
      await api.upsertRecipe3d({
        id: typeof editing === "number" ? editing : undefined,
        project_id: projectId,
        title: title.trim(),
        recipe_json: jsonText,
      }),
    onSuccess: () => {
      setEditing(null);
      setErr("");
      invalidate();
    },
    onError: (e) => setErr(String(e)),
  });

  const startNew = (withTemplate: boolean) => {
    setEditing("new");
    setTitle("");
    setJsonText(withTemplate ? RECIPE3D_TEMPLATE : "");
    setErr("");
  };
  const startEdit = (r: Recipe3d) => {
    setEditing(r.id);
    setTitle(r.title);
    setJsonText(JSON.stringify(r.recipe, null, 2));
    setErr("");
  };

  return (
    <div id="plan-recipes3d" className="mt-10">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-xl font-bold">三维配方（67js）</h3>
        <div className="flex gap-2">
          <GhostButton onClick={() => startNew(true)}>＋ 载入立方体模板新建</GhostButton>
          <GhostButton onClick={() => startNew(false)}>＋ 空白新建</GhostButton>
        </div>
      </div>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        项目级 67js.scene 配方：三张以 id 互相引用的表（geometries / materials / nodes）。
        保存时服务端按契约校验——format 必须为 67js.scene、schemaVersion 必须为 1、表内 id 唯一、
        节点的 parent / geometry / material 引用必须存在，不合格会被拒绝并逐条列出问题；
        顶层未知字段只警告不拦截。任务包只带配方的 id、三表计数与关联收据数（receiptCount），执行者按 id 取全文，
        经已接通的 67js MCP（scene_create → scene_look / scene_review → scene_render_submit）执行。
        执行完成后把产物证据粘回配方卡的「导入执行证据」，会生成一条关联本配方的画面时刻验证记录，出现在卡下「执行记录」里。
      </p>

      {err && editing === null ? (
        <p className="mb-3 text-sm" style={{ color: "var(--danger)" }}>{err}</p>
      ) : null}

      <div className="space-y-3">
        {recipes.map((r) => (
          <Recipe3dCard
            key={r.id}
            r={r}
            receipts={allReceipts.filter((rc) => rc.recipe_id === r.id)}
            onEdit={startEdit}
          />
        ))}
        {recipes.length === 0 && list.isSuccess ? (
          <EmptyNote>
            这个项目还没有三维配方。点「载入立方体模板新建」从已验证的文档原例开始，或空白粘贴一份 67js.scene JSON。
          </EmptyNote>
        ) : null}
      </div>

      {editing !== null ? (
        <div
          className="mt-4 rounded-lg border p-4"
          style={{ background: "var(--surface)", borderColor: "var(--border)" }}
        >
          <p className="font-display text-lg font-bold">
            {editing === "new" ? "新增三维配方" : "编辑三维配方"}
          </p>
          <div className="mt-3 max-w-xl">
            <Field label="配方标题（必填）">
              <TextInput
                aria-label="三维配方标题"
                placeholder="如：开场立方体场景"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-3">
            <Field label="配方 JSON（67js.scene）" hint="保存时服务端逐条校验，问题会列在下方">
              <TextArea
                aria-label="三维配方 JSON"
                rows={14}
                className="font-mono2 w-full rounded-md border px-3 py-2 text-sm"
                placeholder={'{\n  "format": "67js.scene",\n  "schemaVersion": 1,\n  "geometries": [],\n  "materials": [],\n  "nodes": []\n}'}
                value={jsonText}
                onChange={(e) => setJsonText(e.target.value)}
              />
            </Field>
          </div>
          <div className="mt-2 flex gap-2">
            <GhostButton onClick={() => setJsonText(RECIPE3D_TEMPLATE)}>
              载入立方体模板
            </GhostButton>
          </div>
          {err ? (
            <p className="mt-3 whitespace-pre-wrap text-sm" style={{ color: "var(--danger)" }}>
              {err}
            </p>
          ) : null}
          <div className="mt-4 flex gap-2">
            <PrimaryButton
              disabled={!title.trim() || !jsonText.trim() || upsert.isPending}
              onClick={() => upsert.mutate()}
            >
              保存配方
            </PrimaryButton>
            <GhostButton onClick={() => setEditing(null)}>取消</GhostButton>
          </div>
        </div>
      ) : null}
    </div>
  );
}
