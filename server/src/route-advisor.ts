import type { LocalReadinessSnapshot } from "../../runtime/readiness-probe";
import type { RouteBrief, RouteDecisionCard, RouteId } from "../../shared/route-decision";
import { extractNegatedTerms, stripNegated } from "./actions/lib/negation";

export interface RouteAdvisorInput {
  goal?: string;
  creative_intent?: string;
  avoid?: string[];
  readiness: LocalReadinessSnapshot;
}

const CHARACTER_RE = /卡通|角色|人物|辛普森|情景喜剧|表情|口型|小人|主角|表演|剧情|故事|手绘|赛璐璐|simpson|cartoon|character|sitcom|cel/i;
const HIGH_MOTION_RE = /高动态|流畅表演|电影感|写实|实拍|复杂动作|武打|奔跑|图生视频|视频模型|i2v|cinematic|realistic/i;
const THREE_D_RE = /三维|3d|绘本|三渲二|立体|建模|glb|three\.js|storybook|toy-3d/i;
const MOTION_GRAPHICS_RE = /动效|着色器|shader|webgl|液态|几何|数据|科普|ui|宣传|抽象|mg|粒子|排版|文字|图标|logo|fluid|motion graphics/i;
const OFFLINE_LOCAL_RE = /离线|纯本地|零外部|不用外部|不调用外部|offline|local only/i;

function routeReadinessFor(id: RouteId, readiness: LocalReadinessSnapshot): RouteDecisionCard["readiness"] {
  const { ffmpeg, chromium, external_video_provider } = readiness.dependencies;
  if (id === "pure-code-mg") {
    const missing: string[] = [];
    if (ffmpeg.status !== "ready") missing.push("ffmpeg");
    if (chromium.status !== "ready") missing.push("chromium");
    if (missing.length === 0) return { status: "ready", detail: "本机渲染与封装依赖齐全（零外部模型费用）" };
    return { status: "degraded", detail: `缺少 ${missing.join("、")}，仅适合纯脚本预演`, missing };
  }
  if (id === "cel-layered-2d") {
    const missing: string[] = [];
    if (ffmpeg.status !== "ready") missing.push("ffmpeg");
    if (missing.length === 0) return { status: "ready", detail: "本机 2.5D 合成与封装就绪（需静态角色分层图）" };
    return { status: "missing", detail: "缺少 ffmpeg，无法合成导出", missing };
  }
  if (id === "i2v-anchored") {
    if (external_video_provider.status === "ready") {
      return { status: "ready", detail: external_video_provider.detail };
    }
    return {
      status: external_video_provider.status,
      detail: external_video_provider.detail,
    };
  }
  // 3d-storybook
  const missing: string[] = [];
  if (ffmpeg.status !== "ready") missing.push("ffmpeg");
  if (chromium.status !== "ready") missing.push("chromium");
  if (missing.length === 0) return { status: "ready", detail: "本机 3D 舞台与浏览器渲染已就绪" };
  return { status: "degraded", detail: `缺少 ${missing.join("、")}，3D 渲染受限`, missing };
}

export function adviseRoute(input: RouteAdvisorInput): RouteBrief {
  const avoidText = (input.avoid ?? []).map((item) => `避免${item}`).join("，");
  const combinedRaw = [input.goal ?? "", input.creative_intent ?? "", avoidText].filter(Boolean).join("。");
  const positive = stripNegated(combinedRaw);
  const negated = extractNegatedTerms(combinedRaw).join(" ");

  const exclude3d = THREE_D_RE.test(negated) && !THREE_D_RE.test(positive);
  const excludeExternal = OFFLINE_LOCAL_RE.test(combinedRaw) || /视频模型|外部模型|图生视频|i2v/i.test(negated);

  const routes: RouteDecisionCard[] = [
    {
      id: "pure-code-mg",
      name: "纯代码动效 / 着色器",
      suitability: "抽象动效、WebGL 着色器、数据科普、UI/品牌宣传片与精确节奏卡点",
      known_ceiling: "手写卡通人物关节易显胶囊木偶感，且修图穿帮极费 LLM token",
      cost_profile: {
        llm_token: "low",
        external_media: "none",
        note: "纯动效 token 低且零媒体费；若硬画复杂角色则会变高",
      },
      readiness: routeReadinessFor("pure-code-mg", input.readiness),
    },
    {
      id: "cel-layered-2d",
      name: "静态分层素材 + 2.5D 代码合成",
      suitability: "卡通角色叙事、情景喜剧、多镜复用同一角色的 2D 动画（综合性价比最高）",
      known_ceiling: "整图精灵位移易带剪纸感，需拆头/口型/眼皮子件并补接触阴影与前景遮挡；已有同机位关键姿势原画时可在能力中心另选参考图驱动二维动画路线，先核对本机探针",
      cost_profile: {
        llm_token: "low",
        external_media: "low",
        note: "仅需少量静态分层图，跨镜复用、道具零穿帮",
      },
      readiness: routeReadinessFor("cel-layered-2d", input.readiness),
    },
    {
      id: "i2v-anchored",
      name: "一致首帧 + 外部视频模型 + Forma 后期",
      suitability: "高动态角色表演、复杂表情肢体动作、写实/电影感关键镜头",
      known_ceiling: "易出 AI 形变、多指或道具连续性丢失，需首帧锚定 + 单镜抽检重抽",
      cost_profile: {
        llm_token: "low",
        external_media: "high",
        note: "按秒计外部视频算力，适合关键表演镜而非全片无脑抽卡",
      },
      readiness: routeReadinessFor("i2v-anchored", input.readiness),
    },
    {
      id: "3d-storybook",
      name: "原生三渲二 / 3D 绘本舞台",
      suitability: "带空间运镜、固定角色骨骼与道具交互的 3D 绘本/玩具风叙事片",
      known_ceiling: "依赖现有 3D 资产与绑定体系，临时切换非既定画风成本较高",
      cost_profile: {
        llm_token: "medium",
        external_media: "none",
        note: "纯本地渲染、空间透视与多镜一致性稳",
      },
      readiness: routeReadinessFor("3d-storybook", input.readiness),
    },
  ];

  const byId = new Map(routes.map((r) => [r.id, r]));
  const wants3d = !exclude3d && THREE_D_RE.test(positive);
  const wantsCharacter = CHARACTER_RE.test(positive);
  const wantsHighMotion = HIGH_MOTION_RE.test(positive);
  const wantsMg = MOTION_GRAPHICS_RE.test(positive);

  let recommended_route: RouteId = "pure-code-mg";
  let recommendation_reason = "默认推荐纯代码动效路线：零外部依赖、帧级可控且成本最低。";

  if (wants3d) {
    recommended_route = "3d-storybook";
    recommendation_reason = "需求包含 3D/三维空间或绘本舞台诉求，原生三渲二路线空间一致性最稳。";
  } else if (wantsCharacter && wantsHighMotion && !excludeExternal) {
    const i2vStatus = byId.get("i2v-anchored")?.readiness.status;
    if (i2vStatus === "ready") {
      recommended_route = "i2v-anchored";
      recommendation_reason = "需求偏向高动态角色表演且外部视频模型已就绪，建议一致首帧锚定后交由视频模型生成表演镜。";
    } else {
      recommended_route = "cel-layered-2d";
      const statusLabel = i2vStatus === "disabled" ? "已禁用（disabled）" : i2vStatus === "degraded" ? "配置异常（degraded）" : "尚未配置（unconfigured）";
      recommendation_reason = `需求适合高动态角色表演，但外部视频模型${statusLabel}，建议先走静态分层 + 2.5D 合成路线。`;
    }
  } else if (wantsCharacter && !wantsMg) {
    recommended_route = "cel-layered-2d";
    recommendation_reason = "需求以卡通/角色表演为主，静态分层 + 2.5D 合成比纯代码手画关节更稳且省 token。";
  } else if (wantsMg) {
    recommended_route = "pure-code-mg";
    recommendation_reason = "需求偏向抽象动效/着色器/数据可视化，纯代码路线表现力强、零媒体费且帧级可控。";
  } else if (wantsHighMotion && !excludeExternal && byId.get("i2v-anchored")?.readiness.status === "ready") {
    recommended_route = "i2v-anchored";
    recommendation_reason = "需求强调高动态电影感且外部视频模型已就绪，可选一致首帧 + 视频模型路线。";
  }

  return {
    recommended_route,
    recommendation_reason,
    advisory_note: "仅作选型参考，不锁定执行路线；AI 可按镜头实际需要自由选用、降级或混用。",
    routes,
  };
}
