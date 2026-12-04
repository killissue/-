export const processingOrder = [
  { id: "manuscript", label: "整稿", instruction: "先确立项目目标、全文结构、风格和必须保留的事实。" },
  { id: "paragraph", label: "段落", instruction: "在整稿要求内处理段落的作用、顺序和衔接。" },
  { id: "selection", label: "选段", instruction: "用选段 Skill 细化本段文字，遵守已确定的整稿要求。" },
  { id: "scene", label: "场景", instruction: "把文稿要求落实到场景、时刻、保留项与转场。" },
  { id: "run", label: "执行单", instruction: "按本轮冻结的任务包和验收项执行，规划变化另行核对。" },
  { id: "annotation", label: "批注", instruction: "按对应批次和最新要求版本回应，阻断批注必须先于该执行单结单。" },
] as const;

export type ProcessingStage = typeof processingOrder[number]["id"];
type Priority = { stage: ProcessingStage; blocking?: boolean };

export function compareProcessingPriority(left: Priority, right: Priority) {
  return Number(Boolean(right.blocking)) - Number(Boolean(left.blocking))
    || processingOrder.findIndex(item => item.id === left.stage) - processingOrder.findIndex(item => item.id === right.stage);
}
