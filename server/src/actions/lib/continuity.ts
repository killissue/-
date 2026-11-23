// 规划阶段的连贯与节奏检查（借鉴 feitangyuan/onetake：交接处要有东西带过去；镜头长短相差 4 倍以上；要有静止段落）。
// 只看规划数据，不看成片：每个交接处是否写了衔接、各场时长差多少、有没有计划的静止。
import { z } from "../../../../runtime/actions";
import { parseCarry } from "./scene";

export const CADENCE_RATIO = 4;
export const REST_SECONDS = 0.5;

export const continuitySchema = z.object({
  verdict: z.enum(["pass", "warn", "empty"]),
  boundaries: z.array(z.object({ from: z.string(), to: z.string(), out: z.string(), in: z.string(), carried: z.boolean() })),
  carry_rate: z.number().nullable(),
  cadence: z.object({ ratio: z.number().nullable(), shortest: z.string().nullable(), longest: z.string().nullable(), unset: z.array(z.string()), ok: z.boolean() }),
  rests: z.object({ scenes: z.array(z.object({ scene: z.string(), hold_frames: z.number() })), min_frames: z.number(), ok: z.boolean() }),
  issues: z.array(z.string()),
});
export type Continuity = z.infer<typeof continuitySchema>;

type SceneLike = { slug: string; title: string; durFrames: number; carryJson: string };

export function checkContinuity(scenes: SceneLike[], fps: number): Continuity {
  const issues: string[] = [];
  const name = (scene: SceneLike) => scene.slug || scene.title;
  const minRest = Math.max(1, Math.round(fps * REST_SECONDS));
  if (!scenes.length) {
    return { verdict: "empty", boundaries: [], carry_rate: null, cadence: { ratio: null, shortest: null, longest: null, unset: [], ok: true },
      rests: { scenes: [], min_frames: minRest, ok: true }, issues: ["还没有场景"] };
  }
  const carries = scenes.map(scene => parseCarry(scene.carryJson));
  const boundaries = scenes.slice(1).map((scene, index) => {
    const prev = carries[index]!, next = carries[index + 1]!;
    return { from: name(scenes[index]!), to: name(scene), out: prev.out, in: next.in, carried: Boolean(prev.out || next.in) };
  });
  const gaps = boundaries.filter(item => !item.carried);
  for (const gap of gaps) issues.push(`「${gap.from}」→「${gap.to}」没有写衔接：上一场留下什么、下一场从什么长出来`);

  const timed = scenes.filter(scene => scene.durFrames > 0);
  const unset = scenes.filter(scene => scene.durFrames <= 0).map(name);
  let ratio: number | null = null, shortest: string | null = null, longest: string | null = null;
  if (timed.length >= 2) {
    const sorted = [...timed].sort((a, b) => a.durFrames - b.durFrames);
    ratio = Math.round((sorted.at(-1)!.durFrames / sorted[0]!.durFrames) * 100) / 100;
    shortest = name(sorted[0]!); longest = name(sorted.at(-1)!);
  }
  const cadenceOk = ratio === null || ratio >= CADENCE_RATIO;
  if (!cadenceOk) issues.push(`各场时长最长只是最短的 ${ratio} 倍（${longest} / ${shortest}），节奏偏平；建议相差 ${CADENCE_RATIO} 倍以上`);
  if (unset.length && scenes.length > 1) issues.push(`${unset.join("、")} 还没设时长，节奏检查没算它们`);

  const rests = scenes.map((scene, index) => ({ scene: name(scene), hold_frames: carries[index]!.hold_frames })).filter(item => item.hold_frames > 0);
  const restsOk = scenes.length < 2 || rests.some(item => item.hold_frames >= minRest);
  if (!restsOk) issues.push(`没有计划的静止段落（至少一场静止 ${minRest} 帧，约 ${REST_SECONDS} 秒）：有停顿，动作才落得下来`);

  return {
    verdict: issues.filter(issue => !issue.includes("还没设时长")).length ? "warn" : "pass",
    boundaries, carry_rate: boundaries.length ? Math.round(((boundaries.length - gaps.length) / boundaries.length) * 100) / 100 : null,
    cadence: { ratio, shortest, longest, unset, ok: cadenceOk }, rests: { scenes: rests, min_frames: minRest, ok: restsOk }, issues,
  };
}
