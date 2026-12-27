import {test,expect} from "bun:test";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {story,people,isolated,plan,FPS,FRAMES,DURATION} from "../examples/storybook-persona-baseline/story.mjs";
import {storybookPersonaIds} from "../shared/storybook-persona";
import {evaluateStoryStage,storyStageSchema} from "../shared/story-stage";
import {loadDesignRegistry} from "../server/src/design-registry";
test("specified paper-neighborhood baseline is native, reproducible and registered",()=>{
 const stage=storyStageSchema.parse(story());
 expect([FPS,FRAMES,DURATION]).toEqual([24,240,10]);
 expect(plan.plan.shots.reduce((n:number,s:{frames:number})=>n+s.frames,0)).toBe(FRAMES);
 expect(people().map((p:{id:string})=>p.id)).toEqual([...storybookPersonaIds]);
 for(const id of storybookPersonaIds){
  for(const angle of [0,45,180])expect(isolated(id,angle).objects[0]!.actor_look?.persona).toBe(id);
 }
 expect(stage.objects.every(o=>o.actor_look?.surface==="storybook"&&o.actor_look.persona)).toBe(true);
 const at=evaluateStoryStage(stage,3.5);evaluateStoryStage(stage,9);expect(evaluateStoryStage(stage,3.5)).toEqual(at);
 const registry=loadDesignRegistry();
 expect(registry.issues).toEqual([]);
 expect(registry.systems.find(s=>s.id==="skeletal-motion")!.unit_ids).toContain("recipes/storybook-persona-baseline");
 const evidence=JSON.parse(readFileSync(resolve(import.meta.dir,"../examples/storybook-persona-baseline/reference-evidence.json"),"utf8"));
 expect(evidence.reference_media.screenGrain).toBe(false);
 expect(evidence.reference_media.media.frames).toBe(FRAMES);
 expect(evidence.native_seek_repeat).toBe(true);
});
