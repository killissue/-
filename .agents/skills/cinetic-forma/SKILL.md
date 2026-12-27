---
name: cinetic-forma
description: 在明确的产品概念片、功能发布片、视觉论述或审片任务中，按需调用 Cinetic Studio 的导演方法、局部转场和成片节奏分析；保持 Forma 的原有创作决策、渲染器、时间轴与验收流程。
---

# Cinetic Studio / Forma 适配说明

仅在项目需要时启用，不给所有创作强加同一视觉风格。上游完整文档与工具在 `integrations/cinetic-studio/upstream/`。先阅读本文件，再按当前目标选读上游文档或执行工具。

- **构思与规划**：读 `upstream/SKILL.md` 和 `references/launch.md`、`directing.md`。先确定观众应看到的变化；标记阅读窗、关键动作、接触/交接和最后稳定帧。不需要的特效跳过。
- **动效构造**：读 `references/effects.md` 和 `type-and-vfx.md`。已存在的 Three.js、Pixi、Remotion 或 Forma 动效、空间和物理模块继续负责主体生成；Cinetic 可负责短段合成或提供可迁移的关系。若用 Python 的 `fx.py`，明确前后图层尺寸、颜色空间、透明通道和起止帧；不用就不安装 OpenCV。
- **阅读与审片**：读 `references/tools.md`，若已有 Forma 冻结场景和局部候选，优先用原有 `scripts/scene-review.mjs ... --cinetic`，以实际本地视频调用 `scripts/tempo.py`、`review.py`；只提示核查位置，不能把像素变化比例解释为美术评分。人看过前后帧和原速后，再决定是否做局部候选。保留原片、时间轴、旧验收记录。
- **声音**：使用用户提供、授权的本地音频或原创声音。上游 catalog 只是一份参考索引，不下载、复制或再分发受保护录音。素材权利、来源和版本单独记载。
- **证据**：记录上游版本、输入文件摘要、调用参数和输出报告；另在第二个不同镜头核查效果，按 Forma 原有候选、验收和升格规则处理。不要自动改写用户文案、推进批次、锁定最终片或提升能力为 wired。

具体入口与依赖见 `integrations/cinetic-studio/README.md`。只将所选能力和资料带入当前任务，不全量注入上游 Skill。
