# 《把光还给夜晚》：Forma 二维剪纸烘焙路线
基准：Forma main bd51db0。时长15秒，360帧/24fps，1280×720，无声。此源包为工作台已有纸片路线的独立、真实可执行样片，并非新增库或取消原纸片默认预设。
在这个版本的 Forma 仓库中，将本包内容解压到 work/three-route-benchmark/paper（保持目录深度），由仓库根运行：

    python work/three-route-benchmark/paper/make_cards.py
    DIRECTOR_DEBUG_BROWSER=/absolute/path/to/chromium node work/three-route-benchmark/paper/bake-story.mjs work/three-route-benchmark/paper/baked
    DIRECTOR_DEBUG_BROWSER=/absolute/path/to/chromium node work/three-route-benchmark/paper/bake-story.mjs work/three-route-benchmark/paper/baked
    bun work/three-route-benchmark/compile-event-tape.mts work/three-route-benchmark
    python work/three-route-benchmark/paper/render_story.py

环境：Node + Forma 已安装 playwright，真实 Chromium 131（或兼容本机 Edge/Chrome）、Python + Pillow + NumPy、FFmpeg/FFprobe。由于云机器 Chromium 包装器缺实际二进制，本次使用隔离的 @sparticuz/chromium@131.0.1 二进制，浏览器、外部依赖不打包。
- make_cards.py 设计原创17张透明矢量卡（地形/小径/植物/月亮/儿童三表情/胳膊/腿/罐/盖/虫）。原基准执行时临时适配了现有 baker 的卡片规格与路径；本维护版 bake-story.mjs 现在只调用原生 baker 的 --specs/--cards 参数，消除复制实现。原历史 printFx 和兼容噪声辅助保持不变。材质按单卡一次烘焙，保留 alpha，无全屏材质层；缓存清单、原始/烘焙 PNG 均可复查。
- render_story.py 调用现有 integrations/paper-render-relations/relations.py 的 PaperRelations.draw，逐帧解析手、罐、盖、困住的虫与光晕锚点，记录实际检查。镜头独立近景 crop、手臂/腿部卡片二维旋转缩放，罐与盖是独立纸片。本片并非骨骼 IK/真实空间物理解算，玻璃由半透明纸卡表现、光晕为局部渐变，不是真光线追踪。没有写入 Forma UI/数据库，也不暗示任意手部抓握均可自动求解。
- story.json 是同题材四段剧情/时钟；relations.json 是冻结关系；anchor-evidence.json 是原始关系回执，baked/manifest.json 是原始材质回执，bake.log/cache.log/render.log 是执行日志，evidence.json 是最终成片哈希、规格及完整解码验收。成片独立提供；源包的 frames 为抽样画面。

V1.2：实际 PaperRelations 按公共捕捉/释放事件生成绑定范围，局部时序和亮度从公共采样清单读取；修改源数据后须重新编译。
