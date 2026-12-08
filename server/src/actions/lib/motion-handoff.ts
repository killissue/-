import { createHash } from "node:crypto";
import type { z } from "../../../../runtime/actions";
import { motionContactsInputSchema, motionHandoff } from "../../../../shared/motion-handoff";
import type { RunStep } from "../../../../shared/execution";
import { parseTimeline } from "../../../../shared/review-timeline";

type Update = {
  status: RunStep["status"];
  motion_contacts?: z.infer<typeof motionContactsInputSchema>;
  contact_input_key?: string;
};

export function applyMotionHandoff(steps: RunStep[], target: RunStep, args: Update, taskPackJson: string) {
  const input = args.motion_contacts;
  const publishes = steps.some(step => step.motion_step_key === target.key);
  if (input && (target.motion_step_key || args.status !== "completed"))
    throw new Error("只有动作目标完成时才能回写触地帧");
  if (args.status === "completed" && publishes && !input)
    throw new Error("该动作目标须回写当前版本的触地帧才能完成");

  if (target.motion_step_key && (args.status === "running" || args.status === "completed")) {
    const handoff = motionHandoff(target, steps);
    if (!handoff?.input) throw new Error("动作目标尚未交付触地帧");
    if (handoff.input.timing_key !== args.contact_input_key)
      throw new Error("触地帧尚未读取或已经更新，请重新读取音效目标交接");
    if (args.status === "completed" && (target.status !== "running" || target.contact_input_key !== args.contact_input_key))
      throw new Error("先用这份触地帧启动音效目标，再提交结果");
    target.contact_input_key = args.contact_input_key;
  } else if (args.contact_input_key) {
    throw new Error("触地帧输入仅供关联的音效目标开始或完成时使用");
  }

  if (input) {
    const timing = parseTimeline(taskPackJson);
    const scene = timing.scenes.find(item => item.id === input.scene_id);
    if (!scene || !Number.isSafeInteger(timing.fps) || timing.fps <= 0 ||
        input.points.some(point => point.frame < scene.start || point.frame >= scene.start + scene.dur))
      throw new Error("触地帧必须使用冻结场景范围内的全片帧号");
    const points = [...input.points].sort((a, b) => a.frame - b.frame || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const timing_key = createHash("sha256").update(JSON.stringify([scene.id, timing.fps, points.map(p => [p.id, p.frame])])).digest("hex");
    target.motion_contacts = { ...input, points, fps: timing.fps, timing_key };
  }
}
