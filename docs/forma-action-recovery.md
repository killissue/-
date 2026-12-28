# 场景、双池和交付的操作指南

## 从小目录定位动作

运行以下命令前，在仓库根目录启动本地服务。第一行仅返回分组与数量。第二行返回组内摘要，结果有下一页时，将 nextOffset 作为下一次的 --offset。单动作查询包含请求与响应结构；一侧超过 8KB 时默认折叠为顶层字段与子动作清单，完整契约用 actions --name <动作名> --schema full 取回。需要旧版全目录结构时使用 actions --schema。

```sh
node scripts/director.mjs actions --groups
node scripts/director.mjs actions --group runs --limit 8 --offset 0
node scripts/director.mjs actions --name activateRunPool
node scripts/director.mjs actions --group scenes --schema --limit 2
```

直接请求 GET /api/actions 时，保留原有 name 和 schema 查询参数。groups=1 列出组，group、limit、offset 选择动作。limit 范围为 1 到 100。只对当前页构造 schema。

## 新建或修改场景

新建示例中的 12 应换成项目编号。

```json
{"project_id":12,"intent":"先看清手的动作，再把注意力引向灯塔"}
```

更新时加上数字 id，只传需要变更的字段。保存请求使用 intent，冻结任务包保留 why 和原有地址。顶层字段拼写错误时会列出键名，修正后再提交。

## 双池未命中时如何继续

1. 用 planRunSteps 拆分小目标，使用 claimRun 领取。两者可互换顺序。执行单处于 claimed 或 running 即可使用双池。用 updateRunStep 把实际执行的叶目标设为 running。
2. 用同一 run_id 和 key 调用 activateRunPool。想象池与审查池按 core 设计标准的触发词召回。需要经验时另用 lessons 检索。
3. 元素为空时查看 hint。尚未记录结果才可换 task、scene_id 或字符预算重试，审查绑定批次保持不变。完全相同的请求只会返回原快照。命中或交过结果后需要新目标才能另开一轮。
4. 审查池需引用命中编号。想象池也可自由提出假设，无论是否命中都可以把下例作为 recordRunPoolResult 的 result，外层仍需 run_id 与 key。审查池不能使用 @free。没有发现可提交空数组，在 conclusion 中描述实际情况。提交后再完成叶目标。

```json
{
  "pool":"imagination",
  "hypotheses":[{
    "element_id":"@free",
    "proposition":"字幕晚六帧出现",
    "mechanism":"给手部动作留出单独的观看时间",
    "expected_effect":"观众先看到手指方向，再读到地名",
    "verify":"用同一镜头试演两版，记录首次注意到手势的时刻",
    "tradeoff":"可用阅读时间缩短六帧"
  }],
  "conclusion":"标准库未命中，先做两版短样对照。"
}
```

## 交付与验收

- 普通执行单保留制作完成和人工验收分开的流程。有交付批次时，结单输出必须来自最新批次，所有视频均须列入，可省略附属证据。可传 from_batch_id 防止审片期间批次变化。
- 在分镜页的「自定义执行单」勾选「须先验收最新批次才能结单」，或创建时传 require_batch_review=true，可把严格要求冻结到本单。此时必须先交付批次并由用户确认。追加新批次后需要再次确认。该开关无法在 completeRun 中临时关闭。
- 已结单的普通任务可以在审片页补记确认，审计记录保留首次确认时间。getRunBrief 在补验时返回 review_state=late，历史产物错配时返回 mismatch。历史原始批次不改写。
- 该检查比较产物引用，媒体技术验证沿用原逻辑。请为新版本使用新文件名。人工验收应由用户操作，本地单用户应用沿用现有访问权限。

## 素材与仓库同步

设计资料库和声音采样库按当前页核对本地文件。缺失或零字节显示「未同步」，暂时无法检查显示「状态未知」。不自动下载或删除素材。全目录可运行以下命令。

```sh
node scripts/director.mjs resources --audit
```

同步两端都有 Git 历史时，在源端核实本地 main 已更新。把下例 BASE_SHA 换成接收端已有、且属于源端 main 历史的提交。省略 BASE_SHA 会打包本地 main 的全部提交历史，请按需要选择。

```sh
node scripts/sync-bundle.mjs work/forma.bundle BASE_SHA
```

传输这一个文件后，在目标仓库确认当前分支与工作树，先核对包中提交。确认要更新本地 main 时，切到 main 并仅允许快进合并。

```sh
git status --short --branch
git bundle verify work/forma.bundle
git bundle list-heads work/forma.bundle
git fetch work/forma.bundle refs/heads/main
git log --oneline HEAD..FETCH_HEAD
git merge --ff-only FETCH_HEAD
```

只同步 Git 已跟踪的内容。未提交改动、本地数据库、忽略的素材和 Git LFS 外部对象需单独保管。若目标端无提交历史，可用全量包执行 git clone -b main work/forma.bundle forma-copy。
