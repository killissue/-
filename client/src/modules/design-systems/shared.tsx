// 设计系统管理界面的共用小件：标签、徽标、文件读取。
import { Badge } from "../../app/shared";

export const ORIGIN_LABEL: Record<string, string> = { vendored: "上游", core: "核心", user: "自建", fork: "派生" };
export const KIND_LABEL: Record<string, string> = {
  skill: "技能", tool: "工具", template: "模板", algorithm: "算法", dataset: "数据", guide: "指南", recipe: "配方", lesson: "经验", standard: "判断标准", style: "影片风格",
};
export const STATUS_LABEL: Record<string, string> = { candidate: "未验证", verified: "有验收证据", deprecated: "已废弃" };
export const UNIT_ORIGIN_LABEL: Record<string, string> = { manifest: "单元文件", catalog: "资料目录", capability: "能力表" };

export function StatusBadge({ status, ready }: { status: string; ready?: boolean }) {
  return <>
    <Badge tone={status === "verified" ? "ok" : status === "deprecated" ? "danger" : "dim"}>{STATUS_LABEL[status] ?? status}</Badge>
    {ready ? <Badge tone="accent">生产就绪</Badge> : null}
  </>;
}

export function readFileBase64(file: File): Promise<string> {
  return new Promise((done, fail) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => fail(reader.error ?? new Error("读取文件失败"));
    reader.readAsDataURL(file);
  });
}

export async function filesFrom(list: FileList | null, folder: string) {
  const prefix = folder.trim().replace(/^[\\/]+|[\\/]+$/g, "");
  return Promise.all(Array.from(list ?? []).map(async file => ({ path: prefix ? `${prefix}/${file.name}` : file.name, data_base64: await readFileBase64(file) })));
}

export function bumpPatch(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  return match ? `${match[1]}.${match[2]}.${Number(match[3]) + 1}` : "0.1.0";
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
