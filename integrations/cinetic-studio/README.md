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
