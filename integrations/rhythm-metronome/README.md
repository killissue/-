# 卡点台 v0.1：本地通用节拍器

解压后，电脑浏览器打开`integrations/rhythm-metronome/index.html`。不安装软件包、不上传素材，也不连接 GitHub。手机可用浏览器打开本地页面；是否能从聊天客户端直接运行 HTML 取决于客户端，建议先保存再打开。

## 怎么用
1. 选「自由 BPM」，输入速度或连点四下「敲拍定速」。首拍可独立平移，拍号与细分可调。
2. 已有导演台音乐分析文件就导入其 JSON。使用实际的拍点和声音起点，不把忽快忽慢的点强压成一个 BPM；文件如果没有重拍信息，也不当作有。
3. 无音乐镜头可选择「只用镜头与动作」，或导入自己的项目 JSON。移动播放指针，可以记临时卡点及音效，同屏看原位置和建议位置。三套内置情形是合成测试数据。
4. 吸附只影响允许移动的声音。必须同步的口型、触地或碰撞音不受强制吸附；音效可用显式锚点绑定动作。锚点丢失即保留原位置并报出状态。窗内没有目标的音效也不移动。
5. 先试听点击参考，再导出时间表 JSON 或 48 kHz WAV（项目配置可保存回读）。WAV 是独立点击参考，不是替你给实际素材混音。

## 接导演台时用的输入格式
`durationMs` 是片段长度。所有输入时间以毫秒计；`fps` 决定显示用最近帧；`sampleRate` 决定精确音频采样位置。帧和音频采样点不同，不先将音频四舍五入到画面帧。以下是最小例子，可保存成 JSON 后导入：

```json
{
  "durationMs": 8000,
  "fps": 24,
  "toleranceMs": 85,
  "tempos": [{"id":"main","fromMs":0,"bpm":120,"phaseMs":0,"beatsPerBar":4,"division":2}],
  "markers": [{"id":"impact","kind":"action","ms":2730},{"id":"cut","kind":"cut","ms":4000}],
  "cues": [
    {"id":"whoosh","ms":1962,"snapTo":["beat"]},
    {"id":"impact-sfx","ms":2730,"type":"sync","anchorId":"marker:impact"},
    {"id":"narration","ms":6190,"locked":true}
  ]
}
```

- 节拍轨：可设多个 `tempos` 段（按 `fromMs` 排序），支持相位、跨段变速和细分。
- 实测轨：`music:[{id:"take",atMs:0,sourceInMs:0,sourceOutMs:5000,speed:1,analysis:{duration_ms:5000,beats:[...],onsets:[...]}}]`。截取范围不含尾端；不要把已裁好的分析 JSON 再扣一次源位置。有明确的强拍时间时可提供 `downbeats`。
- 标记：`kind` 为 `action`、`cut`、`manual`；`status:"candidate"` 的不参与吸附。脚步库应提供已确认的事件、稳定 ID，并先把镜头内动作帧换算到项目时间。
- 音效：`snapTo` 按列出的类别优先级找窗内最近点；同距选更早。类别有 `beat`、`downbeat`、`subdivision`、`onset`、`action`、`cut`、`manual`。锁定优先于绑定。绑定可选 `offsetMs`（相对锚点偏移）。
- 支持纯 Node CLI：`node cli.mjs demo:live plan.json click.wav`，或把 `demo:live` 换成项目 JSON 路径。 在仓库根目录运行 `node --test tests/rhythm-metronome.test.mjs` 跑回归；`node build.mjs` 重建单页。

## 验收与边界
- 11 项规则测试以及 1 项导演台音乐格式兼容测试通过。覆盖 3/4、细分、速度变化、素材裁切、动作锚点移动或丢失、人工锁定、长时间无累计取整误差、24/30/60 fps 对应同一音频样本。
- Chromium 从本地文件打开，验证 3 个场景、试听/停止、下载 WAV、导入音乐分析、记手动卡点、吸附音效和手机宽度布局；没有外网请求。8 秒试听 WAV 通过 FFprobe 验证。
- 本轮是独立试用工具，没装进导演台、没改 GitHub。它接受已有音乐分析的输出，不直接分析 MP3/WAV 的节拍；也不自动识别任意视频、自动改镜头或生成实际音效。导出 WAV 上限 5 分钟，试听一次最多 60 秒。

在项目根目录运行 `node integrations/rhythm-metronome/cli.mjs integrations/rhythm-metronome/examples/off-grid.json plan.json click.wav`，可复跑《偏拍》的时间表（不包含影片素材）。手动登记能力：导演台运行后执行 `node scripts/register-capabilities.mjs rhythm-metronome`。登记不安装依赖、不增加导演台入口，也不改已有音乐分析、审片或项目数据的格式。

统一的可执行接口（保留旧 CLI、网页和同一 engine.mjs）：
node integrations/rhythm-metronome/adapter.mjs probe
node integrations/rhythm-metronome/adapter.mjs render --input integrations/rhythm-metronome/examples/off-grid.json --output work/rhythm-output
上限60秒、48kHz、1000 cue；同样的算法导出时间表和 PCM 点击提示音及哈希证据，并非分析音乐或创作配乐。
