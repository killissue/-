# 把光还给夜晚 — Forma 原生三渲二技术路线样片

15 秒 / 1280×720 / 24 fps / 360 帧 / 静音。4 镜头，真实原生 Story Stage API 及 WebGL 光栅输出。沿用已有纸墨居民小枣及其角色衣装、线稿和内部材质、语义表情、共享行走和伸手。新增原创程序化 GLB 草地、树桩、透明空心玻璃罐、木塞与萤火虫；均经原生资料库登记、固定原件摘要，再从影棚读取。可编辑 stage.json 和 plan.json 在 run-1 中；场景原件在 run-1/source-models 中。

实际命令（从 Forma 仓库根目录）：
```sh
export LD_LIBRARY_PATH=/tmp/forma-benchmark-browser:$LD_LIBRARY_PATH
export DIRECTOR_DEBUG_BROWSER=/tmp/forma-benchmark-browser/chromium
node_modules/.bin/bun work/three-route-benchmark/storybook/render.mjs work/three-route-benchmark/storybook/new-output
```
输出目录必须是新的独立目录，实际机器需要配置可用 Chromium及库依赖；源码依赖已有 Forma 项目。GLB 只依赖项目本地 three 库，无外部资产或网络。使用 saveDesignResource、createProject、setProjectFps、upsertScene、saveStoryStage、原生 capture、原生 /api/story-stage-export，非另写渲染器。

原生 3D 模型真实前后关系与透明材质由影棚/WebGL 渲染。8 张代表帧与逆向时间重复取样经过实际浏览器调用；为局部光体积示意，不是萤火虫真实光线照明或物理光散射。罐盖与角色伸手/萤火轨迹是同一时间轴上的显式关键帧；未声称真实手抓接触求解，某些举盖帧的手腕与盖位置存在距离。未承诺自由的动作生成、全角色 IK、碰撞模拟、任意姿态或审美满分。该样片是技术路线比较，不是最终风格唯一标准。

V1.2：native Story Stage 按同一个事件轨和路线局部锚点重编关键帧；微光强度使用共享状态的模型大小代用值，不声称物理照明或自动接触求解。保存项目的 event_track 修订采用现有设计空间 API。
