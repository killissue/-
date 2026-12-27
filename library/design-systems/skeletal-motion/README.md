# 骨骼与角色表演

系统 ID 为 skeletal-motion，继承 core。可在设计系统页管理单元，将此系统按需加入项目设计系统栈。使用方法见 units/skills/character-performance/SKILL.md。

## 维护约定

- 双骨骼求解以 shared/skeletal-motion/limb-ik.mjs 为准，动作与姿态接口在同目录的 actor-motion.mjs。单元通过 runtime.entry 跟踪实现哈希。运行代码独立存放，移除系统登记不会删除舞台依赖。
- 故事舞台由 client/src/story-stage/story-viewport-engine.ts 消费动作采样。VRM 绑定适配器位于 integrations/humanoid-rig/rig.mjs。公共标志小人的独立源码包需要自包含，使用同一求解器的同步副本，避免手工改副本。
- 修改算法或技能时更新对应 unit.json 和 system.json 的版本。依赖关系写在 relations.uses。不同角色的动作选择、脚底支撑和握点约束仍归各适配器负责。
- 执行 node scripts/sync-skeletal-motion.mjs 检查离线包。需要更新时，启动本地服务后追加 --apply。命令保留原始用户 source.zip，通过 saveDesignResource 更新 spatial-source.zip。
- 运行 bun test tests/design-units.test.ts tests/public-sign-contact.test.ts tests/skeletal-motion.test.mjs 验证登记、打包和真实角色。再运行 node tests/humanoid-rig-smoke.mjs 与 node tests/story-stage-browser.mjs 验证播放与渲染。
