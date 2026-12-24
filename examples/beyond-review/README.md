# 越界 · 最终母版回归用例（审片）

原版72秒成片经完整解码验证，manifest.json 记录精确 SHA-256、文件大小和音画规格。该用例验证实际媒体导入、执行单、批次和逐帧审片，不声称恢复原始可编辑制作工程。历史18秒源码包不属于最终72秒源码。母版为128580946字节，超过 GitHub 单个普通文件上限，因此不提交视频到 Git 树；从所有者原交付取得同名母版文件。不得用重编码或其他视频替换该哈希。

- 在安装了 ffmpeg/ffprobe、Node.js 和 Forma 的环境执行：node examples/beyond-review/verify.mjs <最终母版MP4>，必须精确匹配文件哈希并完整解码。
- 隔离启动 Forma：在仓库根目录将 DIRECTOR_DATA_DIR、DIRECTOR_DELIVERABLES_DIR 指向全新测试目录、DIRECTOR_PORT=18789，再执行 npm start（或本地 bun runtime/server.ts）。不得指向正在使用的数据库或交付目录。
- 同环境设置 DIRECTOR_URL=http://127.0.0.1:18789 和相同的 DIRECTOR_DELIVERABLES_DIR，执行 node examples/beyond-review/import.mjs <最终母版MP4>。只有空白项目数据库允许导入。脚本将母版原样复制到交付目录，真实登记30fps、2160帧、待审批次，验证报告由 Forma 产生；不会替用户验收。

不包含第三方音源、访问凭据、私人链接、原制作工程或其他项目的历史数据。旧备份已清除，兼容性测试使用虚构夹具，初次启动不应主动创建旧示例项目。
