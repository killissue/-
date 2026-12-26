# 本地 Boris 3D 模型检索

解压 Boris 3D 后，把包含 pack 目录的路径写入 integrations/boris.local.txt（相对路径以 Forma 根目录为准），或设置优先级更高的环境变量 FORMA_BORIS_DIR。无需运行包内脚本。未配置时，普通资料检索保持原样。

启动 Forma 后执行 `node scripts/director.mjs resources --query "低模飞机"`。模型只参与带有三维、低模、GLB、3D 或 Boris 等提示的本地检索。中文别名覆盖部分模型，也可以使用英文名称。动作库不参与检索。

使用 `node scripts/director.mjs resources --id boris.vehicle.pp.airplane_8cid --level 3` 离线读取模型。第 1 级提供署名信息，第 2 级增加尺寸与朝向，第 3 级起检查文件头和 SHA-256 并返回本机路径。使用前核对许可，按要求保留署名。模型文件和本机配置不随仓库分发。

## 在三维模型库中使用

配置路径后，在本机服务运行期间执行 `node scripts/import-boris.mjs`。命令逐项校验并登记索引中的 GLB 模型，跳过独立动作和非 GLB 条目。重复运行会跳过已经登记且哈希一致的模型。进入「能力与资料 → 设计资料 → 三维模型库」，搜索飞机或英文模型名称，展开后点击「旋转查看模型」。登记会在本地保存一份独立原件。

## 资源同步

每个新克隆在导入本地资源前执行一次 `node scripts/public-resources.mjs install`，为本仓库安装 Git 目录过滤器。工程缓存按 Forma 的 isProjectCache 分类，local-boris. 前缀及 nopia-anime-fx 为仅限本机的资源。新目录默认忽略。提交前执行 `node scripts/public-resources.mjs stage` 同步公开目录及其附件，并从索引移除缓存目录。常规 verify-and-commit 流程已包含这两步。本机资源索引备份在 data/local-design-resources.json，恢复时保留远端同名项。不要强制添加缓存文件。
