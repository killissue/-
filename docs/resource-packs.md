# 资源包分发

大体量模型、图片和音频按资源包下载到本机数据目录。工程清单和历史项目只保存逻辑引用与相对归档路径，不写死下载域名。

## 逻辑引用

- 素材引用：`pack:<pack_id>@<version>/<asset>`
- 目录清单：`library/packs/catalog.json`
- 归档文件名：`<pack_id>@<sha256前12位>.zip`

清单里的 `uri` 是相对归档名，例如 `tiny-sound@aaaaaaaaaaaa.zip`。下载时由 PackManager 拼到当前下载源。运行时只读取 `library/packs/catalog.json`，安装结果写到本机数据目录的 `packs/` 缓存，不会改写仓库里的清单。

`packs-v1` 已作为不可变 GitHub Release 发布。仓库内 `library/packs/catalog.json` 与该 Release 的 `catalog.json` 保持一致（SHA-256 `41c950e5981c7cc36097c95f9f99b2e95d8a2559625384403dc0aa6d9170fda1`，254 个包）。这 254 个包覆盖的图片和音频不再随 Git 分发；本地缺少原件时，服务按清单解析为 `missing_pack`，再按需下载或导入。JSON、Markdown 和小体积未打包附件仍留在仓库。不要把下载或解压后的包文件拷回 `library/` 再提交。

## 下载源

优先级从高到低：

1. 设置页或 `updatePackDistribution` 写入的本机覆盖
2. 环境变量 `FORMA_PACK_BASE_URL`
3. 默认 GitHub Releases：`https://github.com/killissue/forma/releases/download/packs-v1/`

仓库改名后，默认仓库为 `killissue/forma`。如需指向其他仓库，改 `runtime/pack-distribution.ts` 里的 `DEFAULT_PACK_REPOSITORY`，或设置 `FORMA_PACK_REPOSITORY` / `FORMA_PACK_BASE_URL`。镜像只需提供同样的相对文件名。

默认 HTTPS 允许列表包含 `github.com`、`objects.githubusercontent.com` 和 `release-assets.githubusercontent.com`，以便跟随 GitHub Releases 的 302。每一跳都会检查 HTTPS、允许列表，并拒绝回环、私网、链路本地和云 metadata 地址。跨主机重定向不会转发 Authorization 等私有头。是否安装成功只取决于清单中的 SHA-256 和字节大小。

## 导出与发布

```sh
npm run export-packs -- --base-url "https://github.com/killissue/forma/releases/download/packs-v1"
```

导出结果写到 `work/packs/`：zip、`catalog.json` 和报告。默认跳过 `local-*`、`local-boris.*` 和 `nopia-anime-fx`，避免把仅限本机的资源发到公开 Release。可用 `--exclude` 追加排除规则。导出不会删除 `library/` 原件。`packs-v1` 发布后不要用已瘦身的工作树重新导出同名清单；后续包应使用新的 `packs-v*` 标签，并在导出前备齐源文件。

`.github/workflows/publish-packs.yml` 可用 `workflow_dispatch`（输入 tag，默认 `packs-v1`）或推送 `packs-v*` 标签触发。若该 Release 已存在，工作流会立即失败，不会覆盖已发布资源包，以保持清单哈希不变。

## 离线导入

没有远程地址、当前离线或下载失败时，在设置或设计资料库的资源包面板导入本地 zip。导入走 `importPack` / `/api/pack-import`，需要本机控制令牌，并执行与下载相同的 Zip Slip、符号链接、扩展名、体积和 SHA-256 校验。
