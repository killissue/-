---
name: director-revision-check
description: 验收导演台单条审片批注的局部视频返工；锁定批注原件和要求版本，查验新成片、影音保留项，并给出原批次检查格式。不用于改画幅、帧率、音轨或全片重做。
---

# 审片返工验收

只处理一条有画面定位的返工批注。本流程不替用户确认处理结果，不自行扩大改动范围。方法参考 [ECC verification-loop](https://github.com/affaan-m/ECC/blob/v2.2.3/skills/verification-loop/SKILL.md) 的构建后验证和人工复核分离，代码和检查均按导演台工作流实现。

1. 从导演台仓库根目录先执行 `node scripts/review-revision.mjs prepare <执行单ID> <批注ID> work/revision-plan.json`。该命令只读工作台，保存批注的原批次、原文件哈希、当前要求版本和场景范围。**只从这份底稿修改**；缺源文件或版本变化时停止，不拿最新批次替代。
2. 只改批注要求的画面，按原编码画幅、帧率、帧数和视频时长重渲到新路径。若不改配音，尽量复用原音轨，不重新压制。批注规范外的事不要顺带做。
3. 执行 `node scripts/review-revision.mjs verify work/revision-plan.json deliverables/新片.mp4 deliverables/验收证据.json`。脚本复核原件和版本、完全解码、新旧画幅/帧数/时长、音频内容和起点；它不评价视觉语义。没有返回 `batch_args` 就不要登记为可验收交付。
4. 有 `batch_args` 时，用 `addRunBatch` 登记新片和证据。保留 `responds_to`、`response_versions`、`expected_previous_batch_id`，并补齐执行单原有的必填检查。要把变化和保留项展示给用户，优先用审片 A/B；文字、视觉节奏等没核实的项目保持 `manual`，不给“通过”。只在实际用过后回写 Skill 标签（需先登记），不代用户解决批注或验收。
