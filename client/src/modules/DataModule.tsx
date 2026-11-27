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
      setMsg("导入完成：现有数据已按备份重建。");
      invalidate();
    },
    onError: (e) => setMsg(`导入失败：${String(e)}`),
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setImportJson(await file.text());
    setConfirmImport(false);
    setMsg(`已载入文件 ${file.name}，检查无误后点「导入」。`);
  };

  return (
    <div>
      <SectionTitle>数据管理</SectionTitle>

      <div
        className="rounded-lg border p-4"
        style={{ background: "var(--surface)", borderColor: "var(--border)" }}
      >
        <h3 className="font-display text-lg font-bold">全量导出</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--dim)" }}>
          把项目、版本、场景、能力、评价、经验、执行单（含任务包快照、状态与分批交付批次）与协同批注、时刻验证收据导出为一份 JSON 备份文件；导入后执行单状态、批次与批注关联不丢。含日志时，导入会把备份日志与既有日志按时间合并追加、不覆盖。
        </p>
        <label className="mt-3 flex min-h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            aria-label="导出时包含操作日志"
            checked={includeLogs}
            onChange={(e) => setIncludeLogs(e.target.checked)}
          />
          含日志（默认开）：备份同时带上操作日志
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          <PrimaryButton onClick={() => exp.mutate()} disabled={exp.isPending}>
            生成备份 JSON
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
        <h3 className="font-display text-lg font-bold">导入备份</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--danger)" }}>
          导入会按备份重建业务数据，请先导出一份现状备份。本机修改快照不随 JSON 恢复。操作日志不在清空之列：备份中的日志会按时间合并追加到既有日志。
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
            <PrimaryButton
              disabled={!importJson.trim()}
              onClick={() => setConfirmImport(true)}
            >
              导入…
            </PrimaryButton>
          ) : (
            <>
              <span className="text-sm" style={{ color: "var(--danger)" }}>
                确认覆盖当前全部数据？
              </span>
              <PrimaryButton disabled={imp.isPending} onClick={() => imp.mutate()}>
                确认导入
              </PrimaryButton>
              <GhostButton onClick={() => setConfirmImport(false)}>取消</GhostButton>
            </>
          )}
        </div>
        {msg ? (
          <p className="mt-3 text-sm" style={{ color: "var(--accent)" }}>{msg}</p>
        ) : null}
      </div>
    </div>
  );
}
