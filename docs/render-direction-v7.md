# Forma · 剧情影棚 V7：可选视听导演与实时画质

V7 延续 V6 的空间影响场、通用图形转移及独立对象轨。新增能力默认**不启用**；旧场景继续采用原渲染路径。保留最新人物模型、既有摄像机、骨骼、事件轨和资产引用。这里提供可调节的能力，不规定 AI 必须遵循某种创作流程。

## 原生影棚

在剧情影棚的「渲染方向」区域选择自然柔光、暖色晚霞、冷调月夜作为起点，也可以独立设置曝光、饱和度、对比度、冷暖色、泛光、薄雾、轮廓光、环境细节和暗角。关掉渲染方向即可回到原有画面。材质细节采用世界坐标锚定的笔触、草地变化及溪水波纹，不引入逐帧生成的纹理。

| 预览档 | 屏幕像素倍率（上限） | 装饰密度 | 阴影与后期 |
|---|---|---|---|
| 草稿 | 0.72 | 34% | 不启用动态阴影/后期 |
| 均衡 | 1 | 68% | 1024 阴影、后期 |
| 精细 | 1.25 | 100% | 2048 阴影、后期 |
| 自动 | 实时预览在上述档位间切换 | 同左 | 连续慢帧降低档位、连续快帧恢复 |

实际性能需在目标设备测量。装饰降级使用稳定分布，光照和装饰之外的对象、时间、摄像机、结构性树木建筑不变。最终光栅输出以精细档渲染，并严格遵守输出分辨率、FPS 和时间轴；不受此前预览档位影响。V7 后期/空间场目前只支持光栅，未宣称路径追踪兼容。

## AI 操作（保持自由组合）

- `getStoryStage` 参数 `director:true` 获取能力说明；可通过 `preview:{expected_revision,operations}` 试算，不改动已保存版本。
- `set_render_direction` 可部分调节，不替换场景。
- `clear_render_direction` 恢复旧渲染路径。
- `set_environment_sound` / `remove_environment_sound` 按 ID 编辑独立声音层。
- `getStoryStage` 的 `sample_seconds` 返回同一影响场的进度、对象响应、声音增益及源时间。
- `patchStoryStage` 匹配 revision 后保存；用于局部修改而非重建全部场景。

示例操作：
```json
[
  {"kind":"set_render_direction","changes":{"quality":"auto","warmth":0.16,"mist":0.25,"bloom":0.18}},
  {"kind":"set_render_direction","changes":{"detail":0.8}}
]
```

## 环境声

声音通过本地已登记的设计资料库资源选择，同一源可独立绑定固定音量、主影响场或指定 field track。反向绑定适用于街道退场等声景转换。允许 4 层，总源字节最大 48 MiB，每源最多 20 MiB，增益 0–0.8，采用 ref + SHA-256 + bytes 固定资源版本；服务器校验归属、真实路径、指纹。暂停、拖动、循环由影棚时间驱动；导出通过解码与同一采样函数混合 48kHz 音频，再封装为 AAC。没有声音层时保留无声导出。音源最长 120 秒。它不是 TTS 也不是自动生成音乐模块。V7 不会擅自加入音效。

## 验证与后续

运行：
```sh
npm ci
npm run typecheck
npm run build
node_modules/.bin/bun test tests/{spring-field,spatial-field,field-tracks,graphic-transfer,transfer-layer,render-direction,story-stage-export,action-contract,storybook-persona,story-stage-model,story-stage-physics,story-stage-visibility}.test.ts
```
V8 再进行完整产品集成、能力发现与完整回归。V7 本次合并仅包含已验证的 V6/V7 渲染能力，不提前引入 V8 的能力池或跨模块改造。
