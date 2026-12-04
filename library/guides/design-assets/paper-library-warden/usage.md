# 机器人馆长 · 人物动作卡

来源为《静音管理员》原创素材，使用纸片舞台动画生成包 v1.6 烘焙。

图书馆管理员角色，含指向、侧听、警报、慌张、静音和撕纸姿势。

## 调用

将 characters/cards/warden-manifest.json 中的 cards 合并到项目人物清单，把 motions/warden-motions.json 的 clips 合并到项目动作注册表。镜头表用 motion-lib.cuesFor 引用动作 ID，保留 feet、eyes 和 shadowFeet。服装、场景和剧情可独立更换。
