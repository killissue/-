import {z} from "zod";

// Stable child-index paths in a cloned glTF scene. The existing immutable model
// SHA pins this hierarchy; names are only display labels and can be duplicated.
export const storyRigRoles=["leftUpperArm","leftLowerArm","leftHand","rightUpperArm","rightLowerArm","rightHand",
 "leftUpperLeg","leftLowerLeg","leftFoot","rightUpperLeg","rightLowerLeg","rightFoot"] as const;
export type StoryRigRole=(typeof storyRigRoles)[number];
const path=z.string().max(384).regex(/^(?:0|[1-9][0-9]{0,5})(?:\/(?:0|[1-9][0-9]{0,5}))*$/);
export const storyRigForwardSchema=z.enum(["+z","-z","+x","-x"]);
export const storyRigMappingSchema=z.strictObject({
 model_sha256:z.string().regex(/^[a-f0-9]{64}$/),
 forward:storyRigForwardSchema,
 joints:z.strictObject(Object.fromEntries(storyRigRoles.map(role=>[role,path])) as Record<StoryRigRole,typeof path>),
}).refine(rig=>new Set(Object.values(rig.joints)).size===storyRigRoles.length,{message:"骨骼映射必须使用 12 个不同的关节"});
export type StoryRigMapping=z.infer<typeof storyRigMappingSchema>;

export const storyRigChains=[
 ["leftUpperArm","leftLowerArm","leftHand"],["rightUpperArm","rightLowerArm","rightHand"],
 ["leftUpperLeg","leftLowerLeg","leftFoot"],["rightUpperLeg","rightLowerLeg","rightFoot"],
] as const;
export type StoryRigBone={path:string;name:string;skins:number[]};
/** Structural precheck of a loaded skin's catalog, independent of the camera. */
export function validateStoryRigCatalog(rig:StoryRigMapping,bones:readonly StoryRigBone[]):string|null {
 const parsed=storyRigMappingSchema.safeParse(rig);
 if(!parsed.success)return parsed.error.issues[0]?.message??"骨骼映射不完整";
 const map=new Map(bones.map(b=>[b.path,b]));
 const chosen=storyRigRoles.map(role=>map.get(rig.joints[role]));
 if(chosen.some(b=>!b))return "映射引用了不存在或不属于蒙皮的骨骼";
 const [first,...other]=chosen;
 if(!first?.skins.some(skin=>other.every(b=>b?.skins.includes(skin))))return "12 个关节需属于同一蒙皮骨架";
 for(const [a,b,c] of storyRigChains){
  if(!rig.joints[b].startsWith(rig.joints[a]+"/")||!rig.joints[c].startsWith(rig.joints[b]+"/"))
   return "骨链必须连续向下： "+a+" → "+b+" → "+c;
 }
 // Limbs may have intermediary twist bones but must be separate branches.
 const roots=storyRigChains.map(chain=>rig.joints[chain[0]]);
 if(roots.some((root,i)=>roots.some((other,j)=>i!==j&&root.startsWith(other+"/"))))
  return "四肢起点不可互为祖先";
 return null;
}

/** Exact, unique canonical-name matches are only suggestions; no automatic
 * registration or guess by approximate name. Unknown rigs use manual paths. */
export function suggestStoryRigJoints(bones:readonly StoryRigBone[]):Partial<Record<StoryRigRole,string>>{
 const normalize=(name:string)=>name.toLowerCase().replace(/[^a-z0-9]/g,"");
 const result:Partial<Record<StoryRigRole,string>>={};
 for(const role of storyRigRoles){
  const matches=bones.filter(b=>normalize(b.name)===normalize(role));
  if(matches.length===1)result[role]=matches[0]!.path;
 }
 return result;
}
