# 规则冒险技能 · 给春天开一扇门

这是文稿编排方法的真实成片试作，不是新动画引擎。写作参考仅限 [Alan Becker: Animation vs. Math](https://www.youtube.com/watch?v=B1J6Ou4q8vE) 的高层规则冒险方法；原作脚本、角色、镜头、画面、音频均未复制。新故事、场景、机器人、杠杆、幼苗、拟音全为独立原创。用户未批准作为正式风格基准。

## 使用技能（不修改原稿）
在 Forma 文案编辑器「改写 Skill」选择「文稿改编 · 规则冒险」，或在「整稿 Skill」追加；如作者确实希望该 Skill 作为首稿方法，可以手动设为默认，然后新建项目使用默认技能。保留原「文案初稿改写 · 情绪提取」。随项目启动一次注册，已有自定义登记不覆盖，删除后不重建，默认偏好不自动变更。在线模型不可用时不制造技能执行证据。能力契约只登记选段改编提案，不把它当成自动制片机。

## 同一规则的原始文稿和技术执行
- manuscript.md：目标→失败→发现→应用→兑现。先表达故事，再单独编排事件轨。非分镜或特效文稿。
- event-track.json：native `shared/story-event-track.ts` 的 5 镜头、624 帧、16 个事件。关门状态下尝试；同一配重近端 / 中端均不够，远端力矩胜出后抬门，锁止才通过，电池插入才补光。
- mechanism.ts：杠杆几何与方向量尺（理想化力矩；不是实际动力学或可制作机械蓝图）。叶片舒展为叙事时间压缩，不是植物生理实验。
- scene.ts、client/src/motion/rule-adventure.scene.ts：采用本体 film()、原生绝对时间与已编排事件轨，使用原版 render-motion CLI。所有图形为原创可编辑路径，风格仅此一次例片，不绑定技能。
- foley.py：基于同一事件时刻制作脚步、机械、卡扣、电池的非音乐拟音。无对白、字幕、配乐或外部音素材。

## 本机重制（使用实际现有媒体依赖；无新增依赖）
先在 Forma 根安装既有依赖。使用可运行 Chromium/Edge/Chrome、FFmpeg/FFprobe、Python+NumPy。为避免覆盖旧产物，请指定新的工作目录。
```sh
mkdir -p work/rule-adventure
python examples/rule-adventure/foley.py work/rule-adventure/foley.wav
node -e 'const fs=require("fs"); const spec=JSON.parse(fs.readFileSync("examples/rule-adventure/native-job.json")); spec.audio="work/rule-adventure/foley.wav";fs.writeFileSync("work/rule-adventure/with-foley.json",JSON.stringify(spec));'
DIRECTOR_DEBUG_BROWSER=/path/to/chromium node scripts/render-motion.mjs work/rule-adventure/with-foley.json work/rule-adventure/render
bun examples/rule-adventure/record-evidence.mts
DIRECTOR_DEBUG_BROWSER=/path/to/chromium node examples/rule-adventure/check-ui.mjs
bun test tests/rule-adventure-draft.test.ts
```
native-job.json 不含音频，可直接渲染静音版本。record-evidence 检查真实媒体、原生回执、创建隔离项目及冻结事件轨、记录作者真实应用方法和真实渲染的使用证据，批次保持待用户审查。check-ui 验证真实首稿上下文、原生技能选择器和实际请求负载；请求以本地无模型响应测试，不伪造在线模型试跑。真实工作台在线模型未调用，Windows 和真机手机未测试。成片、真实日志、截图、源码补丁单独附入验收包，不将大型二进制和数据库提交到 Git。
