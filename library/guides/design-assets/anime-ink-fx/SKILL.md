---
name: anime-ink-fx
description: 为动画、视频和游戏制作原创手绘风耀光、电击、闪电和笔刷转场。需要可调色、透明 PNG 序列、动作打点或遮挡换景时使用。
---

# 手绘特效制作

先找画面中的事件、方向和落点。将最亮帧对准动作接触点，或让遮挡最完整的一帧承担剪辑。下面的三种画法可单独使用、重绘或组合。

- 耀光 flare。先收紧光源，再急速拉长四根主刺。细刺错开角度，断环扩散时逐渐缩短。跟踪反光位置，避免遮住主体表情。
- 电击 bolt。将左右端点绑定发射点与命中点。先确定主弧，再递归扰动中点，细枝顺放电方向分叉。连续两帧共享骨架，减少无意跳动。需要斜向放电时旋转并缩放整层。
- 转场 wipe。沿主体运动方向推进锯齿笔触，用亮边勾出速度。中间三分之一完全遮挡时切换底片。想直接显露下一场时，取前半段 Alpha 作渐入遮罩并保持终值。

## 生成与合成

解压后在技能目录使用 Python 3.10+ 和 Pillow。输出目录应为新路径，以免覆盖旧帧。

    python -m pip install Pillow
    python scripts/render.py flare shots/glint --size 1080x1080 --frames 10 --color "#ffbe55"
    python scripts/render.py bolt shots/arc --frames 18 --seed 29
    python scripts/render.py wipe shots/cut --frames 13 --color "#6075ea"

按 0001.png 起始的直通 Alpha 导入。建议从每秒 12 张起试，24 fps 下每张曝光两帧。帧数除以曝光频率即秒数。保留透明背景，先用正常混合，再按需给发光层加屏幕混合。脚本的 t 是归一化时间，改节奏可直接重映射 t。换色和随机种子只改变造型，改变动作含义时应调整轨迹、时点或遮挡方式。

分别在黑白底回放，检查边缘、残留像素与遮挡时机。原速核对起势、峰值、消散和下一镜接续。静止画面、留白或重复母题都可有意保留。

## 根据镜头设计新特效

用 --center 0.3 0.65 把中心移到画幅宽 30%、高 65% 处，--angle 25 逆时针旋转，--scale 0.6 缩小，--intensity 0.7 调整不透明度。--ease 0.7 提前峰值，--ease 1.5 推迟峰值。旋转或移动转场会露出边角，切镜前确认遮罩完整。

- 刀锋碰撞可先用 slash 弧线沿挥刀方向扫过，命中帧叠加 burst 火花，晚两帧用 ring 冲击波交代受力范围。
- 能量蓄积可倒放 ring，让断环向掌心收缩，在收拢时触发 flare，随后让 bolt 指向目标。
- 新造型可直接扩展 scripts/render.py 的 frame 函数。先画主体轮廓，再用独立的内芯、碎片和余辉交代材质。保留同一随机种子控制跨帧连贯性。烟雾可将火花尖片改为逐渐膨胀的圆团，让轨迹随时间上浮，去掉发光层。

    python scripts/render.py slash shots/blade --angle 28 --color "#fde49a"
    python scripts/render.py burst shots/hit --center 0.62 0.4 --scale 0.72 --seed 38
    python scripts/render.py ring shots/wave --intensity 0.65 --ease 0.8
