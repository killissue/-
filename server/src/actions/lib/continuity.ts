// 规划阶段的连贯与节奏检查（借鉴 feitangyuan/onetake：交接处要有东西带过去；镜头长短相差 4 倍以上；要有静止段落）。
// 只看规划数据，不看成片：每个交接处是否写了衔接、各场时长差多少、有没有计划的静止。
import { z } from "../../../../runtime/actions";
import { findFilmType } from "../../../../shared/film-types";
import { parseCarry, parseLayers } from "./scene";

export const CADENCE_RATIO = 4;
export const REST_SECONDS = 0.5;

export const continuitySchema = z.object({
  verdict: z.enum(["pass", "warn", "empty"]),
  boundaries: z.array(z.object({ from: z.string(), to: z.string(), out: z.string(), in: z.string(), carried: z.boolean() })),
  carry_rate: z.number().nullable(),
  cadence: z.object({ ratio: z.number().nullable(), shortest: z.string().nullable(), longest: z.string().nullable(), unset: z.array(z.string()), ok: z.boolean() }),
  rests: z.object({ scenes: z.array(z.object({ scene: z.string(), hold_frames: z.number() })), min_frames: z.number(), ok: z.boolean() }),
  issues: z.array(z.string()),
  // 规划阶段的 AI 痕迹（借鉴 pbakaus/impeccable 的确定性检测）：直接从图层入场、镜头和场景文字算出，不用大模型；
  // unit_id 指向 core 的惯性标准，有理由保留时用 recordStandardOverride 写明理由
  tells: z.array(z.object({ unit_id: z.string(), title: z.string(), evidence: z.string(), scenes: z.array(z.string()) })),
});
export type Continuity = z.infer<typeof continuitySchema>;

type SceneLike = {
  slug: string; title: string; durFrames: number; carryJson: string; layersJson: string;
  intent: string; style: string; camera: string; motion: string; material: string;
};
type Tell = Continuity["tells"][number];

const NEGATION = /(不|无|别|没有|避免|去掉)/u;
// 文本里出现某个词，且前面不是"不用 / 避免"之类的否定
function mentions(text: string, words: string[]): string[] {
  const lower = text.toLowerCase();
  return words.filter(word => {
    const target = word.toLowerCase();
    let index = lower.indexOf(target);
    while (index >= 0) {
      if (!NEGATION.test(lower.slice(Math.max(0, index - 4), index))) return true;
      index = lower.indexOf(target, index + target.length);
    }
    return false;
  });
}
const FADE_LIKE = new Set(["fade", "blur"]);
const PUSH_WORDS = ["慢推", "推近", "推进", "缓慢放大", "缓推", "放大推进", "zoom in", "push in", "ken burns"];
const END_WORDS = ["logo", "标志", "定格", "口号", "slogan", "品牌落版"];
const GLOW_WORDS = ["光晕", "渐变", "粒子", "霓虹", "发光", "辉光", "glow", "particle", "bokeh", "neon"];
const share = (count: number, total: number) => Math.round((count / total) * 100);

export function detectPlanTells(scenes: SceneLike[], filmType = ""): Tell[] {
  const tells: Tell[] = [];
  const name = (scene: SceneLike) => scene.slug || scene.title;
  const layers = scenes.flatMap(scene => parseLayers(scene.layersJson).map(layer => ({ scene: name(scene), layer })));

  // 1. 进场雷同：至少 4 个图层有入场，最常见的「预设 + 时长」占七成以上
  const entrances = layers.filter(item => item.layer.in && item.layer.in.preset !== "cut");
  if (entrances.length >= 4) {
    const counts = new Map<string, typeof entrances>();
    for (const item of entrances) {
      const key = `${item.layer.in!.preset}|${item.layer.in!.dur}`;
      counts.set(key, [...(counts.get(key) ?? []), item]);
    }
    const [key, group] = [...counts.entries()].sort((a, b) => b[1].length - a[1].length)[0]!;
    if (group.length / entrances.length >= 0.7) {
      const [preset, dur] = key.split("|");
      tells.push({ unit_id: "standards/review.tell-fade-all", title: "千篇一律的淡入淡出",
        evidence: `${entrances.length} 个入场里有 ${group.length} 个（${share(group.length, entrances.length)}%）都是 ${preset} ${dur} 帧${FADE_LIKE.has(preset!) ? "" : "（同一种入场、同样时长）"}`,
        scenes: [...new Set(group.map(item => item.scene))] });
    }
  }
  // 2. 文字一律同一种出现：至少 3 个文字层，全部用同一种入场
  const texts = layers.filter(item => item.layer.type === "text" && item.layer.in && item.layer.in.preset !== "cut");
  if (texts.length >= 3 && new Set(texts.map(item => item.layer.in!.preset)).size === 1) {
    tells.push({ unit_id: "standards/review.tell-text-pop", title: "文字一律同一种弹出",
      evidence: `${texts.length} 个文字层都用 ${texts[0]!.layer.in!.preset} 入场`, scenes: [...new Set(texts.map(item => item.scene))] });
  }
  // 3. 每个镜头都慢推：至少 3 场，七成以上的运镜写着推近、放大
  if (scenes.length >= 3) {
    const pushing = scenes.filter(scene => mentions(scene.camera, PUSH_WORDS).length);
    if (pushing.length / scenes.length >= 0.7) {
      tells.push({ unit_id: "standards/review.tell-slow-push", title: "每个镜头都慢推",
        evidence: `${scenes.length} 场里有 ${pushing.length} 场的运镜是推近或放大`, scenes: pushing.map(name) });
    }
  }
  // 4. 结尾一律标志定格：最后一场写着标志、定格、口号
  const last = scenes.at(-1);
  if (last && scenes.length >= 2) {
    const lastText = [last.title, last.intent, last.camera, last.motion, ...parseLayers(last.layersJson).map(layer => layer.content)].join(" ");
    const hits = mentions(lastText, END_WORDS);
    if (hits.length) tells.push({ unit_id: "standards/review.tell-end-card", title: "结尾一律标志定格",
      evidence: `最后一场写着 ${hits.join("、")}：确认结尾是让观众记住或去做什么，而不只是落版`, scenes: [name(last)] });
  }
  // 5. 用光晕渐变粒子填画面：半数以上场景提到；特效分寸为「克制」的项目类型，任何一场提到都提示
  const glowing = scenes.map(scene => ({ scene, hits: mentions([scene.style, scene.material, scene.motion, ...parseLayers(scene.layersJson).map(layer => layer.content)].join(" "), GLOW_WORDS) }))
    .filter(item => item.hits.length);
  const restrained = findFilmType(filmType)?.effects === "restrained";
  if (glowing.length && (restrained || (scenes.length >= 2 && glowing.length / scenes.length >= 0.5))) {
    const words = [...new Set(glowing.flatMap(item => item.hits))];
    tells.push({ unit_id: "standards/review.tell-glow-fill", title: "用光晕渐变粒子填画面",
      evidence: `${glowing.length} 场写着 ${words.join("、")}${restrained ? `；${findFilmType(filmType)!.label}的特效分寸是克制` : ""}`, scenes: glowing.map(item => name(item.scene)) });
  }
  return tells;
}

export function checkContinuity(scenes: SceneLike[], fps: number, filmType = ""): Continuity {
  const issues: string[] = [];
  const name = (scene: SceneLike) => scene.slug || scene.title;
  const minRest = Math.max(1, Math.round(fps * REST_SECONDS));
  if (!scenes.length) {
    return { verdict: "empty", boundaries: [], carry_rate: null, cadence: { ratio: null, shortest: null, longest: null, unset: [], ok: true },
      rests: { scenes: [], min_frames: minRest, ok: true }, issues: ["还没有场景"], tells: [] };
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

  const tells = detectPlanTells(scenes, filmType);
  return {
    verdict: issues.filter(issue => !issue.includes("还没设时长")).length || tells.length ? "warn" : "pass",
    boundaries, carry_rate: boundaries.length ? Math.round(((boundaries.length - gaps.length) / boundaries.length) * 100) / 100 : null,
    cadence: { ratio, shortest, longest, unset, ok: cadenceOk }, rests: { scenes: rests, min_frames: minRest, ok: restsOk }, issues, tells,
  };
}
