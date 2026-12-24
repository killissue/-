import {designResourceRecords} from "../design-library";
import {splitIntent} from "./visual-intent";
import {designResourceIds} from "../../../../shared/design-resources.mjs";

import {stageMetadataSchema,resourceStageGuidanceSchema,type ResourceStage,type ResourceStageGuidance} from "../../../../shared/resource-stage-guidance";
export {resourceStageGuidanceSchema,type ResourceStageGuidance} from "../../../../shared/resource-stage-guidance";
const norm=(s:string)=>s.normalize("NFKC").toLowerCase();
export function matchResourceStages(library:string,goal:string,stage:ResourceStage,projectId?:number,sceneText="",selectedIds:readonly string[]=[]):ResourceStageGuidance[]{
  try{
    const records=designResourceRecords(library,{projectId});
    const known=new Set(records.map(r=>r.id));
    const {positive,negative}=splitIntent(goal+"\n"+sceneText);
    const explicit=new Set([...designResourceIds(positive),...selectedIds]);
    const match=norm(positive),sceneMatch=norm(splitIntent(sceneText).positive),excluded=norm(negative);
    const rows:{entry:ResourceStageGuidance;score:number}[]=[];
    for(const record of records){
      if(record.complete_workflow||typeof record.title!=="string"||record.title.length>160)continue;
      const meta=stageMetadataSchema.safeParse(record.stage_guidance);
      if(!meta.success)continue;
      const data=meta.data.stages[stage];if(!data)continue;
      if(meta.data.triggers.some(t=>excluded.includes(norm(t)))||excluded.includes("[forma:design-assets/"+record.id+"]"))continue;
      const hits=[...new Set([...meta.data.triggers.filter(t=>match.includes(norm(t))),...(data.scene_triggers??[]).filter(t=>sceneMatch.includes(norm(t))&&!excluded.includes(norm(t)))])].sort((a,b)=>b.length-a.length);
      if(!hits.length&&!explicit.has(record.id))continue;
      const result=resourceStageGuidanceSchema.safeParse({resource_id:record.id,title:record.title,stage,via:explicit.has(record.id)?"明确引用":hits[0],guidance:data.guidance,skill_slug:data.skill_slug,resources:data.resources.filter(id=>known.has(id))});
      if(result.success)rows.push({entry:result.data,score:explicit.has(record.id)?100:Math.min(50,hits[0]!.length)});
    }
    return rows.sort((a,b)=>b.score-a.score||a.entry.resource_id.localeCompare(b.entry.resource_id)).slice(0,2).map(r=>r.entry);
  }catch{return [];}
}
