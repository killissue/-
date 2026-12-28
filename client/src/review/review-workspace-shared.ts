import type { ApiResponse } from "../api";
import { api } from "../api";
import type { AnnotationPaper } from "../../../shared/annotation-paper";
import type { MotionReference } from "../../../shared/design-sketch";
import type { DirectorReferencePointer } from "../../../shared/director-reference";
import type { ReviewAudioAnchor } from "../../../shared/review-audio";

export type Run = ApiResponse<typeof api, "listRuns">["runs"][number];
export type Annotation = ApiResponse<typeof api, "listAnnotations">["annotations"][number];
export type Anchor = NonNullable<Annotation["anchor"]>;
export type Draft = {
  assetKey: string | null;
  batchId: string | null;
  label: string;
  address: string;
  frame: number;
  anchor: Anchor | null;
  audioAnchor?: ReviewAudioAnchor;
  motion?: MotionReference;
  paper?: AnnotationPaper;
  director?: DirectorReferencePointer | null;
};
export const KIND = { problem: "问题", change: "修改", keep: "保留" } as const;
export const shapeLabels = { stroke: "划线", rectangle: "选区" } as const;
export const dateText = (value: string) =>
  new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(value));

export type StudioTool = "plan" | "design" | "sketch" | "evaluation" | "compare" | "capabilities" | "settings" | "receipts";
