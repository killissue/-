# 冰咖啡三维产品广告与滚动网页

适合研究玻璃反射、液体分层、滴水、冰块入杯和产品固定机位。Low Tide 是虚构品牌。预览从左到右依次为 ice16、cof12、mil13 和 final，均为缩小到 45% 并关闭降噪的 Cycles 试渲染，未加入文字、调色或光流插帧。

## 如何复用

保持摄影机、灯光与杯子位置一致。用整幅静态底图承载背景，动态镜头仅渲染杯子附近约 424×880 的区域，再在边缘羽化。牛奶扩散由多层材质实现，冰块用预设落点和浮起姿态控制。光流插帧在液柱出现和消失时容易拖影，需逐帧复核。

## 原包使用

解压后进入 scroll-product-video，先看 SKILL.md。原包使用 Python 3.13、bpy、NumPy、OpenCV、Playwright、Chromium 和 FFmpeg。确认 Cycles 支持 OpenImageDenoise。修改 config.json 可更换品牌、标题和步骤。其他产品需要修改模型、材质、拍摄任务和时间线。

```sh
WORK="$PWD/draft" QUALITY=0.12 CONFIG="$PWD/config.json" bash scripts/render_all.sh
WORK="$PWD/draft" python3 scripts/comp.py stills 0,2.5,5.3,7.2,9.8
WORK="$PWD/final" CONFIG="$PWD/config.json" bash scripts/render_all.sh
WORK="$PWD/final" CONFIG="$PWD/config.json" python3 scripts/export_web.py
```

草稿和正式版使用不同目录，避免复用低采样帧。只改文字可以复用已有底图，依次执行 ui.py 和 comp.py render，再按需导出网页。目标视频为 1600×900、60 fps、10.4 秒、无声。网页使用 154 张 WebP，发布前检查手机布局、字体和按钮链接。原包附字体许可，源码公开再发布前另核对授权。
