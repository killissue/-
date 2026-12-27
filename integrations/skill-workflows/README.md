# 四项项目原生 Skill 的按需调用

本目录为现有工作台入口的使用与实证说明，不是新的技能注册表。保持原能力 ID、契约、手动选用与验收边界。所有样例均为虚构测试，不含用户的文案或素材。

| 能力 | 真实入口 | 证据 | 保留原因 |
|---|---|---|---|
| 审片返工验收 `director-revision-check/revision-verify` | `.agents/skills/director-revision-check/SKILL.md`、`node scripts/review-revision.mjs prepare/verify` | `node tests/review-revision-skill-e2e.mjs`（指定 DIRECTOR_TEST_BUN） | 专门以批注、原件及要求版本锁定返工，不等同通用视频导出检查 |
| 视频字体与构图 `director-video-typography/typography-guidance` | `.agents/skills/director-video-typography/SKILL.md`、原有 Python 字形检查脚本 | `typography-reference-evidence.json`；`typography-sample.py` | 文字参与构图，暴露缺字、裁切与安全区域问题，不等同字幕渲染器 |
| 文案初稿改写 `rewrite-video-draft/draft-guidance` | 文稿选段 → 追加 Skill → 明确诊断/改写 → 在线模型 | `tests/bundled-draft-skill.test.ts`、`runtime/text-assist-skills.ts` | 选段情绪提取与叙事提案；实际写稿而非分镜渲染。离线模型不可冒充已用 Skill |
| 基础审查 `the-master-prompt/review-checklist` | 原 `getRunBrief` / `getRunExecutionPlan` 中 `master_review` | `tests/master-review.test.ts` | 引导下一步复测及冻结任务的审查；已是本体策略，目录仅供按需查阅，不重复执行 |

## 按任务路由，勿全局自动注入

- 在已登记的能力中，以对应契约选择制作步骤；需要的输入尚未存在时先补齐，不将目录可见视为执行成功。
- 审片与字体按需登记：服务运行后 `node scripts/register-capabilities.mjs director-revision-check director-video-typography`。注意脚本会更新同 slug 记录；先检查是否已有用户自定义版本，若有，不覆盖。
- 初稿与基础审查随原项目启动时登记，删除自定义目录记录不会改变基础审查本体策略。
- 技能使用标签只在确实读取并用于当前任务、或实际执行工具之后附上。技术实测与人工确认分开。不要因为 AI 执行了某条规则便把用户验收标为完成。

## 字体可重复最小验证

需要 Python、Pillow、fonttools，以及自己有权使用的字体。不会下载或安装字体/依赖，也不用改写真实稿件。

```sh
python integrations/skill-workflows/typography-sample.py --font /your/font.ttc --index 2 --out work/typography-sample
python .agents/skills/director-video-typography/scripts/font_check.py work/typography-sample/proposed.json
```

样例生成原画与三组实字形渲染（同字体、同基线及字号）：合理位置、越界排版、缺字反例，分别得到报告退出码 0、1、1。参考测试使用 Noto Sans CJK 简体中文 TTC。字体不随包分发；Windows/macOS 可用自己的中文字体并选择对应 TTC 索引。脚本在选定字体无法覆盖中文时明确失败，不伪造通过。

实际项目仍需查看无字/有字对照、关键主体、阅读顺序、完整稳定停留与成片解码后的字形。检查脚本不覆盖整段视频、不检验字面塑形、本机浏览器字体回退、画面遮挡或主观品质。

## 审片原有端到端验证

```sh
DIRECTOR_TEST_BUN=./node_modules/.bin/bun node tests/review-revision-skill-e2e.mjs
```

需 FFmpeg/FFprobe、libx264、项目 Bun 及本地服务允许监听临时测试端口。测试独立数据库，生成色彩图案与正弦测试信号，不改实际项目。包括锁定原批次、错误帧率/掉音、音轨时间偏移、旧版本失效的拒绝与合格的局部画面调整。合格输出仍保留「画面改动与保留项」为 manual。复用原批次验证脚本和工作台 API，而不是另设审片系统。

## 在线文稿与内置审查

```sh
bun test --timeout 30000 tests/bundled-draft-skill.test.ts tests/master-review.test.ts tests/review-revision-skill.test.ts
```

测试证明项目正文按需加载、未选择不会注入、用户自定义记录不被覆盖、执行单审查默认生效而不依赖能力目录、不能凭手填实测或跳过升级流程。在线模型输出质量需要配置真实模型与文稿后另外验收；此测试不会调用在线模型，不修改真实文稿。
