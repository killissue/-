# OpenDesign 架构参考

> 来源：nexu-io/open-design｜锚点：59e4f2a（2026-11-13）｜许可证：Apache-2.0（复用保留许可证与归属，商标不在授权内）
> 核查等级：源码级；例外——守护进程的运行时注册表实现与提示拼装顺序只读到 README 架构图与目录结构，属文档级。
> [本机设计系统契约与许可](../../library/design-systems/)

## 定位

本地优先的设计工作台：自身不带模型，把技能、设计模板、设计系统拼装成提示词，驱动用户机器上已装的编程智能体 CLI，在受管项目目录里产出真实文件，预览跟着文件走。

## 内容体系：目录即注册表

- 三轴分开注册、互不混装：`skills/`（功能技能）、`design-templates/`（产物形状：原型/deck/图片/视频…）、`design-systems/`（品牌包），外加第四轴 `craft/`（品牌无关的通用工艺规则）。
- 注册靠扫描目录与锚点文件完成，不另维护一份总清单数据库；实体自带元数据，新增一个文件夹即新增一个实体。
- craft 按需注入：技能在 frontmatter 里点名需要的 craft 文件，拼装提示词时只注入点到的，不全量塞入。

## SKILL.md 协议

- 基础格式即通用 Agent Skills 格式（name / description / triggers），任何兼容宿主可读。
- 私有扩展全部收进单一命名空间键（`od:`）下：mode、surface、scenario、preview、design_system.requires、craft.requires 等；不污染通用字段，老技能零改动可收录。

## DESIGN.md 契约（双轨）

- 一个品牌 = 一个文件夹：`DESIGN.md` 是给智能体读的散文契约，固定九节（视觉主题、颜色、字体、间距网格、布局、组件、动效、品牌语调、反模式）。
- 机器侧另配 manifest（发现层）与编译后的 tokens 文件，契约由 TypeScript schema 强制校验，另有默认值兜底与漂移守护检查。
- 口径：散文给智能体理解，schema 给机器验证，两轨并行、互不替代。

## 运行时与驱动

- 守护进程（Node + Express + SQLite，仅绑本机）维护运行时注册表（二十余个智能体 CLI 定义），执行时以子进程方式在受管项目目录中启动选定的 CLI。
- 系统提示词的拼装顺序：当前技能正文 + 激活的设计系统契约 + 技能点名的 craft 文件。
- 对外三件套：HTTP API、`od` 命令行（全命令支持 JSON 输出）、stdio MCP 服务器（一条命令为十余种智能体装好配置，外部智能体经 MCP 按名读项目活文件，而非导出压缩包回传）。

## 插件包格式

- 目录锚点文件声明 specVersion、名称、版本、kind、taskKind、mode、capabilities、inputs 与技能路径；载荷按类型携带 SKILL.md / 模板 / DESIGN.md。
- 能力声明遵循最小授权：受限安装默认只给提示注入权限。

## 导演台已借鉴

目录即注册表与三层索引（getIndex）、DESIGN.md 九节契约与 158 套设计系统库、任务包按路径引用契约文件。
