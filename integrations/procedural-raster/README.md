# Pillow 位图合成适配
可选 Python + Pillow（试验版本13.0.0）+ FFmpeg/FFprobe PATH；不自动安装。
python integrations/procedural-raster/cli.py probe
python integrations/procedural-raster/cli.py sample --output work/raster-input
python integrations/procedural-raster/cli.py render --input work/raster-input/plan.json --output work/raster-output
实际 RGBA 位图 alpha 合成和线性平移，可使用同目录 PNG。输出 H264 与最终 PNG；完整解码、帧数检查。V1 不替代复杂动画引擎，不支持任意字幕、遮罩代码或粒子。旧手写脚本自由路线仍可用。
