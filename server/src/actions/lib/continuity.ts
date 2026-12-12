// Only compare to a requested rhythm. Durations and holds are still reported.
import { splitIntent } from "./visual-intent";
import { z } from "../../../../runtime/actions";
import { asRecord } from "./parse";
import { parseCarry, parseLayers } from "./scene";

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

export function frozenTells(pack: Record<string, unknown> | null, sceneId?: string) {
  const continuity = asRecord(asRecord(pack?.index)?.continuity);
  const tells = continuitySchema.shape.tells.safeParse(continuity?.tells).data ?? [];
  return tells.filter(tell => !sceneId || tell.scenes.includes(sceneId));
}

type SceneLike = {
  slug: string; title: string; durFrames: number; carryJson: string; layersJson: string;
  keep?: string; intent: string; style: string; camera: string; motion: string; material: string;
};
type Tell = Continuity["tells"][number];

function mentions(text: string, words: string[]) {
  const {positive} = splitIntent(text);
  return words.filter(word => positive.includes(word));
}
const FADE_LIKE = new Set(["fade", "blur"]);
const PUSH_WORDS = ["慢推", "推近", "缓慢放大", "缓推", "放大推进", "zoom in", "push in", "ken burns"];
const END_WORDS = ["logo 定格","logo定格","logo 落版","logo落版","片尾logo","片尾 logo", "标志定格", "品牌标志", "品牌落版"];
const GLOW_WORDS = ["光晕", "渐变", "粒子", "霓虹", "发光", "辉光", "glow", "particle", "bokeh", "neon"];
const share = (count: number, total: number) => Math.round((count / total) * 100);

export function detectPlanTells(scenes: SceneLike[], _filmType = "", goal = ""): Tell[] {
  const tells: Tell[] = [];
  const name = (scene: SceneLike) => scene.slug || scene.title;
  const requested = splitIntent(goal).positive;
  const intent = (scene: SceneLike) => splitIntent([goal,scene.intent,scene.keep,scene.style].join("\n")).positive;
  const layers = scenes.flatMap(scene => {
    if (/统一入场|同步入场|统一出现|刻意重复|同一入场|按拍入场/.test(intent(scene))) return [];
    return parseLayers(scene.layersJson).filter(l => !/字幕|subtitle/i.test(l.id+" "+l.content))
      .map(layer => ({ scene: name(scene), layer }));
  });

  // 1. 进场雷同：至少 4 个图层有入场，最常见的「预设 + 时长」占七成以上
  const entrances = layers.filter(item => item.layer.in && item.layer.in.preset !== "cut");
  if (entrances.length >= 4) {
    const counts = new Map<string, typeof entrances>();
    for (const item of entrances) {
      const key = `${item.layer.in!.preset}|${item.layer.in!.dur}`;
      counts.set(key, [...(counts.get(key) ?? []), item]);
    }
    const [key, group] = [...counts.entries()].sort((a, b) => b[1].length - a[1].length)[0]!;
    if (group.length / entrances.length >= 0.7 && FADE_LIKE.has(group[0]!.layer.in!.preset)) {
      const [preset, dur] = key.split("|");
      tells.push({ unit_id: "standards/review.tell-fade-all", title: "千篇一律的淡入淡出",
        evidence: `${entrances.length} 个入场里有 ${group.length} 个（${share(group.length, entrances.length)}%）都是 ${preset} ${dur} 帧`,
        scenes: [...new Set(group.map(item => item.scene))] });
    }
  }
  // 同步字幕和有意编排在上面排除，其他文字比对预设和时长。
  const texts = layers.filter(item => item.layer.type === "text" && item.layer.in && item.layer.in.preset !== "cut");
  if (texts.length >= 3 && new Set(texts.map(item => [item.layer.in!.preset,item.layer.in!.dur].join("|"))).size === 1) {
    tells.push({ unit_id: "standards/review.tell-text-pop", title: "文字入场方式和时长相同",
      evidence: `${texts.length} 个文字层都用 ${texts[0]!.layer.in!.preset} 入场`, scenes: [...new Set(texts.map(item => item.scene))] });
  }
  // 3. 每个镜头都慢推：至少 3 场，七成以上的运镜写着推近、放大
  if (scenes.length >= 3) {
    const pushing = scenes.filter(scene => mentions(scene.camera, PUSH_WORDS).length &&
      !mentions(requested, PUSH_WORDS).length &&
      !/连续推近|一镜到底|同速|贯穿|压迫感|紧迫感|悬疑|刻意慢推|保持慢推/.test(intent(scene)+" "+scene.camera));
    if (pushing.length / scenes.length >= 0.7) {
      tells.push({ unit_id: "standards/review.tell-slow-push", title: "每个镜头都慢推",
        evidence: `${scenes.length} 场里有 ${pushing.length} 场的运镜是推近或放大`, scenes: pushing.map(name) });
    }
  }
  // 仅检查落版线索，避免把逐格动画当作标志定格。
  const last = scenes.at(-1);
  if (last && scenes.length >= 2) {
    const lastText = [last.title, last.intent, last.camera, last.motion, ...parseLayers(last.layersJson).map(layer => layer.content)].join(" ");
    const hits = mentions(lastText, END_WORDS);
    if (hits.length && !mentions(requested, [...END_WORDS, "logo"]).length &&
        !/品牌规范|指定落版|指定标志|要求落版/.test(intent(last))) tells.push({ unit_id: "standards/review.tell-end-card", title: "结尾一律标志定格",
      evidence: `最后一场写着 ${hits.join("、")}：确认结尾是让观众记住或去做什么，而不只是落版`, scenes: [name(last)] });
  }
  // Only count decorative use. Subtitle copy and the depicted phenomenon
  // are not evidence that an effect is filling empty space.
  const glowing = scenes.flatMap(scene => {
    const evidence = [scene.style, scene.material, scene.motion].flatMap(field =>
      splitIntent(field).positive.split("\n").flatMap(part => {
        const words = mentions(part,GLOW_WORDS).filter(word=>!requested.includes(word));
        if (!words.length) return [];
        if (/装饰|填充|填满|凑数|点缀|铺满|填空/.test(part)) return [{words,explicit:true}];
        if (/物理|电场|磁场|粒子(束|轨迹|碰撞|运动|沿)|水墨|雾气|折射|光谱|散射|夜景|霓虹灯|光源|表现|模拟|示意|可视化|传达|赛博朋克/.test(part)) return [];
        if (!/背景|漂浮|飘散|叠加|铺底|满屏/.test(part)) return [];
        return [{words,explicit:false}];
      }));
    return evidence.length ? [{scene,evidence}] : [];
  });
  if (glowing.some(item=>item.evidence.some(e=>e.explicit)) || (glowing.length>=2 && glowing.length/scenes.length>=0.5)) {
    const words = [...new Set(glowing.flatMap(item=>item.evidence.flatMap(e=>e.words)))];
    tells.push({ unit_id:"standards/review.tell-glow-fill",title:"复核背景光效的作用",
      evidence:glowing.length+" 场涉及"+words.join("、")+"，对比开关效果后的焦点、情绪和空间层次",
      scenes:glowing.map(item=>name(item.scene)) });
  }
  return tells;
}

export function checkContinuity(scenes: SceneLike[], fps: number, filmType = "", goal = ""): Continuity {
  const issues: string[] = [];
  const name = (scene: SceneLike) => scene.slug || scene.title;
  const rhythm = splitIntent(goal).positive;
  const rest = /(?:静止|停顿|停留|静帧|定格)(?:至少|不少于)?\s*(\d+(?:\.\d+)?)\s*秒/.exec(rhythm);
  const frames = rest ? Math.ceil(fps * Number(rest[1])) : 0;
  const minRest = Number.isSafeInteger(frames) ? frames : 0;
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
  const equal = /等长镜头|镜头等长|各场等长|每场等长|等时长/.test(rhythm);
  const varied = /长短交替|长短镜头交替/.test(rhythm);
  const deltas = timed.slice(1).map((scene, i) => scene.durFrames - timed[i]!.durFrames);
  const alternating = deltas.every((delta, i) => delta !== 0 && (!i || delta * deltas[i-1]! < 0));
  const cadenceOk = (!equal || deltas.every(delta => delta === 0)) && (!varied || alternating);
  if (!cadenceOk) issues.push(equal ? "项目要求等长，实际分镜时长不一致" : "项目要求长短交替，实际镜头未交替");
  if (unset.length && scenes.length > 1) issues.push(`${unset.join("、")} 还没设时长，节奏检查没算它们`);

  const rests = scenes.map((scene, index) => ({ scene: name(scene), hold_frames: carries[index]!.hold_frames })).filter(item => item.hold_frames > 0);
  const restsOk = !minRest || scenes.some((scene,i) => carries[i]!.hold_frames >= minRest && scene.durFrames >= minRest);
  if (!restsOk) issues.push(`没有计划的静止段落（至少一场静止 ${minRest} 帧，约 ${rest?.[1]} 秒）`);

  const tells = detectPlanTells(scenes, filmType, goal);
  return {
    verdict: issues.filter(issue => !issue.includes("还没设时长")).length || tells.length ? "warn" : "pass",
    boundaries, carry_rate: boundaries.length ? Math.round(((boundaries.length - gaps.length) / boundaries.length) * 100) / 100 : null,
    cadence: { ratio, shortest, longest, unset, ok: cadenceOk }, rests: { scenes: rests, min_frames: minRest, ok: restsOk }, issues, tells,
  };
}
