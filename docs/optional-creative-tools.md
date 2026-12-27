# Forma 三项可选创作工具接通 V1
使用同一能力中心与现有项目流程，不建立平行制作系统，不把工具命中当成已完成。

## 如何调用
1. 用现有 findCapabilityPaths / matchCapabilityNeeds 提供真实目标、输入类型和模式。Rough.js 为平面手绘；Manim 为数学二维导览；EffectCraft 为动态合成/Lottie。风格只建议，技术路径按数据契约选择。
2. 适配器存在不等于本机安装。寻路只读检查依赖路径（不执行外部程序）；显式 probe 才运行固定版 CLI。使用当前机器已安装的可选工具，缺失就提示安装，不自动下载。
3. 启动真实适配器，如：

       node scripts/creative-tool.mjs roughjs probe
       node scripts/creative-tool.mjs roughjs render --input integrations/roughjs/sample.json --output work/unique-rough
       node scripts/creative-tool.mjs manim probe
       node scripts/creative-tool.mjs manim render --input integrations/manim/example-plan.json --output work/unique-math
       node scripts/creative-tool.mjs effectcraft probe
       node scripts/creative-tool.mjs effectcraft render --input integrations/effectcraft/examples/signal-relay.json --output work/unique-composite --lottie

   所有输出目录必须为新目录，真实产物、版本与验收日志在对应目录。不把命令自由文本作为 shell 或脚本执行。Manim 可使用用户安装路径 FORMA_MANIM_BIN；EffectCraft 使用 FORMA_EFFECTCRAFT_BIN，皆可按需安装或 PATH。二维纸卡、故事影棚不因此改变原有实现。
4. 作者将实际生成产物登记为现有场景或交付引用，通过批次检查后才使用现有 recordRunStepCapability（kind=use，run_id/key/slug/evidence）记录真实采用的证据文件和版本。只选用/探针不产生使用记录，不自动通过正式交付。外部工具的 MP4/项目源保留，避免假装已转换为 Forma 原生可编辑形式。
5. 如果旧工作台已登记原始库存版本，启动一次性升级仅匹配完整、不变更的原始清单指纹，保留旧 ID。自定义、重复、已接线、明确空契约覆盖不自动覆盖；用户可按实际入口核对后自行登记。删除默认记录后不在每次启动重建。

Rough.js 随本体作为小型依赖，SVG 画布内可切换手绘表现；Manim/EffectCraft 是按需安装的外部可执行程序，不将大体积 Python 环境或官方二进制提交。本次未实现跨所有资源的通用自动下载管理器。

## 扩展到 22 项
全量逐项结果见 docs/22-creative-capability-audit.md。固定登记入口索引 shared/creative-adapter-index.ts 不是第二张注册表；一次性升级保留用户自定义记录与既有删除标记。统一 dispatch 同时支持 Matter.js、Tone.js、procedural-raster、rhythm-metronome 和 glslify-paper-shader，其他已登记工具各用实际专用接口。
