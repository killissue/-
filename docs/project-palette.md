# 工作台色板导入格式（v1）

在「项目详情」或「视觉规划」进入 **项目色板 → 选取色板 → 导入色板**。可粘贴 UTF-8 JSON，也可打开本地 `.json` 文件（上限 64 KB）。点「载入示例」可快速试用。保存到列表不会应用；点一张色带卡，再点「使用色板」才指定。

## 最小可用 JSON

```json
{
  "version": 1,
  "name": "荧光发布片",
  "colors": {
    "background": "#17151C",
    "subject": "#F2EDE4",
    "text": "#F2EDE4",
    "accent": "#E9FF62"
  }
}
```

| 字段 | 必填 | 规则 |
| --- | --- | --- |
| `version` | 是 | 数字 `1` |
| `name` | 是 | 色板名，去除首尾空格后 1–60 字符 |
| `colors` | 是 | 1–24 个「用途 → #RRGGBB」；大小写十六进制均可，不接受三位色、透明度或 CSS 颜色名。角色名可自定义，去除首尾空格后 1–40 字符，不用 `__proto__`、`constructor`、`prototype`。 |
| `order` | 否 | 硬切色带的顺序。必须完整列出 `colors` 的角色且不重复；省略时按导入的对象键顺序生成并保存。 |
| `stops` | 否 | 2–24 个渐变节点，每个形如 `{"at":25,"role":"accent"}`；从 0 到 100，严格递增，允许小数；每个角色必须存在于 `colors`。不填就显示硬切色带。 |
| `preview` | 否 | `plain`（默认）或 `pixel-dither`（要求有 `stops`）。只影响卡面预览，不改变任何色值。 |

[完整示例：梅火微光](examples/project-palette.json) 含五个渐变节点。建议长期复用的配色用稳定角色名，例如 `background`、`subject`、`text`、`accent`，扩充角色无须遵循外部工具的命名。

## 工作台如何使用

- 新格式保存在项目的色板记录中。指定一套后，新任务包的 `design.colorSchemes` 只带入该套；新格式的实际内容在该条的 `palette` 内。尚未指定或取消指定，沿用旧行为，带入该项目的所有色板。
- 旧 `{seed, variant, light, dark}` 仍可导入、查看或选取，无需迁移色值。备份包含新版色板内容与指定状态，旧备份缺少新字段也能恢复。
- 已生成的执行单使用被冻结的任务包，不会被追改。选色板不会更改工作台界面主题，也不会自动替换已有画面像素或材质。
- AI/脚本可用 `importColorScheme({project_id, scheme})` 导入 JSON 对象，或通过 `scheme_json` 传 JSON 文本；再用 `selectColorScheme({project_id, id})` 指定，`id: null` 取消指定。
