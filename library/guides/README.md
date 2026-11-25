# Web 指南按问题查找

只在作品的网页交互、HTML 预览或网页素材实现中遇到具体问题时查这部分。成片的停稳、字幕和镜头衔接仍应以实际导出和审片为准。

| 遇到的问题 | 先看哪篇 | 怎么验证 |
| --- | --- | --- |
| 位移落点对，但收势生硬或反弹过头 | [物理缓动](ui-behaviors/physics-based-easing.md) · [动效指南](ui-behaviors/motion.md) | 固定时长和起止位置，只换缓动；比较连续帧或位移曲线，同时查减少动态效果的设置 |
| 窄画幅标题断行难读，或文字放大后被裁 | [排版与可读性](visual-design/improve-text-layout-and-legibility.md) · [系统字号缩放](accessibility/respect-os-text-scale.md) | 用实际文案在最窄视口、默认和放大字号各看一次 |
| 动态底色让文字忽明忽暗 | [动态底色对比](visual-design/contrast-color.md) | 页面先用纯色背景确认黑白前景，再对照片段中最亮、最暗的实际背景；渐变与视频不能只检查一个取样点 |
| 设计正确，但网页预览掉帧或点击迟滞 | [定位重脚本](performance/identify-heavy-scripts.md) | 在同一设备、同一场景记录修改前后；先定位耗时，再决定改实现还是减少效果 |

需要浏览其他主题时打开 [完整指南索引](index.tsv)。保留原指南的[来源与许可](LICENSE)，示例所用浏览器特性以目标环境的实际验证为准。
