# 纸片特效积木 · glslify / WebGL 2

适用：撕纸、揭贴纸、带纤维边的擦除转场。优先复用下面三个函数，不套整段分镜。未接管导演台的时间轴或主渲染器。

| 源文件 | 用法 |
| --- | --- |
| `src/paper-edge.glsl` | 同一条断面供残片和移走的片叠合；中心、幅度、密度分别控制。 |
| `src/paper-grain.glsl` | 输入纸片局部坐标与纤维密度，避免纸片移动时纹理留在屏幕上。 |
| `src/layer-shadow.glsl` | 遮挡轮廓转成柔边影子，虚实与浓淡可分别调；不是物理光追。 |

- 浏览器打开 `demo.html` 试三种组合。已编译版本可离线打开，不用安装 glslify。
- 改动着色器后，仅在本目录执行 `npm ci --ignore-scripts`、`npm run build`。glslify 7.1.1 按 `package-lock.json` 固定，为构建依赖，不参与成片渲染。
- 逐帧接入 WebGL 2 镜头时，可用 `window.drawFrame(seconds, leftAmplitude, rightAmplitude, "tear" | "peel" | "wipe")`。例如固定帧号除以帧率，不用浏览器循环时间。预览和渲染使用相同输入；源着色器可单独编译后接自己的 WebGL 2 渲染器。
- 纸边幅度需避免吞掉正文，背纸和阴影按层检查。当前没有自动调用或 67js 配方桥。
- 登记到现有能力中心（本机导演台运行时，从项目根目录执行）：`node scripts/register-capabilities.mjs glslify-paper-shader`。

纸片 Shader 为本项目原创；glslify (MIT) 为独立构建依赖，来源 https://github.com/glslify/glslify 。交付的 HTML 只含已拼接的本项目着色器，不带 glslify 运行代码。
