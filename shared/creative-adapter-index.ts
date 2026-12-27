// Fixed trusted source entries for the 22 previously manual registrations.
// This is an index into existing integrations, not a second capability registry.
// No path from a user-editable manifest is executed or checked as an executable.
export const creativeAdapterIndex={
 "roughjs":{kind:"graphics-library",files:["shared/rough-paths.mjs","client/src/rough-sketch.ts","integrations/roughjs/cli.mjs","integrations/roughjs/reference-evidence.json"],hint:"内置 SVG 手绘外观；实际固定版本依赖须存在。"},
 "manim":{kind:"motion-engine",files:["integrations/manim/cli.mjs","integrations/manim/scene.py"],hint:"可选 Manim 0.22.1；使用 probe 核对本机 Python/Cairo/Pango/FFmpeg。"},
 "effectcraft":{kind:"motion-compositor",files:["integrations/effectcraft/cli.mjs","integrations/effectcraft/plan.mjs"],hint:"可选官方 EffectCraft 0.27.0，显式 probe/生成。"},
 "aura-clash-ui":{kind:"graphics-library",files:["integrations/aura-clash-ui/build.mjs","integrations/aura-clash-ui/upstream/src/all.js"],hint:"网页控件与独立模块；WebGL2/浏览器实测仍须核对，不是视频引擎。"},
 "cinetic-fx":{kind:"motion-compositor",files:["integrations/cinetic-studio/cli.py","integrations/cinetic-studio/upstream/scripts/fx.py"],hint:"可选 Python NumPy/OpenCV，先 python integrations/cinetic-studio/cli.py probe fx。"},
 "cinetic-review":{kind:"media-analysis",files:["integrations/cinetic-studio/cli.py","scripts/scene-review.mjs"],hint:"独立审片分析；先 python integrations/cinetic-studio/cli.py probe review 核对媒体工具，不改变审批。"},
 "cinetic-studio":{kind:"skill-pack",files:["integrations/cinetic-studio/upstream/SKILL.md","integrations/cinetic-studio/cli.py"],hint:"导演指导资料可读，不是渲染器；显式选择 Skill 与实际制作能力。"},
 "director-revision-check":{kind:"skill",files:[".agents/skills/director-revision-check/SKILL.md","scripts/review-revision.mjs"],hint:"既有批次返工验收；真正执行前核对 FFmpeg/FFprobe 与版本。"},
 "director-video-typography":{kind:"skill",files:[".agents/skills/director-video-typography/SKILL.md",".agents/skills/director-video-typography/scripts/font_check.py"],hint:"视频字体与构图指导；可选 Pillow/fonttools 字形检查，不自称自动排版。"},
 "finn-qhd":{kind:"graphics-rendering",files:["integrations/finn/cli.mjs","integrations/finn/render-qhd.cjs"],hint:"可选 Finn 原包及 Chromium/FFmpeg；node integrations/finn/cli.mjs check 真实工程，文件存在不等于 QHD 可用。"},
 "forma-route-paper-bake-2d":{kind:"technical-route",files:["integrations/paper-bake/bake.mjs","integrations/paper-bake/render.py","integrations/paper-bake/reference-evidence.json"],hint:"现有组合路线；必须提供授权纸卡原件，独立 Python/Chromium/FFmpeg。"},
 "forma-route-storybook-3d":{kind:"technical-route",files:["examples/storybook-persona-baseline/render.mjs","shared/story-stage.ts"],hint:"原生影棚组合路线；实际场景和渲染环境须验证。"},
 "forma-vfx-rain":{kind:"graphics-library",files:["shared/vfx/rain.ts","client/src/story-stage/vfx-rain-adapter.ts","examples/vfx-rain-baseline/sample.mjs"],hint:"共享事件轨，真实渲染由实际适配器承担。"},
 "glslify-paper-shader":{kind:"graphics-library",files:["integrations/paper-shader/cli.mjs","integrations/paper-shader/demo.html"],hint:"固定三模式 WebGL2 帧；node integrations/paper-shader/cli.mjs probe 检查浏览器。"},
 "hardlight-news":{kind:"motion-compositor",files:["library/guides/design-assets/hardlight-news/render.mjs","library/guides/design-assets/hardlight-news/verify-photo.mjs"],hint:"已有硬边投光主播原生入口，需要 Chromium/FFmpeg 以及合法照片。"},
 "humanoid-rig-local":{kind:"graphics-library",files:["integrations/humanoid-rig/rig.mjs","integrations/humanoid-rig/carry-action.mjs","integrations/humanoid-rig/preview.mjs"],hint:"既有真实 VRM 接触编排，按用户授权模型和依赖验证。"},
 "matter-js":{kind:"physics-2d",files:["integrations/matter-js/cli.mjs"],hint:"可选 Matter.js 0.20.0；FORMA_MATTER_NODE_MODULES，显式 probe。"},
 "procedural-raster":{kind:"graphics-rendering",files:["integrations/procedural-raster/cli.py"],hint:"限定 PNG 图层合成；python integrations/procedural-raster/cli.py probe 检查 Pillow+FFmpeg。"},
 "rewrite-video-draft":{kind:"skill",files:[".agents/skills/rewrite-video-draft/SKILL.md","runtime/text-assist-skills.ts"],hint:"文稿选段按需加载；在线模型可用性须实际检查。"},
 "rhythm-metronome":{kind:"utility",files:["integrations/rhythm-metronome/adapter.mjs","integrations/rhythm-metronome/engine.mjs"],hint:"现有节拍时间表、锁定点与点击 WAV；不是正式配乐。"},
 "the-master-prompt":{kind:"skill",files:[".agents/skills/the-master-prompt/SKILL.md","server/src/actions/runs.ts"],hint:"工作台基础审查指导；原执行单机制已存在，不依赖目录激活。"},
 "tone-js":{kind:"audio-synthesis",files:["integrations/tone-js/cli.mjs"],hint:"可选 Tone.js 15.1.22；FORMA_TONE_NODE_MODULES 与 Chromium，显式 probe。"}
} as const;
export type CreativeAdapterSlug=keyof typeof creativeAdapterIndex;
export const creativeAdapterSlugs=Object.keys(creativeAdapterIndex) as CreativeAdapterSlug[];
export function creativeAdapterOf(slug:string){return Object.hasOwn(creativeAdapterIndex,slug)?creativeAdapterIndex[slug as CreativeAdapterSlug]:undefined}
