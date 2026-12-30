import {environmentSoundSamples} from "../../../shared/render-direction";
import {verifyStorySoundBindings} from "./lib/story-sound";
import {sampleTracks} from "../../../shared/spatial-field";
import {and,eq} from "drizzle-orm";
import {z,defineAction,type Ctx} from "../../../runtime/actions";
import {applyStoryStageOperations,createEmptyStoryStage,storyStageOperationsSchema,storyStageSchema,type StoryStage} from "../../../shared/story-stage";
import {buildStoryEnvironment,storyEnvironmentInputSchema} from "../../../shared/story-environment";
import * as schema from "../schema";
import { verifyStoryModelBindings } from "./lib/story-models";
import {audited,BusinessError} from "./lib/audit";

const address=z.strictObject({project_id:z.number().int().positive()});
const version=z.number().int().nonnegative();
const write=address.extend({expected_revision:version});
const response=z.strictObject({revision:version,stage:storyStageSchema});
const conflict=()=>new BusinessError("剧情影棚已有新修订，请重新读取场景后再提交");
export async function readStoryStage(ctx:Ctx,projectId:number){
 const db=ctx.db<typeof schema>();
 const [project]=await db.select({id:schema.projects.id}).from(schema.projects).where(eq(schema.projects.id,projectId));
 if(!project)throw new BusinessError("项目不存在");
 const table=schema.projectStoryStages;
 const [row]=await db.select().from(table).where(eq(table.projectId,projectId));
 return row?{revision:row.revision,stage:storyStageSchema.parse(JSON.parse(row.stageJson))}:{revision:0,stage:createEmptyStoryStage()};
}
async function save(ctx:Ctx,projectId:number,previous:Awaited<ReturnType<typeof readStoryStage>>,stage:StoryStage){
 verifyStoryModelBindings(ctx,projectId,previous.stage,stage);
 verifyStorySoundBindings(ctx,projectId,previous.stage,stage);
 const stageJson=JSON.stringify(stage);
 if(previous.revision>0&&stageJson===JSON.stringify(previous.stage))return previous;
 const revision=previous.revision+1;
 if(!Number.isSafeInteger(revision))throw new BusinessError("剧情影棚修订号已达上限");
 const db=ctx.db<typeof schema>(),table=schema.projectStoryStages, values={revision,stageJson};
 const updated=await(previous.revision===0
   ?db.insert(table).values({projectId,...values}).onConflictDoNothing({target:table.projectId}).returning({revision:table.revision})
   :db.update(table).set(values).where(and(eq(table.projectId,projectId),eq(table.revision,previous.revision))).returning({revision:table.revision}));
 if(!updated.length)throw conflict();
 ctx.invalidateQueries(["getStoryStage"]);
 return {revision,stage};
}
export const storyStageDirectorGuide=[
 "set_render_direction.changes 可独立设置 quality=draft/balanced/final/auto、exposure(0.45..2.2)、saturation(0..1.8)、contrast(0.55..1.55)、warmth(-0.35..0.35)、bloom(0..0.8)、mist(0..1)、rim(0..2)、detail(0..1)、vignette(0..0.6)、floor_reflection(0..0.85)、reflection_ripple(0..1)、world_grain(0..1)、slope_shadows(boolean)。后三类表面能力默认关闭：反射仅水平地面，材质和坡度修正仅原生标准材质地面/刚性道具。clear_render_direction 恢复原有渲染。画质自动分级仅实时预演，光栅导出固定完整画质；不改变镜头、物体、动作。",
 "set_environment_sound 按 id 局部更新最多4路环境声，首次须 asset:{ref,sha256,bytes} 为本项目已登记音源。gain 0..0.8、link=constant/master/track，track 须 track_id，invert 可反转增益，offset 为源起始秒数 0..120。remove_environment_sound 按 ID 删除。源文件循环，跟随时间轴，预演需人工点击播放授权音频；光栅出片自动混入已绑定环境声，旧场景仍无声。",

 '图文用 kind=box 加 graphic:{kind:"text",text:"飞鸟"} 或 graphic:{kind:"star"|"ring"|"diamond"}。单行不超过24字符，scale 的 X/Y 是宽高，null 还原方块。用 update_object 局部替换 graphic。转化支持普通 GLB 网格，先登记并校验原件。',
 "set_transfer 以 id 局部更新物体转化。首次 changes 必填 from、to (不同对象 ID)、start、end (片内秒数，至少0.1秒)。端点不可复用。remove_transfer 按 id 移除。最多8组、合计16384粒子。",
 "changes 可选 count 64..8192、seed 1..2147483647（均整数）、arc 高度与 bend 深度 -10..10 米、spread 0..4 米、turns -5..5 圈、tint #RRGGBB、stagger 0..0.6。samples.transfers 为时间进度；对象 amount 仅表示影响场。",
 "先用 update_field 启用主场。set_field_track 用 id 和 changes 局部编排最多12轨，changes.target 取街道、溪谷或对象，exit:true 表示经过后退场，options 覆盖主场时间、波形和进度等参数。每种布景只能绑定一轨，显式布景轨取代主场布景选择。style 全局共享。",
 "update_object 的 field_track 指向轨道 id，null 恢复主场，配合 field_response 使用。删除轨道用 remove_field_track，引用须在同批解除。samples.tracks 给出轨道进度，objects 给出局部响应。",
 "update_field.changes 局部修改 stage.spring，保留其余参数。set=溪谷/街道/仅对象，mode=关/圆形/方形/横扫，style=晴昼/晚霞/月夜。",
 "x,z 为 -5..5 米，width 0.4..4 米，noise 0..1，wind 0..2，reverse 布尔。start 0..0.8、end 0.2..1 为全片比例，间隔至少 0.05。",
 "progress 是可选进度轨，最多48点，at 为区间内时间比例，value 为进度比例，均为 0..1。at 严格递增。ease 控制至下一点的 linear/smooth/hold。空数组恢复匀速。reverse 最后执行。",
 "update_object.changes.field_response=不参与/生长/聚合/旋入，field_delay 0..0.35 米。读取对象基础位置，区域外不受影响。AI 可同批改机位、走位与道具。",
 "getStoryStage 传 preview:{expected_revision,operations} 只返回 proposed_stage，stage 保持原样。sample_seconds 最多16个秒数，samples 为候选数据采样，非画面。确认后原批次提交 patchStoryStage。",
 "可选 bpm 为 40 到 240 的动效拍格，未写时保持旧场景原样。启用后可用 update_scene.changes.bpm 写入，null 清除。默认建议 120。只把切镜、标注揭示、零件锁定和声音重音等关键语义事件对齐拍或小节，不要强迫旁白或微动作加速、减速或等待。"
];
const inspection=address.extend({director:z.boolean().optional(),preview:z.strictObject({expected_revision:version,operations:storyStageOperationsSchema}).optional(),sample_seconds:z.array(z.number().min(0).max(120)).max(16).optional()});
const inspectionResult=response.extend({
 guide:z.array(z.string()).optional(),proposed_stage:storyStageSchema.optional(),
 samples:z.array(z.strictObject({seconds:z.number(),progress:z.number(),transfers:z.array(z.strictObject({id:z.string(),progress:z.number()})).optional(),tracks:z.array(z.strictObject({id:z.string(),progress:z.number()})).optional(),objects:z.array(z.strictObject({id:z.string(),amount:z.number()})),audio:z.array(z.strictObject({id:z.string(),gain:z.number(),source_seconds:z.number()})).optional()})).optional()
});
export const storyStageActions={
 getStoryStage: defineAction({
   readOnly: true,description:"读取项目的当前剧情影棚、修订、演员与道具、表演点和镜头；位置单位为米，角度为度，时间为秒；kind=model 的对象绑定原始 GLB 资源 ID、ref、sha256、bytes。可选空间影响场、粒子转化、渲染方向、环境声与 bpm 拍格默认关闭。传 director:true 查看这些操作说明，preview 可只读预演批量修改，sample_seconds 按秒采样。",request:inspection,response:inspectionResult,
   handler:async(ctx,args)=>{
    const current=await readStoryStage(ctx,args.project_id);
    if(args.preview&&args.preview.expected_revision!==current.revision)throw conflict();
    const stage=args.preview?applyStoryStageOperations(current.stage,args.preview.operations):current.stage;
    if(args.preview){verifyStoryModelBindings(ctx,args.project_id,current.stage,stage);verifyStorySoundBindings(ctx,args.project_id,current.stage,stage);}
    const samples=args.sample_seconds?.map(seconds=>{
     if(seconds>stage.duration)throw new BusinessError("采样超出场景时长");
     const {main,tracks,amount}=sampleTracks(stage,seconds);
     return {seconds,progress:main?.progress??0,...(stage.transfers?.length?{transfers:stage.transfers.map(t=>({id:t.id,progress:Math.max(0,Math.min(1,(seconds-t.start)/(t.end-t.start)))}))}:{}),...(tracks.length?{tracks:tracks.map(t=>({id:t.track.id,progress:t.progress}))}:{}),objects:stage.objects.map(o=>({id:o.id,amount:amount(o)})),...(stage.environment_audio?.length?{audio:environmentSoundSamples(stage,seconds)}:{})};
    });
    return {...current,...(args.director?{guide:storyStageDirectorGuide}:{}),...(args.preview?{proposed_stage:stage}:{}),...(samples?{samples}:{})};
   }}),
 saveStoryStage:defineAction({
  description:"用当前修订号保存完整剧情影棚。未写入的空间影响场、粒子转化、渲染方向与环境声保持关闭。AI 局部改动优先用 patchStoryStage。",
  request:write.extend({stage:storyStageSchema}),response,
  handler:(ctx,args)=>audited(ctx,{module:"剧情影棚",action:"保存场景",targetType:"project",targetId:args.project_id},async()=>{
   const before=await readStoryStage(ctx,args.project_id);if(before.revision!==args.expected_revision)throw conflict();return save(ctx,args.project_id,before,args.stage);
  }),
 }),
 patchStoryStage:defineAction({
  description:"空间渲染可用 update_field、set_field_track、set_transfer；光影用 set_render_direction / clear_render_direction；环境声用 set_environment_sound / remove_environment_sound。set_render_direction.changes 可选 floor_reflection(0..0.85，默认关闭)、reflection_ripple(0..1，默认关闭)、world_grain(0..1，默认关闭)、slope_shadows(boolean，默认关闭)。示例：{\"kind\":\"set_render_direction\",\"changes\":{\"floor_reflection\":0.71,\"reflection_ripple\":0.32,\"world_grain\":0.45,\"slope_shadows\":true}}。先 getStoryStage 传 director:true 读说明，preview 只读试算。按稳定对象 ID 和秒数原子化编辑剧情影棚；匹配当前修订才保存，未指明的对象、镜头和表演不变。旧场景不传这些字段时保持原渲染路径。模型先用 resources --id <资源ID> --level 3 取得原件 ref、sha256、bytes，add_object kind=model，model.resource_id 为资源 ID；scale 是原件米制倍率，set_object_key 可带 scale。表情为独立 face 轨；update_object 设置 face，set_face_key/remove_face_key 只编辑表情时间点。set_face_key.key 可选 branch=standard|toon-exaggerated（默认 standard，行为不变）；夸张分支可传 toon_preset、toon_strength(0..1) 与部分 toon 通道，服务端映射回 15 通道并保留 toon 以便时间轴回显。模型 face.binding 必须绑定原件指纹与实际 morph target。内置演员可用 update_object.actor_look(kind=line-art,ink,stroke) 切换原生三维清线；character 可选 human/cat，surface 可选 flat/cel；基础几何 surface_profile 可选 kind=cel 与 wood/water/fabric 等材质角色；null 恢复原材质。标准原点至 +Y 一米的 GLB 连接段可设 span.from_id/to_id 和局部 from_anchor/to_anchor；在本体物理和接触求值后自动确定线段姿态，非绳索物理。",
  request:write.extend({operations:storyStageOperationsSchema}),response,
  handler:(ctx,args)=>audited(ctx,{module:"剧情影棚",action:"定向修改场景",targetType:"project",targetId:args.project_id},async()=>{
   const before=await readStoryStage(ctx,args.project_id);if(before.revision!==args.expected_revision)throw conflict();
   return save(ctx,args.project_id,before,applyStoryStageOperations(before.stage,args.operations));
  }),
 }),
 buildStoryStageEnvironment:defineAction({
  description:"在剧情影棚生成可编辑的空影棚、室内或街巷布景及自动机位。默认只返回预案；apply:true 只保存到尚未编排的项目，绝不覆盖已有场景。props 最多 20 个自定义基础道具，ID 唯一且不使用 set- 前缀；基点坐标 X/Z −12～12 m、Y 0～6 m，尺寸 0.05～6 m。lighting 可选 day/dusk/night，默认 day。",
  request:write.extend(storyEnvironmentInputSchema.shape).extend({apply:z.boolean().default(false)}),
  response:response.extend({applied:z.boolean()}),
  async handler(ctx,args){
   const proposal=storyEnvironmentInputSchema.safeParse({preset:args.preset,title:args.title,lighting:args.lighting,props:args.props});
   if(!proposal.success)throw new BusinessError(proposal.error.issues[0]?.message??"布景参数无效");
   const plan=async()=>{
    const before=await readStoryStage(ctx,args.project_id);
    if(before.revision!==args.expected_revision)throw conflict();
    return {before,stage:buildStoryEnvironment(proposal.data)};
   };
   if(!args.apply){
    const {before,stage}=await plan();
    return {revision:before.revision,stage,applied:false};
   }
   return audited(ctx,{module:"剧情影棚",action:"搭建布景",targetType:"project",targetId:args.project_id},async()=>{
    const {before,stage}=await plan();
    if(before.revision!==0&&JSON.stringify(before.stage)!==JSON.stringify(createEmptyStoryStage()))
     throw new BusinessError("项目已有已保存的剧情场景；可预览新布景，但不能直接覆盖。");
    return {...await save(ctx,args.project_id,before,stage),applied:true};
   });
  },
 }),
};
