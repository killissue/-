# 给春天开一扇门 · 明亮玩具工房（三维美术变体）

保留原规则冒险文稿、5 镜头切点、24fps / 624 帧 / 26 秒、全部 16 个剧情事件，不另写剧本，不变更原 Skill 或默认画风。这个变体把原平面图形换成真实可编辑 3D 玩具工房，采用薄荷绿、珊瑚橙、奶油白的哑光塑料与陶瓷材质，圆角实体、侧光与真实空间遮挡，独立视角编排。

- assets.mjs 生成 22 种原创 GLB 模型，复用项目 Three.js/GLTFExporter，无下载素材。
- story.mjs 从上一版唯一 event-track.json 编译时序，再生成现有 Story Stage 支持的稀疏对象位置、角度、比例关键帧。连杆、拉杆使用原生端点约束；这不是刚体求解，不冒充骨骼动作捕捉，也不精确模拟机械传动或植物生理。
- render.mjs 原生保存项目、剧情事件轨与影棚，再调用原有 /api/story-stage-export 光栅导出。镜头已三维重组，但切点仍和原稿相同。
- verify-stage.mjs 独立逐帧取样真实原生影棚变换，对照共享语义状态、门在第一次试探时保持关闭、机器人通过时门已锁止且有简化净距、供电前灯不亮。曲线为有限关键帧插值，允许小误差，不把简化测量当作完整碰撞验证。
- 声音沿用上一版事件同步的非音乐拟音，可从原片复制 AAC 音轨，不使用外部音乐。重制时也可用上一目录 foley.py 重新生成相同素材。

## 本机运行
需已有安装的 Forma、可执行 Chromium、FFmpeg/FFprobe。新建输出目录，禁止覆盖用户项目。以下在仓库根执行。

```sh
npm run build
DIRECTOR_DEBUG_BROWSER=/path/to/chromium bun examples/rule-adventure/toy-3d/render.mjs work/toy-test --preview-only
bun examples/rule-adventure/toy-3d/verify-stage.mjs work/toy-test
DIRECTOR_DEBUG_BROWSER=/path/to/chromium bun examples/rule-adventure/toy-3d/render.mjs work/toy-test --render-only
python examples/rule-adventure/foley.py work/toy-test/foley.wav
ffmpeg -i work/toy-test/toy-native-silent.mp4 -i work/toy-test/foley.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart work/toy-test/toy-final.mp4
```

此变体未将画风登记为用户正式采用的标准；仅作为原有规则冒险方法与共享事件轨的真实新样片。原先平面样片保留。
