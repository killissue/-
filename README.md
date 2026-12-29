# Forma

Forma 是本地视频创作工作台，把项目文案、草图、AI 执行进度、成片审片和逐帧批注放在同一处。

## 三分钟启动

需要 Node.js 22。在工程根目录执行：

```sh
npm install
npm run build
npm start
```

然后打开 [本地 Forma](http://127.0.0.1:18735/)。默认首页是「今天」。端口、数据目录和资源包下载源可从 [`.env.example`](.env.example) 复制为 `.env` 后修改。Windows 也可选用 `./Start-Director.ps1` 启动并打开工作台，用 `./Stop-Director.ps1` 停止。

| 入口 | 用途 |
| --- | --- |
| [今天](http://127.0.0.1:18735/?module=overview) | 默认首页：写想法、看待办、进入审片批注 |
| [项目](http://127.0.0.1:18735/?module=projects) | 管理目标、文案、历史版本和文字批注 |
| [工作台](http://127.0.0.1:18735/?module=runs) | 预览当前批次，逐帧定位，在当前帧或画面位置写批注，查看回应和对照 |
| [批注信箱](http://127.0.0.1:18735/?module=mailbox) | 查看各项目待处理的审片和文案批注，打开原批注或文稿 |
| [设计画布](http://127.0.0.1:18735/?module=design&designView=sketch) | 从新建项目或工作台打开，画关键帧草图、关联参考帧或段落并提交预演 |
| [剧情影棚](docs/剧情影棚.md) | 在三维空间摆场、排演员和机位；人工与 AI 编辑同一份可保存的场景 |
| [收藏](http://127.0.0.1:18735/?module=capabilities&resource=design&collection=mine) | 搜索、播放和管理已收录的成片、静帧与草图组合 |
| [设置](http://127.0.0.1:18735/?module=settings) | 调整界面和播放偏好，管理数据、备份和日志 |

[参考片逆向与按需分析](docs/轨迹复演.md) 支持播放、画面标注和导出 Skill。[画面与剧本风格](docs/逆向风格.md)分别提炼、查看和安装，短段运动分析由 AI 按需调用。

在「预览与标注 → 审片布局 → 修改前后对照」核对同一镜头的短片或草图修订。[参数试验与局部验证](docs/局部试演.md) 由 AI 在后台执行。[动效编排](docs/动效编排.md)提供冲击联动、跨镜头形态继承和解析粒子，可用《脉冲》短片复测。

在文案页用「全部项目」旁的「项目信息」「设计系统」「色板」管理项目。AI 可以通过 getProject 读取下一步建议。

普通制作单会冻结当前分镜。没有场景时，先录入分镜或明确写下无需分镜的具体理由。输出标准分镜表时可自动补入空白规划，详见[分镜交付与接手](docs/context-handoff.md#分镜交付与接手)。

审片时暂停并标注画面，AI 读取批注时会[自动取帧和对照](docs/指定帧预览.md)。 [调试模式关节复测](docs/调试模式关节复测.md) 用固定姿态和像素证据自动运行有限轮试验。

视觉规划、评价与复盘、方案对比也可从审片的「工具与资料」打开。关闭工具窗会回到当前批次和播放帧。

## Codex 接手

[动作目录、双池未命中、批次验收与离线同步](docs/forma-action-recovery.md)

在 Forma 目录先读 [AGENTS.md](AGENTS.md)。用 `index` 确定当前项目或执行单编号，再按任务读取摘要和特定资料。

```text
node scripts/director.mjs index
node scripts/director.mjs context --project <项目编号>
node scripts/director.mjs search --query "动作节奏"
node scripts/director.mjs context --run <执行单编号>
node scripts/director.mjs inbox --run <执行单编号>
node scripts/director.mjs actions --name <动作名>
node scripts/director.mjs lessons --query "具体问题"
node scripts/director.mjs resources --query "素材或工具"
```

`context` 读取已保存的目标、工具及结果，`inbox` 读取新增或改版的批注。执行单编号和工具可用状态以本机查询为准。查运行状态用 `node scripts/director.mjs health`。

建单前用 `context --project` 获取本地整理的创作阶段、规划差异、资料和当前指引。只看某场可加 `--scene 场景ID`。已有分镜表用 `storyboard --project 项目编号 --file shots.md` 先同步，再建单。见[接手与自动同步](docs/context-handoff.md)。

领取执行单后优先使用 `node scripts/director.mjs produce --run 编号 --output deliverables/新文件.mp4 -- 渲染程序 参数`。程序须写入同一新路径。单镜加 `--scene 镜号`。制作入口核对工程、记录执行结果、登记技术检查和待审批次。导入参考片后后台分析画面，交付的可复用产物归入工程缓存，索引中的 maintenance 提示巡检结果。

在「能力与资料」的设计资料库或 Skill 列表点星标可收藏，再用「已收藏资料」或「仅看已收藏 Skill」查看。资料和能力选择器优先显示符合当前筛选的收藏，组内保留使用次数排序。收藏保存在本机，不会自动选用资源或增加使用次数，也不与审片媒体收藏混在一起。

审片或设计画布的时间轴末端点「>>」可多留 5 秒编辑空间。可在空白位置开始新片段，也可显式延续上一片段。草图预演保留成片内部的空档，但不导出尾部预留；已交付的视频和批注仍绑定原批次。原批次若没有可关联的草图，会打开独立补画草图，不会把原视频自动拆解或拼接。 从有冻结草图的审片批次打开画布时，可查看该批次的只读草图，或继续编辑当前草稿；两者版本不同会明确标出，不会把编辑写回旧批次。

## 文档

| 需要查找 | 文档 |
| --- | --- |
| 项目色板、选取与 JSON 导入 | [色板导入规范](docs/project-palette.md) · [完整示例](docs/examples/project-palette.json) |
| 动作归属、新模块登记、兼容检查和回退 | [架构整合与功能治理](docs/forma-architecture.md#06-扩展与维护) |
| 系统架构、数据流和源码位置 | [当前系统架构](docs/架构评估与优化.md) |
| 接手续做、读取摘要和批注 | [执行单上下文接手](docs/context-handoff.md) · [AI 直接改稿、编排和预览](docs/context-handoff.md#ai-直接操作创作稿) |
| 设计画布、候选和设计契约 | [设计空间](docs/设计空间.md) |
| 设计系统统一管理（技能、工具、模板、算法、数据） | [设计系统综合体方案](docs/设计系统综合体方案.md) |
| 随附的设计底座与可选官方参考 | [设计系统索引与安装说明](library/design-systems/README.md) |
| 审查池归因、趋势审查与优势沉淀 | [审查池系统归因与能力进化机制](docs/审查池系统归因与能力进化机制.md) |
| 后续任务、代码评审处理状态与实施顺序 | [后续任务路线图](docs/后续任务路线图.md) |
| 经验怎样检索、何时进入任务包 | [经验资源库检索](docs/经验资源库检索.md) |
| 资源检索和复用 | [本地资料库](library/00-资料包说明.md) |
| 按需资源包、GitHub Releases 与离线导入 | [资源包分发](docs/resource-packs.md) |
| 区分角色动作和纸片舞台 | [动画包索引](docs/动画包.md) |
| 三维剧情影棚、媒体工具和诊断 | [剧情影棚](docs/剧情影棚.md) · [渲染方向 V7](docs/render-direction-v7.md) · [V8 产品化](docs/render-direction-v8.md) · [本地媒体工具](docs/本地媒体工具.md) · [LCI 贡献诊断](docs/LCI本地能力诊断.md) |
| 历史研究、初次迁移和清理状态 | [架构参考库](handover/architecture/INDEX.md) · [原始交接](handover/00-交接说明.md) · [旧工程收敛记录](docs/项目收敛与清理.md) |

## 本机维护与恢复

- 业务数据库为 `data/app.db`。运行中用 `node scripts/director.mjs backup` 创建一致性快照，备份在 `data/backups/`。界面的 JSON 导出用于迁移，导入会替换当前业务数据，导入前会自动备份。
- 视频、静帧和其他交付文件在 `deliverables/`。迁移整套应用时先停止服务，一并保留 `data/`、`deliverables/`、`library/` 和 `handover/`。数据库中的文件引用需要对应文件。首次启动加载预置数据。需要回看历史交接时，从「设置 → 数据管理」显式导入交接 JSON。受控修改的文件快照保存在本机 `data/change-snapshots/`，不会随 JSON 导入恢复。
- 服务只监听本机回环地址，未配置开机启动。服务错误详见 `data/server-error.log`，操作日志在「设置 → 日志」。

### 测试与临时目录

单元测试和界面冒烟测试共用 `scripts/lib/test-work.mjs`。新测试使用 `testDir("用途的英文短名")`，每次调用都得到独立目录。每个测试进程只回收自己创建的 `work/test-run-xxxxxx/`。异常结束或 SQLite 文件被占用时，等进程退出、文件解锁后可执行以下命令。

```sh
npm run clean:tests -- --preview
npm run clean:tests
```

默认清理只处理带有效归属标记且所属进程已退出的目录。旧版目录缺少标记，需先结束旧测试，用 `./scripts/clear-cache.ps1 -Legacy -Preview` 核对路径，确认均为临时数据后再运行 `./scripts/clear-cache.ps1 -Legacy`。正式数据、成片、暂存变更和历史验收记录分别保存在 `data/`、`deliverables/`、`work/stage-*/` 与 `docs/verification/split/`。新验证摘要和日志成对写入 `work/verification/split/`，只在本机保留最近 10 组。

### 依赖管理

在工程根目录用 PowerShell 运行 `./scripts/dependencies.ps1` 检查依赖，或指定范围。

```powershell
./scripts/dependencies.ps1 -Scope Core
./scripts/dependencies.ps1 -Install
./scripts/dependencies.ps1 -Install -Scope Render
./scripts/dependencies.ps1 -Install -Scope All
```

`-Install` 默认只补齐主应用依赖。`-Scope Music` 同时处理共享媒体工具，`-Scope Render` 补齐正式 MP4 渲染所需的主应用、媒体和 Remotion；`-Scope Experiments` 在此基础上再装实验样例依赖（旧命令仍可用）。检查会列出各组的绝对路径、可见的系统工具以及路径或版本问题，并在选定范围存在缺项时返回退出码 1。

| 范围 | 安装位置 | 依赖 |
| --- | --- | --- |
| `Core` | `node_modules/` | 主应用、构建和测试，包括 Bun 与可选的旧 PixiJS 草图渲染 |
| `Media` | `integrations/media/node_modules/` | 独立的 FFmpeg 和 FFprobe |
| `Music` | `integrations/librosa/venv/` | librosa 及其 Python 依赖，使用独立虚拟环境 |
| `Render` | `integrations/remotion/node_modules/` | 草图和可编辑合成的 Remotion 导出，可选 |
| `Experiments` | `experiments/dual-engine-shot/node_modules/` | 实验渲染的 Remotion、Three.js 等 |

npm 组按各自的 `package-lock.json` 安装，librosa 按 `integrations/librosa/requirements.txt` 安装。Node.js、npm、Python 和浏览器由系统提供。正式导出、实验组和主应用分别使用各自的锁文件，共用媒体组的 FFmpeg 和 FFprobe。已在旧实验目录装过 Remotion 的用户，如需正式导出，更新后运行一次 `-Install -Scope Render`；只使用工作台无需安装此组。媒体下载使用当前命令行代理，也可读取 Windows 的代理设置。

二维草图默认用 SVG：画布、动画预览、静帧和后台草图视频共用绘制组件，运动仍由 GSAP 计算。独立二维地图、图表与线稿优先保留 SVG 路径；照片与粒子可作为独立图层合成。产品可见厚度或需要真实空间表达时先建三维模型，默认 Three.js，合成时再叠 SVG。用 `node scripts/director.mjs render-stack --intent <JSON>` 选型，详见[上下文交接](docs/context-handoff.md)。剧情影棚仍用 Three.js。旧 MP4 不变；需要用旧方式重渲不含材质、纹理或基础 3D 元素的草图时，可显式传 `--renderer pixi`。

主应用的三维后处理需要 `postprocessing` 满足同级依赖，`@tweakpane/core` 供类型检查使用。重建纸张着色器时才需要 `integrations/paper-shader/` 的 glslify，重建上游 UI 示例时才需要 `integrations/aura-clash-ui/upstream/` 的 esbuild 和 PostCSS。这两组工具按各自目录的锁文件独立安装，不在上述 `All` 范围内。

项目不再内置本地文案配音引擎。可以导入外部录制或生成的音频，既有配音、视频和批次不会被删除。

```powershell
./scripts/dependencies.ps1 -Install -Scope Core
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\Start-Director.ps1 -NoBrowser
```

前端修改后重新构建，服务端修改后重启服务。业务回归使用独立临时数据库。
