# 视频特效技能 — 来源与改编记录

建立日期：2026-12-01（用户指示：不做游戏特效，需要视频特效；将技能改编后装入本项目）

## 来源

| 项 | 内容 |
| --- | --- |
| 源仓库 | majidmanzarpour/threejs-game-skills |
| 仓库内路径 | skills/threejs-aaa-vfx-builder |
| 许可 | MIT License（[原许可全文](LICENSE-upstream)，Copyright (c) 2026 Majid Manzarpour，2026-12-01 核对原文） |
| 快照 | 2026-12-01（SKILL.md SHA 75be9723；参考文档三篇一并存于单元 source-notes/，原文未改） |

## 改编说明（视频版与游戏原版的差异）

- 保留：五拍编排语法、12 族轮廓多样化矩阵、参数化几何构建件、程序化图集配方、深度柔化＋接触发光边、HalfFloat HDR 选择性泛光、统一 ImpactPostPass、NaN 安全四条、SDF 法阵。
- 删除：实时 draw call 预算、逐帧零分配硬性要求、游戏耦合（打击停顿/骨骼锚点/玩法系统联动）、移动端分级、setReducedMotion 游戏契约。
- 替换为：渲染时长预算（预览/成片分档）、舞台锚点（分层渲染坐标系取点）、旁白/音效 cue 同步（高潮帧落旁白重音，揭晓类 cue 与旁白落点错开 ≥0.3 s）、清晰度禁区（不挡人脸/字幕行/标注）、确定性 evaluateAt(t) 纯函数（与统一时钟同规）。
- 上游六个 TypeScript 模块未整包拷入；仅管线接线按捕获模式改写为单元 assets/capture-pipeline.ts（起始代码，未实测）。

## 单元文件

见 units/skills/video-vfx-builder/unit.json 的 body.skill_files。状态 candidate：首次实片使用并验收后可升已验证。
