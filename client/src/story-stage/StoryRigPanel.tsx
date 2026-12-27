import {useState} from "react";
import {storyRigRoles,storyRigMappingSchema,validateStoryRigCatalog,suggestStoryRigJoints,type StoryRigMapping,type StoryRigRole} from "../../../shared/story-model-rig";
import type {StoryRigReport} from "./story-model-rig";

const labels:Record<StoryRigRole,string>={
 leftUpperArm:"左上臂",leftLowerArm:"左前臂",leftHand:"左腕",rightUpperArm:"右上臂",rightLowerArm:"右前臂",rightHand:"右腕",
 leftUpperLeg:"左大腿",leftLowerLeg:"左小腿",leftFoot:"左脚踝",rightUpperLeg:"右大腿",rightLowerLeg:"右小腿",rightFoot:"右脚踝",
};

export default function StoryRigPanel({report,rig,modelSha,apply,clear}:{report?:StoryRigReport;modelSha:string;rig?:StoryRigMapping|null;apply:(rig:StoryRigMapping)=>void;clear:()=>void}){
 const [joints,setJoints]=useState<Partial<Record<StoryRigRole,string>>>(()=>rig?.joints??{});
 const [forward,setForward]=useState<StoryRigMapping["forward"]>(rig?.forward??"+z");
 const bones=report?.bones??[];
 const parsed=storyRigMappingSchema.safeParse({model_sha256:modelSha,forward,joints});
 const valid=parsed.success?validateStoryRigCatalog(parsed.data,bones):"请选择 12 个不同的关节";
 return <details className="story-object-settings" open={!!rig||undefined}>
  <summary>外部模型骨骼 · {report?.active?"已绑定":rig?"待校验":"未绑定"}</summary>
  {report?.error&&<p role="alert" className="story-error">{report.error}</p>}
  {!report?<p className="story-hint">正在读取模型和蒙皮骨架；无映射时保留模型原始姿态。</p>:!bones.length?
   <p className="story-hint">未发现可映射的蒙皮骨骼，此模型继续作为普通道具。</p>:<>
   <p className="story-hint">已读取 {bones.length} 个蒙皮关节；按角色自己的左右选择。先映射，再使用站立、走路、招手、伸手表演。</p>
   <button type="button" className="app-button" onClick={()=>setJoints(suggestStoryRigJoints(bones))}>名称匹配建议</button>
   <label className="story-plain">模型正前方<select aria-label="模型正前方" value={forward} onChange={e=>setForward(e.currentTarget.value as StoryRigMapping["forward"])}>
    {(["+z","-z","+x","-x"] as const).map(axis=><option key={axis} value={axis}>{axis.toUpperCase()}</option>)}
   </select></label>
   <div className="story-settings-fields">
    {storyRigRoles.map(role=><label key={role} className="story-plain">{labels[role]}<select aria-label={"骨骼映射 "+labels[role]} value={joints[role]??""} onChange={e=>{const value=e.currentTarget.value;setJoints(old=>({...old,[role]:value}));}}>
     <option value="">请选择</option>
     {bones.map(bone=><option key={bone.path} value={bone.path}>{bone.name} ({bone.path})</option>)}
    </select></label>)}
   </div>
   <p className="story-hint">{valid??"骨链结构检查通过；应用后由三维视口校验和驱动实际骨骼。"}</p>
   <button type="button" className="app-button" disabled={!parsed.success||!!valid} onClick={()=>{if(parsed.success&&!valid)apply(parsed.data)}}>应用骨骼映射</button>
  </>}
  {rig&&<button type="button" className="app-button story-quiet" onClick={clear}>取消骨骼驱动（保留模型与走位）</button>}
  <p className="story-hint">V1 为四肢方向迁移，保留源模型骨长与材质；不会自动匹配任意骨架、修复脚滑、抓握、躯干/面部或全身 IK。模型仍用普通接触锚点和用户指定碰撞代理。</p>
 </details>;
}
