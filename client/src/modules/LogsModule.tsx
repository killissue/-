// 由 App.tsx 迁出（前端拆分第 2 组，2026-11-23），逻辑未改。
import { api, type ApiResponse } from "../api";
import { Badge, downloadText, EmptyNote, Field, GhostButton, intOr, SectionTitle, Select, TextInput, useInvalidate } from "../app/shared";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";

export type OpLog = ApiResponse<typeof api, "listLogs">["logs"][number];

export const LOG_MODULE_LABEL: Record<string, string> = {
  reviewcase: "审查案件",
  library: "设计资料库",
  runmode: "执行模式",
  designsystem: "设计系统",
  intake: "能力沉淀",
  intent: "意图契约",
  change: "受控修改",
  project: "项目",
  version: "版本",
  scene: "场景",
  guide: "指南",
  capability: "能力",
  lesson: "经验",
  review: "评价",
  comparison: "对比",
  run: "执行单",
  annotation: "批注",
  receipt: "收据",
  recipe3d: "历史三维配方",
  colorscheme: "配色方案",
  collection: "收藏",
  taskpack: "任务包",
  data: "数据管理",
  system: "系统",
  log: "日志",
};

export const LOG_RESULT_META: Record<
  OpLog["result"],
  { label: string; tone: "ok" | "accent" | "danger" }
> = {
  success: { label: "成功", tone: "ok" },
  rejected: { label: "拒绝", tone: "accent" },
  failed: { label: "失败", tone: "danger" },
};

export function LogsModule() {
  const invalidate = useInvalidate();
  const [moduleFilter, setModuleFilter] = useState("");
  const [resultFilter, setResultFilter] = useState<"" | OpLog["result"]>("");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<number | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [capDraft, setCapDraft] = useState("");
  const [msg, setMsg] = useState("");

  const list = useQuery({
    queryKey: ["logs", moduleFilter, resultFilter, query],
    queryFn: () =>
      api.listLogs({
        module: moduleFilter,
        result: resultFilter,
        query,
        limit: 200,
      }),
  });
  const logs: OpLog[] = list.data?.logs ?? [];
  const counts = list.data?.counts ?? { success: 0, rejected: 0, failed: 0 };
  const totalAll = counts.success + counts.rejected + counts.failed;
  const cap = list.data?.cap ?? 2000;

  const exp = useMutation({
    mutationFn: async () =>
      await api.exportLogs({
        module: moduleFilter,
        result: resultFilter,
        query,
      }),
    onSuccess: (r) => {
      downloadText("creative-harness-logs.json", r.json);
      setMsg(`已导出 ${r.count} 条日志（与当前筛选计数一致）`);
    },
    onError: (e) => setMsg(`导出失败：${String(e)}`),
  });
  const clear = useMutation({
    mutationFn: async () => await api.clearLogs({}),
    onSuccess: () => {
      setConfirmClear(false);
      setExpanded(null);
      setMsg("日志已清空。");
      invalidate();
    },
    onError: (e) => setMsg(`清空失败：${String(e)}`),
  });
  const saveCap = useMutation({
    mutationFn: async () =>
      await api.setLogCap({
        cap: Math.min(10000, Math.max(500, intOr(capDraft, 2000))),
      }),
    onSuccess: () => {
      setMsg("日志上限已保存，超限部分已按新上限修剪最旧条目。");
      invalidate();
    },
    onError: (e) => setMsg(`保存上限失败：${String(e)}`),
  });

  return (
    <div>
      <SectionTitle>日志</SectionTitle>
      <p className="mb-4 max-w-3xl text-sm" style={{ color: "var(--dim)" }}>
        统一操作日志（服务端记录）：所有写操作与关键动作各记一条，校验拒绝与服务端错误带原因原文入日志，方便测试阶段维护排障。只记摘要与计数，任务包全文、导入文件全文、指南全文不入日志。滚动保留上限 {cap}{" "}
        条，超限自动删最旧。
      </p>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone="ok">成功 {counts.success}</Badge>
        <Badge tone="accent">拒绝 {counts.rejected}</Badge>
        <Badge tone="danger">失败 {counts.failed}</Badge>
        <span className="text-sm" style={{ color: "var(--dim)" }}>
          共 {totalAll} 条（当前筛选 {list.data?.total ?? 0} 条）
        </span>
      </div>

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Field label="按模块筛选">
          <Select
            aria-label="按模块筛选日志"
            value={moduleFilter}
            onChange={(e) => setModuleFilter(e.target.value)}
          >
            <option value="">全部模块</option>
            {Object.entries(LOG_MODULE_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="按结果筛选">
          <Select
            aria-label="按结果筛选日志"
            value={resultFilter}
            onChange={(e) =>
              setResultFilter(e.target.value as "" | OpLog["result"])
            }
          >
            <option value="">全部结果</option>
            <option value="success">成功</option>
            <option value="rejected">拒绝</option>
            <option value="failed">失败</option>
          </Select>
        </Field>
        <Field label="关键词">
          <TextInput
            aria-label="按关键词筛选日志"
            placeholder="动作 / 对象 / 详情关键词"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </Field>
      </div>

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <GhostButton onClick={() => exp.mutate()} ariaLabel="导出日志 JSON">
          {exp.isPending ? "导出中…" : "导出日志 JSON"}
        </GhostButton>
        {!confirmClear ? (
          <GhostButton
            danger
            onClick={() => setConfirmClear(true)}
            ariaLabel="清空全部日志"
          >
            清空日志
          </GhostButton>
        ) : (
          <>
            <span className="text-sm" style={{ color: "var(--danger)" }}>
              确认清空全部 {totalAll} 条日志？此操作不可恢复。
            </span>
            <GhostButton
              danger
              onClick={() => clear.mutate()}
              ariaLabel="确认清空全部日志"
            >
              {clear.isPending ? "清空中…" : "确认清空"}
            </GhostButton>
            <GhostButton onClick={() => setConfirmClear(false)}>取消</GhostButton>
          </>
        )}
        <div className="flex items-end gap-2">
          <Field label="保留上限（500–10000）">
            <TextInput
              aria-label="日志保留上限"
              type="number"
              min={500}
              max={10000}
              placeholder={String(cap)}
              value={capDraft}
              onChange={(e) => setCapDraft(e.target.value)}
            />
          </Field>
          <GhostButton
            onClick={() => saveCap.mutate()}
            ariaLabel="保存日志保留上限"
          >
            保存上限
          </GhostButton>
        </div>
      </div>
      {msg ? (
        <p className="mb-3 text-sm" style={{ color: "var(--accent)" }}>
          {msg}
        </p>
      ) : null}

      {list.isPending ? (
        <EmptyNote>加载日志中…</EmptyNote>
      ) : logs.length === 0 ? (
        <EmptyNote>
          {totalAll === 0
            ? "还没有日志。做任意写操作（建项目、改场景、推进执行单）后这里会出现记录，被拒的操作也会带原因记下来。"
            : "当前筛选下没有日志，换个筛选条件试试。"}
        </EmptyNote>
      ) : (
        <ul className="space-y-2">
          {logs.map((l) => {
            const meta = LOG_RESULT_META[l.result];
            const isOpen = expanded === l.id;
            return (
              <li
                key={l.id}
                className="rounded-lg border p-3"
                style={{
                  background: "var(--surface)",
                  borderColor: "var(--border)",
                }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="font-mono2 text-xs"
                    style={{ color: "var(--dim)" }}
                  >
                    {new Date(l.created_at).toLocaleString()}
                  </span>
                  <Badge>{LOG_MODULE_LABEL[l.module] ?? l.module}</Badge>
                  <span className="font-semibold">{l.action}</span>
                  <Badge tone={meta.tone}>{meta.label}</Badge>
                  {l.detail ? (
                    <GhostButton
                      ariaLabel={`${isOpen ? "收起" : "展开"}日志 ${l.id} 详情`}
                      onClick={() => setExpanded(isOpen ? null : l.id)}
                    >
                      {isOpen ? "收起详情" : "详情"}
                    </GhostButton>
                  ) : null}
                </div>
                <p
                  className="mt-1.5 text-sm"
                  style={{ color: "var(--dim)" }}
                >
                  {l.target_type ? `${l.target_type}` : ""}
                  {l.target_id !== null ? ` #${l.target_id}` : ""}
                  {l.target_label ? ` · ${l.target_label}` : ""}
                </p>
                {isOpen && l.detail ? (
                  <p
                    className="mt-2 whitespace-pre-wrap rounded-md p-3 text-sm"
                    style={{ background: "var(--surface2)" }}
                  >
                    {l.detail}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {logs.length >= 200 && (list.data?.total ?? 0) > logs.length ? (
        <p className="mt-3 text-sm" style={{ color: "var(--dim)" }}>
          当前筛选共 {list.data?.total} 条，列表只显示最近 200 条；导出 JSON
          可拿到全量。
        </p>
      ) : null}
    </div>
  );
}
