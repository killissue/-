# Tone.js 离线音效
可选本地安装 npm install --prefix work/tone-runtime --ignore-scripts tone@15.1.22，将 FORMA_TONE_NODE_MODULES 指向绝对 node_modules 路径；复用项目 Playwright 与本机 Chromium/Edge（DIRECTOR_DEBUG_BROWSER）。不自动联网安装。
node integrations/tone-js/cli.mjs probe
node integrations/tone-js/cli.mjs render --input integrations/tone-js/sample.json --output work/tone-demo
有限、不叠加的合成音效（波形、频率、攻击/衰减/释音和增益），实际 Tone.Offline 创建单声道 WAV，测量起始与峰值，未提供作曲、采样音源、混音功能。
