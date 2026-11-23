// 吸纳新单元或修改单元：清单用 JSON 编辑（与 unit.json 外壳一致，不含 schema / status / production_ready / status_history），可附带文件。
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "../../api";
import { GhostButton, PrimaryButton, TextArea, TextInput, useInvalidate } from "../../app/shared";
import { errorText, filesFrom } from "./shared";

type Draft = Parameters<typeof api.intakeUnit>[0]["unit"];
const TEMPLATE = {
  id: "templates/my-template", kind: "template", name: "我的模板", version: "0.1.0", description: "",
  source: { origin: "自制", url: "", license: "自制", attribution: "" },
  tags: [], triggers: [], checks: [], relations: { uses: [], conflicts: [], supersedes: [] },
};

export function UnitEditor({ systemId, existing, onDone }: {
  systemId: string;
  existing?: { manifest: Record<string, unknown>; content_hash: string; nextVersion: string };
  onDone: (id: string) => void;
}) {
  const invalidate = useInvalidate();
  const initial = (() => {
    if (!existing) return TEMPLATE;
    const draft: Record<string, unknown> = { ...existing.manifest, version: existing.nextVersion };
    for (const key of ["schema", "status", "production_ready", "status_history"]) delete draft[key];
    return draft;
  })();
  const [text, setText] = useState(() => JSON.stringify(initial, null, 2));
  const [reason, setReason] = useState("");
  const [folder, setFolder] = useState("");
  const [files, setFiles] = useState<{ path: string; data_base64: string }[]>([]);
  const [err, setErr] = useState("");
  const save = useMutation({
    mutationFn: async () => {
      let unit: Draft;
      try { unit = JSON.parse(text) as Draft; } catch { throw new Error("清单不是合法的 JSON"); }
      return existing
        ? await api.updateUnit({ system_id: systemId, expected_hash: existing.content_hash, unit, files, reason: reason.trim() })
        : await api.intakeUnit({ system_id: systemId, unit, files, reason: reason.trim() });
    },
    onSuccess: result => { invalidate(); onDone(result.id); },
    onError: error => setErr(errorText(error)),
  });
  return (
    <div className="design-admin-form">
      <p className="text-xs" style={{ color: "var(--dim)" }}>
        {existing ? "修改后版本号必须提高；已验证的单元内容一改就退回未验证，旧版本自动存为历史版本。" : "新单元一律是未验证。必须写明许可（自制内容写「自制」）和来源或署名；io、runtime.entry 引用的文件要一起上传。"}
      </p>
      <label className="text-xs">单元清单（JSON）
        <TextArea rows={16} value={text} spellCheck={false} onChange={event => setText(event.target.value)} />
      </label>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <TextInput aria-label="上传到子目录" placeholder="上传到子目录（可选，如 schemas）" value={folder} onChange={event => setFolder(event.target.value)} />
        <input type="file" multiple aria-label="附带文件" onChange={event => { void filesFrom(event.target.files, folder).then(setFiles).catch(error => setErr(errorText(error))); }} />
        {files.length ? <span>{files.map(file => file.path).join("、")}</span> : null}
      </div>
      <TextInput aria-label="原因" placeholder={existing ? "修改原因（必填）" : "吸纳原因（可选）"} value={reason} maxLength={1000} onChange={event => setReason(event.target.value)} />
      {err ? <p role="alert" className="text-xs">{err}</p> : null}
      <div className="flex flex-wrap gap-2">
        <PrimaryButton disabled={save.isPending || (Boolean(existing) && !reason.trim())} onClick={() => { setErr(""); save.mutate(); }}>
          {save.isPending ? "正在保存…" : existing ? "保存新版本" : "吸纳入库"}
        </PrimaryButton>
        <GhostButton onClick={() => onDone("")}>取消</GhostButton>
      </div>
    </div>
  );
}
