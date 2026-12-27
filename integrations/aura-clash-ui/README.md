# Aura Clash UI · 独立的网页交互动效能力

上游：[finktheartist/aura-clash-ui](https://github.com/finktheartist/aura-clash-ui)，锁定 commit `5097316240b75a64fe9958ef4700c2f141d59bc3`。作者 Justin Finkelman；[MIT 原许可](upstream/LICENSE) 不变。保留原始可编辑 `upstream/src/`、上游说明、包元数据和构建脚本；未复制发行包、官网样例及非必要采样音频。

## 使用
1. 工作台项目依赖已装好时，在项目根目录运行 `node scripts/aura-clash-preview.mjs`，打开终端输出的链接。默认地址为 `http://127.0.0.1:18749/`。
2. 测试长按按钮和拖动滑块；按 Ctrl+C 结束独立服务器。端口占用时可设置 `AURA_PREVIEW_PORT`。
3. 在「能力与资料 → 能力登记」搜 `Aura Clash UI`。入口不改变工作台主题、控件、Skill 名单或视频渲染。对自己的网页，可复用生成的 `aura-clash.js` 或修改上游源文件后构建，复制时随附原许可。

独立示例不连工作台数据库，也不需要网络或音频素材。未承诺浏览器全覆盖；制作成片仍需要另行捕获和验收。

## 自建网页接入
`node integrations/aura-clash-ui/build.mjs NEW_OUTPUT_DIRECTORY` 生成单独的 `aura-clash.js` 与 `LICENSE`，不覆盖已有目录、不修改 Forma 主界面。将 JS 引入自己的 HTTP(S) 页面，按原项目元素 API 使用，例如 `<script type="module" src="./aura-clash.js"></script>`。预览测试：`node tests/aura-clash-browser.mjs`（可用 `AURA_TEST_BROWSER` 指定已安装浏览器）。音频样例没有随 Forma 分发，默认示例静音；自行使用合法音源，不把缺失音频当成已适配。浏览器必须实际通过 WebGL2 和控件交互自检。
