# 二维纸片烘焙技术路线（paper-stage 恢复 V1）
独立于三渲二人物路线，沿用用户旧的能力 12；**不是新增通用动画引擎**。

## 来源与边界
- 历史 commit 030c4a8d614bd4d99570de1744fd86707015d667 收录原 paper-stage-pack 1.4 印刷层逐字摘录 legacy/print-fx.js 和用户定版默认值。原代码依赖 Canvas 2D、clamp、fbm。完整 Muse 端包未取得；现阶段独立确定性噪声助手兼容调用，不能宣称与历史全包逐像素相同。
- 原 1.3.3 yaw 6 秒规格、原 1.6 图书馆底板、馆长、小栗、旧书和台面卡已恢复。旧成片工作法按原卡复用，不执行二次材质烘焙。缺失的完整底板绘制器、yaw 条带运行时、原始 fbm 等待用户原包核对；本次只使用二维裁切镜头。
- 历史视觉素材中有从公开目录清理的卡片，恢复件在用户授权的本地资料根或单独私有恢复包，不重新写入公开仓库。新原创 SVG 为本集成源码。
- 切边、暗带、投影是对象本地机制；不加全画面纹理遮罩。材质可逐件覆盖或关闭，保留原强预设。

## 数据流
1. 矢量/位图原画（透明）与 feet/eyes/grip/inkBox 元数据。已烘焙老卡保留原始 PNG、阴影和清单。
2. 本地 Canvas 烘焙，轻微局部色素，调用历史 rim/接触暗带算法；仅改变 RGB，透明轮廓固定，关闭通道精确保留底稿。无 feet 不印接触暗带。
3. 每张卡缓存：内容 SHA、规格/锚点、算法/默认值/光向/种子均计入 cache key。第二次运行仅复用通过哈希校验的 PNG；挂接投影为独立层，不逐帧重烘。
4. 绝对帧钟，复用已有 paper-render-relations/relations.py 绑定具名握点、检查重叠和前后关系。原有空间深度接口可按需另启。本次只有二维卡片与作者明确遮挡，不宣称真实三维碰撞。
5. 使用原 paper-stage-story/check.mjs 检查主体动作、实测接触及对应成片哈希；独立验证帧数、尺寸、解码、声画时长；输出为 Rec.709。导出是独立执行的已有离线关系适配器，不意味着已接通影棚 UI 或正式数据库批次。

## 入口
从 Forma 仓库根运行，需项目 Node 依赖、Chromium（可指定 DIRECTOR_DEBUG_BROWSER）、Python Pillow/NumPy、FFmpeg/FFprobe 和 CJK 字体。--assets 指向包含 paper-library-stage/warden/chestnut/book/desk 原件 resource.zip 的授权本地目录，而不是新建重复资产。

    node integrations/paper-bake/bake.mjs work/paper-bake-cards
    node integrations/paper-bake/bake.mjs work/paper-bake-cards
    # 可选：作者提供的新 SVG 纸卡同样走原生烘焙，保留原默认卡。
    node integrations/paper-bake/bake.mjs work/custom-paper --specs /your/local/specs.json --cards /your/local/cards
    python integrations/paper-bake/render.py work/paper-bake-preview --assets /your/local/design-assets --cards work/paper-bake-cards --preview
    python integrations/paper-bake/render.py work/paper-bake-final --assets /your/local/design-assets --cards work/paper-bake-cards
    python integrations/paper-bake/test_bake.py work/paper-bake-cards

候选新样片《遗落的书签》216 帧 / 9s / 24fps / 720×1280。角色为原始动作卡，并不声称本样片已实现连续肢体 IK；需要任意身体动作时按既有能力 11 骨骼接口联动。旧版《今天不罚》已使用恢复的原件重出片，原叙事技术检查通过。
