// 由 App.tsx 迁出（前端拆分第 2 组，2026-11-23），逻辑未改。
import { api } from "../api";
import { copyText, downloadText, Field, GhostButton, PrimaryButton, SectionTitle, TextArea, useInvalidate } from "../app/shared";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

export function DataModule() {
  const invalidate = useInvalidate();
  const [exportJson, setExportJson] = useState("");
  const [importJson, setImportJson] = useState("");
  const [confirmImport, setConfirmImport] = useState(false);
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);
  const [includeLogs, setIncludeLogs] = useState(true);

  const exp = useMutation({
    mutationFn: async () => await api.exportAll({ include_logs: includeLogs }),
    onSuccess: (r) => {
      setExportJson(r.json);
      setCopied(false);
      setMsg("");
    },
  });
  const imp = useMutation({
    mutationFn: async () => await api.importAll({ json: importJson }),
    onSuccess: () => {
      setConfirmImport(false);
      setMsg("项目数据已按备份重建。备份包含的操作日志已合并。");
      invalidate();
    },
    onError: (e) => setMsg(`覆盖项目数据失败。${String(e)}`),
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setImportJson(await file.text());
    setConfirmImport(false);
    setMsg(`已载入文件 ${file.name}。检查后可继续确认覆盖项目数据。`);
  };

  return (
    <div>
      <SectionTitle>数据管理</SectionTitle>

      <div
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h3 className="font-display text-lg font-bold">导出项目数据备份</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          将项目、场景、制作任务、交付批次、批注和其他工作台数据导出为 JSON。成片和外部附件仅保存文件引用，迁移时请另行复制这些文件。
        </p>
        <label className="mt-3 flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            aria-label="导出时包含操作日志"
            checked={includeLogs}
            onChange={(e) => setIncludeLogs(e.target.checked)}
          />
          导出时包含操作日志
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton onClick={() => exp.mutate()} disabled={exp.isPending}>
            导出项目数据备份
          </PrimaryButton>
          {exportJson ? (
            <>
              <GhostButton onClick={() => downloadText("creative-harness-backup.json", exportJson)}>
                下载备份文件
              </GhostButton>
              <GhostButton onClick={async () => setCopied(await copyText(exportJson))}>
                {copied ? "已复制 ✓" : "复制 JSON"}
              </GhostButton>
            </>
          ) : null}
        </div>
        {exportJson ? (
          <pre
            className="font-mono2 mt-3 max-h-64 overflow-auto whitespace-pre-wrap rounded-md p-3 text-xs"
            style={{ background: "var(--surface2)" }}
          >
            {exportJson}
          </pre>
        ) : null}
      </div>

      <div
        className="mt-4 rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h3 className="font-display text-lg font-bold">从备份覆盖项目数据</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          备份会替换当前工作台的全部项目数据。备份中缺少的项目会被移除。请先导出当前数据。本机修改快照无法从 JSON 恢复。操作日志单独处理，备份日志会按时间合并到现有日志。
        </p>
        <div className="mt-3">
          <Field label="选择备份文件（.json）">
            <input
              type="file"
              accept=".json,application/json"
              aria-label="选择备份文件"
              onChange={(e) => void onFile(e.target.files?.[0])}
              className="block w-full text-sm"
            />
          </Field>
        </div>
        <div className="mt-3">
          <Field label="或直接粘贴备份 JSON">
            <TextArea
              aria-label="粘贴备份 JSON"
              rows={6}
              value={importJson}
              onChange={(e) => {
                setImportJson(e.target.value);
                setConfirmImport(false);
              }}
              placeholder='{"format":"creative-harness/export@1", ...}'
            />
          </Field>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!confirmImport ? (
            <GhostButton danger
              disabled={!importJson.trim()}
              onClick={() => setConfirmImport(true)}
            >
              从备份覆盖项目数据…
            </GhostButton>
          ) : (
            <>
              <span role="alert" className="text-sm" style={{ color: "var(--danger)" }}>
                确认用此备份覆盖当前所有项目的数据？
              </span>
              <GhostButton danger disabled={imp.isPending} onClick={() => imp.mutate()}>
                确认覆盖项目数据
              </GhostButton>
              <GhostButton onClick={() => setConfirmImport(false)}>取消</GhostButton>
            </>
          )}
        </div>
        {msg ? (
          <p role={imp.isError ? "alert" : "status"} className="mt-3 text-sm" style={{ color: "var(--accent)" }}>{msg}</p>
        ) : null}
      </div>
    </div>
  );
}
