# Cinetic Studio V3 · Forma 适配

上游：https://github.com/Leonxlnx/cinetic （MIT，Leonxlnx）
固定提交：3f7836b6b7b49f09c4b9768d8930b1ca8004164b；上游目录的 25 个文件逐个按 Git blob 哈希核对；`UPSTREAM.json` 保存摘要和来源。完整原始 Skill 放在 upstream，不改原始文件。不含上游展示短片、音乐、第三方图片/字体或任何录音文件。

## 在 Forma 中怎样使用

三个独立能力记录，而非替换引擎：cinetic-studio（导演指导）、cinetic-fx（局部画面合成）、cinetic-review（复盘/技术检查）。登记状态为 registered-manual，明确本机环境未验收；验收过一条合成，不代表全面生产就绪。它们与 Forma 的动效编排（forma-motion）、全片节奏/局部复盘、脚本及镜头参数共存。
 
1. **选用**：在已明确意图时读 .agents/skills/cinetic-forma/SKILL.md。只把涉及的文档/契约带入任务。
2. **导演方案**：使用现有分镜和时间轴组织主体、可读窗口、动作落点与连续交接，不默认添加摄影特效。
3. **局部试演**：使用原渲染器生产必要图层，然后可选 Cinetic FX（CPU）；把输出作为新候选导入 Forma，不覆盖原批次。
4. **解码复盘**：选择现有粗剪，运行 tempo、review；结果提示异常或安静候选，不替代审美判断。保持原文件哈希，另生成证据。
5. **升格**：在本机核验依赖、第二个实际镜头、受控修改及用户验收后，沿 Forma 原流程登记使用证据或升格。不要自动改全局参数、工作台默认风格或审批状态。

## 首次登记（仅新增记录）

拉取本目录后，先启动 Forma，再在能力中心核对三个 slug（cinetic-studio、cinetic-fx、cinetic-review）是否已有记录。只对缺失项使用仓库原生登记脚本，例如三项都缺失时：

```sh
node scripts/register-capabilities.mjs cinetic-studio cinetic-fx cinetic-review
```

已存在的 slug 不重复登记：原生脚本会更新现有记录。登记只写本机数据库；GitHub 合并不等于本机已登记或已验收。

## Forma 中的可选局部复盘（正式入口）

在相同执行单、同一冻结镜头上已有一份登记批次以及 work 目录中的等帧率候选时，
直接沿用审片局部对照命令，显式加 `--cinetic`：

```sh
node scripts/scene-review.mjs --run 2 --scene shot-05 --before batch-1 --from 10 --to 13 --candidate work/observe/clip.mp4 --cinetic
```

先生成现有左右对照、local.json 和 SHA-256，再通过 Forma 的 `matchCapabilityNeeds`
匹配已登记的 `cinetic-review` 固定版本的 pace/export 契约。不得根据关键词直接声称工具已使用。
只在两条契约都有可用路线、固定上游文件摘要和本机 Python/NumPy/FFmpeg/ffprobe 预检通过后运行。
优先使用根目录 `.venv-cinetic`，可设置 `DIRECTOR_CINETIC_PYTHON` 为独立解释器的**绝对路径**。
不自动登记、不自动安装或升格、不写入用户选择。

- 当前范围：0.4–30 秒、最多 1800 帧的同一冻结场景；原片与候选必须与项目帧率匹配。
  生成 640×360 静音、等长安全本地证据副本，默认分析完整局部区间（tempo 尾段不自动忽略）。
- 复盘件（原/候选各一份的 clip、report.json、delta.csv、抽帧，联合 pace.json 和 receipt.json）
  保存在本次对照目录的 `cinetic/` 子目录，含 run、scene、全片时钟、原片/候选/对照和各报告 SHA-256。
  pace 时间以局部片起点为 0，映射回全片须加 receipt.span.from。
- `cinetic.status=complete` 表示两个本地证据片均成功分析；`issues` 表示上游技术检查记录了问题，
  需要人工阅读；`unavailable` / `failed`（非零退出状态）表示没有完整 Cinetic 结果，
  但原 Forma 对照仍可单独查看。已有文件、批次、用户验收和选择不改动。
- 技术报告只证明重新编码后的局部证据副本能按冻结时间轴解码，不验证原始声音、原片导出规格、完整成片或审美。
  变化率/安静段是复看片段，不作质量打分。用户看到原速对照后仍自行选择。
- 运行 `node tests/cinetic-review-e2e.mjs` 启动隔离数据目录和服务作端到端复测。
  需要保留生成的原创证明片时设置 `DIRECTOR_CINETIC_KEEP_PROOF=1`（Windows PowerShell 先设环境变量）。
  测试覆盖缺登记、缺解释器、成功匹配与解码、源文件与审批不被改动。

## 依赖、独立命令

Python 3.10+、FFmpeg（含 libx264）和 ffprobe；节奏分析另需 NumPy。选择独立 venv，不修改 Forma Node.js 依赖或全局 Python。基本复盘与可选 FX 分开安装。
 
```bash
python -m venv .venv-cinetic
# Windows: .venv-cinetic\Scripts\activate
# macOS/Linux: source .venv-cinetic/bin/activate
python -m pip install -r integrations/cinetic-studio/requirements-core.txt
# 要使用 FX 才安装：
python -m pip install -r integrations/cinetic-studio/requirements-fx.txt
# 完整字体/高阶工具需要 requirements-full.txt，未在本机完整验证。
```

在 Forma 根目录运行（确保输出目录存在，文件名不重复）：

```bash
python integrations/cinetic-studio/upstream/scripts/tempo.py work/your-film.mp4 --out work/pace.json --tail 1.2
python integrations/cinetic-studio/upstream/scripts/review.py work/your-film.mp4 --fps 24 --seconds 16 --size 1280x720 --out work/cinetic-review --at 2 6 10 14
python integrations/cinetic-studio/upstream/scripts/fx_preview.py --sheet work/fx-sheet.png --width 480
python integrations/cinetic-studio/upstream/scripts/fx_preview.py --case transfer --movie work/fx-transfer.mp4 --width 480
```

视频规格参数是《伴光》的演示值，不是所有项目默认值，请替换成真实交付规格。review 可按要求额外使用 --web 等检查，错误应报告而非强行改标签。FX 代码见 upstream/references/effects.md。素材许可与交付用途独立记录；仅使用授权本地或原创音频，未打包录音。
 
## 证据和边界

evidence/ 下的实测是本次独立环境的结果，不等于 Forma 服务已运行或用户现场已验收。导入后保持现有记录，不覆盖同 slug 的用户版本。examples/ 给出可选能力匹配样例，供规划器显式选择；未改变 Forma 默认的能力匹配逻辑。

## 可选机器探针及 FX PNG 序列入口

从项目根目录运行（使用前述独立 Python 环境）：
```sh
python integrations/cinetic-studio/cli.py probe studio
python integrations/cinetic-studio/cli.py probe review
python integrations/cinetic-studio/cli.py probe fx
python integrations/cinetic-studio/cli.py render --before work/a.png --after work/b.png --effect split --frames 48 --output work/fx-frames
```
probe 校验 25 个上游文件 SHA-256；Studio 仅核实 Skill 可读，不将其伪装为自动导演；Review 不替换已有 scene-review 局部对照正式入口。FX 支持原上游 split/coarse_cut 两个固定效果，V1 只接受等尺寸不透明 8-bit RGB PNG（不接受任意 Python/命令/着色器），限制画幅、帧数和总像素量；输出新目录 PNG 序列及 SHA-256/端点/随机取帧一致性回执。RGBA 和其余效果仍可通过原模块手动使用，不冒充已由 V1 自动覆盖。

2026-12-27 云端测试：Studio 25 文件通过；Review 正式 E2E PASS（90 帧，原案跳切变化峰值 .23003，连续候选 .11275，检查缺登记/依赖和未改原片/批次）；FX OpenCV 4.12.0 / NumPy 2.3.5，两种实际各 48 帧、480×270，端点像素完全一致、同时间重取一致、全部 PNG 解码一致，见 receipts。独立 V1 不代表正式工作台所有能力路径已启用，也不默认安装。
