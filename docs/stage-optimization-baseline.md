# 八阶段优化基线与验收标准

本文冻结 Stage 4B 的阶段优化口径。它只补结构缺口、放大片型长处，不规定视觉皮肤、主题或色板。实现真源是 [`shared/film-type-stage-hints.mjs`](../shared/film-type-stage-hints.mjs)；运行时仍从 [`runtime/local-assist.mjs`](../runtime/local-assist.mjs) 按需注入。

## 核心对齐规则

1. **只修结构弱点、放大长处。** 提示只谈因果、信息顺序、可读、工序、证据和交付门槛。不得锁定 `styleCard`、主题、材质皮肤或色板。
2. **稀疏挂载。** 只在真实缺口存在的 `(film_type, stage)` 格子写入提示；其余格子保持空白，接手说明与未配置时完全一致。
3. **有效才留存。** 候选提示只有在前后成片对照证明弱点已修、长处仍在，并且拿掉试样皮肤后仍可自由改风格，才可保留。
4. **一手经验闭环。** 真实渲染、审片、返工和交付中得到的教训，直接作为下一轮优化的一手输入。每一轮优化都必须用完整成片验收：`ffprobe`、关键帧检查，以及 1:1 私信交付。

## 八阶段稀疏基线

未列出的片型在该阶段不挂提示。`other` 与未知片型一律不注入。

| 阶段 | 挂载片型 | 结构规则 |
| --- | --- | --- |
| `script` | `explainer`、`data-story`、`social`、`teaser`、`brand`、`creative-short` | 先写观众能复述的因果或信息顺序，再进入画面。 |
| `visual` | `data-story`、`social`、`launch`、`feature-demo`、`engineering-process`、`teaser`、`brand`、`creative-short` | 每镜只承担一个可见变化，落点可核对。 |
| `direction` | `explainer`、`teaser`、`launch`、`music-video`、`creative-short` | 动作、切点和声音只在有语义的接点对齐。 |
| `production` | `data-story`、`engineering-process`、`feature-demo`、`social` | 按冻结场景制作，先验证代表镜头的结构是否成立。 |
| `reverse` | `explainer`、`data-story`、`launch`、`creative-short`、`social` | 单品类结构规则写入本表对应格子；跨品类手法进入 `catalog.json`；永不收录原片皮肤。 |
| `revision` | 通用规则；稀疏护栏：`engineering-process`、`social`、`explainer`、`data-story` | 区分技术缺陷与方向变更；只做局部修复；绑定新批次证据；不得沿用过期 `checks`。 |
| `review` | 三层分离；稀疏可观察问题：`explainer`、`data-story`、`feature-demo`、`teaser`、`engineering-process`、`creative-short` | 先客观技术检查，再片型弱点/长处的可观察核对，最后才是人工审美与风格判断。`shared/master-review.mjs` v2 遇到空白、缺失或过期证据时记为 `pending`。 |
| `delivery` | 通用硬门槛；稀疏检查：`social`、`teaser`、`music-video` | 独立渲染目录；`ffprobe` 确认非零时长的 H.264 `yuv420p` + AAC，以及目标分辨率、帧率和时长；关键帧审计；1:1 私信交付。 |

`review`、`revision`、`delivery` 继续与 `searchDirector`、`stage_style` 隔离。阶段提示可以注入这三阶段的接手说明，但不得因此打开检索或阶段风格钉选。

### `script`

- `explainer`：先写为什么值得关心，再拆步骤；文字与旁白不复述同一句。
- `data-story`：每个数字先写出处，一次只论证一个对比或转折。
- `social`：第一秒给出可复述信息，无声也能看懂，结尾回扣开头。
- `teaser`：只交代悬念所需的最少信息，关键揭示留到一瞥。
- `brand`：围绕一个只有该品牌才有的画面想法写经历，不编造客户、数据和奖项。
- `creative-short`：先写一句观众能复述的点子，再落实成可见动作与后果。

### `visual`

- `data-story`：一次只让观众看一个对比，用比例、聚焦或形态变化揭示关系。
- `social`：第一帧就有画面信息，文字放在手机安全区且单帧可扫读。
- `launch`：开头先认出产品或真实界面，再指向一个卖点。
- `feature-demo`：一个镜头只讲一个操作，步骤停得住、看得清。
- `engineering-process`：先建立贯穿全片的定位基准，再按承托与安装顺序安排可见接触。
- `teaser`：画面只露一部分并保留统一母题，蓄势段留白，关键揭示只给一瞥。
- `brand`：先定一个可辨认的品牌意象，后续镜头围绕它展开。
- `creative-short`：用具体物件建立预期，关键动作让设定成立，后果留在画面里。

### `direction`

- `explainer`：各元素按自身时间尺度运动，只在语义相关的关键事件处对齐。
- `teaser`：镜头与声响在蓄势段错位或留白，只在揭示一瞥处合拍。
- `launch`：产品动作先发生，提示跟注释点走，在结果处停住。
- `music-video`：剪辑跟着节拍但不要每拍都动，副歌前留出静止或减法段落。
- `creative-short`：关键动作发生后再切，让观众看清触发与后果。

### `production`

- `data-story`：核对每个数字与出处一致，对比动画完成后仍能读出变化前后。
- `engineering-process`：按冻结工序制作，接触与落位必须可见。
- `feature-demo`：用真实界面重建操作，假数据不得冒充结果。
- `social`：按目标画幅检查安全区与无声可读，第一秒不得被片头占用。

### `reverse`

逆向流程边界：单品类结构规则进入 `film-type-stage-hints.mjs`；跨品类手法进入 `catalog.json`；永不把原片皮肤写成可复用规则。

- `explainer`：只提炼因果顺序与信息层次。
- `data-story`：只提炼数据如何对照、聚焦和收束结论。
- `launch`：只记录产品如何被认出、卖点如何被指向。
- `creative-short`：只提炼设定、动作与后果的因果链。
- `social`：只提炼第一秒信息、安全区与无声可读。

### `revision`

通用规则适用于所有返工：先判断是技术缺陷还是方向变更；只改被指出的局部；新批次重新取证；旧 `checks` 不得复用。

稀疏护栏：

- `engineering-process`：只重做被指出的工序或接触，不改未点名的基准。
- `social`：只修被指出的第一秒、安全区或无声可读问题。
- `explainer`：只修被指出的因果缺口或图文重复。
- `data-story`：只修被指出的出处、对比或结论跳跃。

### `review`

三层分离：

1. 客观技术检查：文件、时长、音画、冻结要求和批次证据。
2. 可观察的片型弱点与长处：只问画面上能核对的问题。
3. 人工审美与风格判断：不由自动检查代判。

稀疏可观察问题：

- `explainer`：静音能否跟上因果、文字是否没有复述旁白？技术检查、可观察核对和人工判断分开记录。
- `data-story`：每个数字能否指出出处、一次是否只出现一个对比？技术检查、可观察核对和人工判断分开记录。
- `feature-demo`：每步操作是否停得住、看得清，结果是否来自真实画面？技术检查、可观察核对和人工判断分开记录。
- `teaser`：是否仍留有未揭完的悬念、关键揭示是否只有一瞥？技术检查、可观察核对和人工判断分开记录。
- `engineering-process`：能否按同一基准看清承托与安装顺序？技术检查、可观察核对和人工判断分开记录。
- `creative-short`：不用解说能否看懂点子、后果是否留在画面中？技术检查、可观察核对和人工判断分开记录。

`masterReview()` v2：通过项必须带非空证据；同一检查若同时失败，仍为 `pending`；失败或升级进入 `retest`。新批次不得沿用旧成片结论。

### `delivery`

通用硬门槛：

- 使用独立渲染目录，不覆盖上一批成片。
- `ffprobe` 确认视频为 H.264、`yuv420p`，音轨为 AAC，时长非零，分辨率、帧率和时长符合目标。
- 抽查关键帧，确认主体、文字和接点仍可读。
- 以 1:1 私信交付成片与证据，等待人工验收。

稀疏检查：

- `social`：核对竖屏或方形画幅、安全区和无声可读。
- `teaser`：核对成片没有把悬念讲完，日期或去向仍在结尾。
- `music-video`：核对音轨完整、节拍接点可复查，副歌前仍有减法段落。

## 可测量的前后验收清单

每一轮优化至少留下这些证据：

1. `runAssist(brief)` / `projectAssist(...)` 阶段注入单测：目标 `(film_type, stage)` 命中原文提示；非目标片型、未配置格子、缺失或未知 `film_type` 的 `instruction` 与基础 `instructions[stage]` 完全一致。
2. `masterReview()` v2：空白、缺失、失败或过期证据保持 `pending`；失败或升级进入 `retest`。
3. [`tests/fixtures/retrieval-golden.json`](../tests/fixtures/retrieval-golden.json) 零误报：`must_not_include` 不得出现在检索结果中。
4. 完整成片前后对照：同一目标下比较修改前后的 MP4，附 `ffprobe` 与关键帧证据；拿掉试样皮肤后仍须能自由改风格。未跑成片对照时，不得把候选提示写成已验证留存。

Stage 4B 落地时，单元测试、黄金检索和接口回归必须通过。成片前后对照属于提示留存门槛，不在未实际渲染时宣称已完成。
