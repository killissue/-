# 骨骼与角色表演

系统 ID 为 skeletal-motion，继承 core。可在设计系统页管理单元，将此系统按需加入项目设计系统栈。使用方法见 units/skills/character-performance/SKILL.md。

## 维护约定

- 双骨骼求解以 shared/skeletal-motion/limb-ik.mjs 为准，动作与姿态接口在同目录的 actor-motion.mjs，统一动作目录和采样入口为 action-library.mjs（1.1.0）。单元通过 runtime.entry 跟踪实现哈希。运行代码独立存放，移除系统登记不会删除舞台依赖。
- 故事舞台由 client/src/story-stage/story-viewport-engine.ts 消费动作采样。VRM 绑定适配器位于 integrations/humanoid-rig/rig.mjs。公共标志小人的在线资源仅保留 re-export，独立源码包需要自包含，包内由同步脚本从唯一共享源物化。不要在角色目录维护第二份动作算法。
- 修改算法或技能时更新对应 unit.json 和 system.json 的版本。依赖关系写在 relations.uses。不同角色的动作选择、脚底支撑和握点约束仍归各适配器负责。
- 执行 node scripts/sync-skeletal-motion.mjs 检查离线包。需要更新时，启动本地服务后追加 --apply。命令保留原始用户 source.zip，通过 saveDesignResource 更新 spatial-source.zip。
- 运行 bun test tests/design-units.test.ts tests/public-sign-contact.test.ts tests/skeletal-motion.test.mjs 验证登记、打包和真实角色。再运行 node tests/humanoid-rig-smoke.mjs 与 node tests/story-stage-browser.mjs 验证播放与渲染。


## 统一动作配方 1.1

- sampleSharedAction(id,time)：统一 pose/时间/动作元信息。idle、walk、wave、reach 可由影棚内置角色、已映射外部模型和公共小人调用；reach 源于公共小人原生搬运动作的伸手段，保留角色自身骨长，是无道具锁定的预演。
- carry：原始走近、抓取、转身完整版；公共小人原生 player 保留足底支撑、道具抓取与根轨迹。VRM 可显式 applyAction("carry", seconds,{allowDirectionOnly:true}) 仅迁移四肢方向并返回原生接触线索（不自动宣称完成目标接触）。影棚下拉框不接受未实现的接触搬运。
- 原有公共小人资源 ID、外观、原始源码、旧二维动作及可独立下载的空间源码包不变。共享携物配方和 IK 源按字节校验离线派生包。其在线资源入口现在引用唯一源；运行时仅显式提供两个公共模块，不开通任意共享文件访问。
