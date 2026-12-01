# 纸上档案室与今日三条 · 经验包
2026-12-01，两支竖屏影片的内部技术试制记录。这里不存成片、生产数据库、音色或用户文件。`lessons.json` 用 Rule / Why / Check 与独立触发词，可在经验系统补读。verified 表示所述有限范围已技术验证，不代表用户验收、授权结论或统一审美；纵深审美先标 candidate。

## 证据摘要
- 《今日三条》：72 秒；交付证据校验两次退回共 10.65 秒；同组 200 帧字幕缓存对照 0.404 → 0.155 秒（只画图）；实际抽帧发现拉丁等宽字体显示中文方框，改用支持中文的字体后无缺字。
- 《一份数字，两张日期》：2272 帧、75.733 秒、1080×1920/30 fps。预检 4 个证据引用，第一次提交成功；完整绘制编码 43.242 秒，追加批次含复核 6.037 秒。日期卡首次遮挡，在全片之前修复。源镜头的平面/纵深对照仅关闭/开启整组效果，不能独立归因某一效果的审美或性能。
- 《夜班渡口》约 24 秒：雨衣盖住本该在前的近侧船舷。同帧局部对照只调整近侧船舷遮挡，锁定光线、位置和画幅；新版纵深规则同时区分「必须遮挡」和「不可遮挡」。
- [平面与纵深同帧对照](depth-ab.jpg)
- 官方核对：[国家统计局抽样公报](https://www.stats.gov.cn/sj/zxfbhjd/202605/t20260522_1963788.html)、[澳大利亚统计局结果发布计划](https://www.abs.gov.au/census/guide-census-data/2026-census-product-guide/latest-release)。
- 语音来源：[默认小雅模型卡](https://huggingface.co/rhasspy/piper-voices/blob/a60bfb1358818a92675b3a2d9d48fb8ea47035c1/zh/zh_CN/xiao_ya/medium/MODEL_CARD)、[替代音色模型卡](https://huggingface.co/writeAPoemForYou/piper-voices-zh-AISHELL-3)、[AISHELL-3训练集说明](https://www.openslr.org/93)。
