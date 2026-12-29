import type { GuideEntry } from "./types";

// 场景构图、镜头衔接、动作节奏与基础人物参考。
export const SCENE_GUIDES: GuideEntry[] = [
  {
    id: "scene/visual-focus",
    category: "构图",
    title: "用构图突出主角",
    summary: "用位置、留白、对比和视线确定观众先看哪里。适合主体突出、信息入场、道具特写。",
  },
  {
    id: "scene/shot-continuity",
    category: "镜头衔接",
    title: "切镜头时接住动作",
    summary: "用相同的动作、方向和画面位置接住上一镜。适合剪辑、场景过渡、视线和运动的衔接。",
  },
  {
    id: "scene/action-timing",
    category: "动作节奏",
    title: "动作先蓄力，再停稳",
    summary: "给动作准备、发力和停稳三个阶段。适合下拉、推拉、变形、回弹与其他动效。",
  },
  {
    id: "scene/press-play",
    category: "动效参考",
    title: "Press Play 动效",
    summary: "按场景需要选用音乐节奏、错峰回弹、镜头景深或阵列变形。仅供参考，保留原有动作和时长。",
  },
  {
    id: "scene/light-and-color",
    category: "光线与色彩",
    title: "用明暗分出前后层次",
    summary: "给主体、背景和次要元素分配明暗。适合色彩、色板、灯光、对比和层次规划。",
  },
  {
    id: "scene/graphic-composition",
    category: "构图",
    title: "给低视觉镜头补平面构成",
    summary: "纯文字、概念卡和章节转场先留文字安全区，再用分割、网格或重复补结构。适合空镜、摘要卡和低视觉转场。",
  },
  {
    id: "characters/public-sign-figure",
    category: "基础人物",
    title: "公共标志小人",
    summary: "用户提供的可复用人形。正面站姿、侧面站姿、侧面行走 SVG 与原始骨骼动画源码。",
  },
];
