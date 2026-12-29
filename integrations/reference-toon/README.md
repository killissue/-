# Forma 参考图驱动二维动画（可选技术路线 V1）

适用角色叙事、手绘/平涂卡通、情绪表演或带人物的讲解；已有角色画稿，希望精确控制动画时间而非自动生成视频。只按需要选择，可与其他 Forma 路线逐镜混合。不是新增必走阶段，也不指定画风。

## 创作依据（判断，不是流程约束）

- 独立保存原始角色设定（视角、表情、颜色、比例）、同机位动作原画和动作序列。记录身份、来源版本、许可、适用动作及原件，沿用既有资料库，不另建数据库。
- 同镜参照首稿锁定机位、地面与道具；关键姿势要表达动作意图。大的姿态、转向或接触变化应补合适的中间稿，不用整图拉伸代替绘制。蓄力、回弹、眨眼、停顿由表演决定。
- 以现实动作持续时间、真实配音重音、观众读懂的时间共同决定画面和声音，不让快的等慢的；可先做短样再确认镜头。原引擎目标 24fps，常见按两帧换图，非强制。减少无意义等待、滑动、抖动或机械表情。
- 固定配角和道具事实，跨镜核对头身比例、衣发眼嘴、持物、着地、遮挡、色彩与空间关系；局部修复后与原片对照。实际录音素材优先沿用 Forma 声音流程；不强制 Kokoro 或合成音效。技术回执不替代审片和试听。

## 本地环境（显式、可选）

使用上游固定提交 7a4483b8a42da8a548b5bb510c349a2e7f255b46（MIT）。不复制上游引擎/角色图到 Forma，不自动下载、安装或执行来自清单的任意脚本。用户明确授权并自行准备依赖：

    git clone https://github.com/sanskarprajapati/claude-2D-animation.git
    git -C claude-2D-animation checkout 7a4483b8a42da8a548b5bb510c349a2e7f255b46
    python -m venv <本地虚拟环境>
    <虚拟环境Python> -m pip install -r claude-2D-animation/skills/2d-animation/requirements.txt

FORMA_TOON_ROOT 设为上游仓库绝对路径；FORMA_PYTHON_BIN 设为虚拟环境 Python 绝对路径（未设则 python/python3），FFmpeg 与 FFprobe 须在 PATH。Windows 使用 PowerShell 的 $env:...，Unix 使用 export。能力中心只读查文件；显式 probe 校验固定脚本/口型表 SHA256、Python 依赖及 FFmpeg 版本。

    node scripts/creative-tool.mjs forma-route-reference-toon-2d probe
    python integrations/reference-toon/cli.py validate --input work/shot/plan.json
    node scripts/creative-tool.mjs forma-route-reference-toon-2d render --input work/shot/plan.json --output work/shot-render-v1

若缺依赖可继续选择已有路线，或经用户同意准备环境。无图像/视频服务调用；缺画稿须用用户授权的出图工具单独生产。

## 输入契约

同目录资产（直接文件名，PNG/JPEG 或 16bit PCM WAV）与 JSON。每项资产独立记录 id,file,kind,source,license；pose/character-sheet 另有 character 身份。设定图仅作为核对证据，不渲染；姿势与背景必须为 16:9。可使用透明角色姿势图与独立背景，或完整同机位不透明姿势稿。最大 20 秒、24fps/1080p，最多 12 shots/64 assets。首镜从 0 帧开始，每镜至少一张起始稿；所有 at 均为片内绝对帧编号，严格升序。一秒示例（不含素材）：

    {
      "schema": "forma-reference-toon/v1",
      "frames": 24,
      "assets": [
        {"id":"sheet","file":"sheet.png","kind":"character-sheet","character":"hero","source":"作者原创","license":"作者授权"},
        {"id":"a","file":"pose-a.png","kind":"pose","character":"hero","source":"作者原创","license":"作者授权"},
        {"id":"b","file":"pose-b.png","kind":"pose","character":"hero","source":"作者原创","license":"作者授权"}
      ],
      "shots": [
        {"at":0,"background":"#F7EFE0","poses":[
          {"at":0,"asset":"a"},
          {"at":12,"asset":"b","settle":[[600,180,150,3,-8]]}
        ]}
      ]
    }

- background 可为颜色或 kind=background 的资产 ID。
- pose 的可选 settle 是局部回弹引脚 [x,y,r,dx,dy]（1080p 坐标，位移 <40px 且半径三分之一）；不是自动骨骼或任意姿势插值。
- 可选 face：{"mouth":[590,320,44,24],"skin":"#FFFFFF","size":0.38,"rotation":-6,"chart":"plain","eyes":[[516,259,11,27,0],[626,248,11,27,0]]}。mouth 为嘴中心和擦除半径，size 为上游口型表比例、rotation 为角度，chart 可选 plain/happy；eyes 为中心、半径、倾角，仅适合上游简化眼形。每种姿势按实际原画校准，没有 face 的姿势保留原画。
- mouth_events：[{"at":2,"shape":"flat"},{"at":4,"shape":"ah"},{"at":8,"shape":"rest"}]；持续到下一事件，支持任何语言人工指定。形状 rest, flat, smile, uh, eh, ah, laugh, oo, oh, ee, fv, l, worry。
- blinks：[{"at":10}] 触发 6 帧半闭/闭/半闭，需要 pose 有 eyes。非必要可省略。
- audio：最终等长混音 WAV 的资产 ID（kind=mix），可保留现有真实录音与音效。
- 可选 lip_sync：{"voice":"line","at":4,"english_text":"One more cookie."}，voice 指向 kind=voice 已录制 WAV。调用固定 lips.py，按字词长度和响度估算英语口型（非精确音素对齐），输出 word-timing.txt；可与已有等长 audio 混音同用。仅 voice 时上游 mixer 补本地底声、做归一化。英语估算与人工 mouth_events 互斥；无声音可省略。
- 不提交未经许可的肖像/画稿或音频；不写服务密钥。文件不接受路径穿越、符号链接、URL、命令或任意程序。来源字段是可读记录，不代表自动验证许可。

## 接回 Forma

现有 findCapabilityPaths / matchCapabilityNeeds：goal.effect=ext:character-animation，dimension=2d，mode=authored，inputs=["reference-drawing-set","pose-shot-plan"]，output=mp4。缺真实画稿或计划不得声明输入齐全。能力 registered-manual，不锁定场景。

输出新目录 scene.mp4、contact.jpg（实际视频抽帧）、source/plan.json 与原画/声音快照、mouths.json、必要时 word-timing.txt 和 mix.wav，以及 evidence.json。回执记录固定引擎版本、源/输出哈希、帧数、媒体流、完整解码与未应用口型帧，失败无成功回执。源计划可再次提交适配器，显式指定新目录。不把 MP4 宣称成 Forma 原生矢量/骨骼可编辑格式。沿用现有交付、审片、批次及 recordRunStepCapability 记录真实采用证据；源稿按既有资源机制入库。无自动 DB 写入，不影响其他镜头与项目。

## 实测边界

此前实际原创短片《最后一块饼干》8.5s/204帧，用上游许可四张 Theo 姿势图、新剧情/背景/配音和真实原引擎。画稿复用验证渲染，不能证明全新人物一致性。V1 不包括自动绘图、角色生成、任意蒙皮、高动态补帧、自动审美审批或联网下载。上游十五秒初版约 30–45 张图，多轮修复约 70–100 张；仅作预算参考，不是固定门槛。

Forma 适配器已实测固定上游引擎、72 帧/3 秒、1080p H.264 与等长 AAC 全解码，参见 [技术回执](reference-evidence.json)。有 5 帧非静默口型位于无嘴部锚点的两张过渡稿，已如实记录而不假定视觉合格。
