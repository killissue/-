# 本地 Boris 3D 模型检索

解压 Boris 3D 后，把包含 pack 目录的路径写入 integrations/boris.local.txt（相对路径以 Forma 根目录为准），或设置优先级更高的环境变量 FORMA_BORIS_DIR。无需运行包内脚本。未配置时，普通资料检索保持原样。

启动 Forma 后执行 `node scripts/director.mjs resources --query "低模飞机"`。模型只参与带有三维、低模、GLB、3D 或 Boris 等提示的本地检索。中文别名覆盖部分模型，也可以使用英文名称。动作库不参与检索。

使用 `node scripts/director.mjs resources --id boris.vehicle.pp.airplane_8cid --level 3` 离线读取模型。第 1 级提供署名信息，第 2 级增加尺寸与朝向，第 3 级起检查文件头和 SHA-256 并返回本机路径。使用前核对许可，按要求保留署名。模型文件和本机配置不随仓库分发。
