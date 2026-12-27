# Forma 动画技术栈基准 V1（恢复版）
原始未推送的 4eea339 云端工作区曾重置；此实现从已交付基准的帧时钟、场景和技术证据重新建立。不是原 Git 提交的字节级恢复。
基准复用已有 motion-score、press-motion、film、SVG/GSAP 草图预览、剧情影棚、skeletal-motion、story-physics、rendered-memory、FFmpeg 和 Cinetic。没有平行渲染器。
- 全片时钟：连续且互不重叠的半开区间，整数事件帧，子帧可取样。事件音效一次调度；绝对时刻可倒放、重放。
- 原生演员手部保持接触、解开后真实重力落地。当帧求值与原生输出证明切点信号的投影连续。
- 原有输出工具提供已知 YUV 矩阵的 sRGB → Rec.709 实际转换函数，仅用于已确认来源，不擅自重标外部视频。
- 基准配方可选，未覆盖高级 IK、布料／流体、一般拓扑变形、任意跟踪或审美判定。
运行构建后的项目：node scripts/animation-stack-baseline.mjs work/animation-stack-check
命令使用全新隔离数据目录，不改已有项目。实际输出包括 SVG 草图片段、原生 3D 片段、Canvas 前后镜头、事件音效与完整合成及技术报告。
