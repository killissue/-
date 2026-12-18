import { z } from "zod";
import {
  createEmptyStoryStage, DEFAULT_STORY_STAGE_ENVIRONMENT, storyStageObjectSchema, storyStageSchema,
  type StoryStageEnvironment, type StoryStageObject, type StoryStageVector,
} from "./story-stage";

export const storyEnvironmentPresetSchema = z.enum(["studio", "room", "street"]);
export const storyEnvironmentLightingSchema = z.enum(["day", "dusk", "night"]);
const propCoordinate = z.number().min(-12).max(12);
const propSize = z.number().min(.05).max(6);
export const storyEnvironmentPropSchema = storyStageObjectSchema.pick({ id: true, name: true, color: true }).extend({
  kind: z.enum(["box", "sphere", "cylinder", "cone"]),
  position: z.tuple([propCoordinate, z.number().min(0).max(6), propCoordinate]),
  scale: z.tuple([propSize, propSize, propSize]),
});
export const storyEnvironmentInputSchema = z.strictObject({
  preset: storyEnvironmentPresetSchema,
  title: storyStageSchema.shape.title.optional(),
  lighting: storyEnvironmentLightingSchema.default("day"),
  props: z.array(storyEnvironmentPropSchema).max(20).default([]),
}).refine(input => new Set(input.props.map(prop => prop.id)).size === input.props.length, { message: "自定义道具 ID 不能重复", path: ["props"] })
  .refine(input => input.props.every(prop => !/^set-/i.test(prop.id)), { message: "道具 ID 不能使用布景保留前缀 set-", path: ["props"] });
export type StoryEnvironmentInput = z.input<typeof storyEnvironmentInputSchema>;

// Shapes are grounded at position.y, not centered there. Everything above the infinite preview floor is an ordinary editable object.
function box(id: string, name: string, position: StoryStageVector, scale: StoryStageVector, color: string): StoryStageObject {
  return { id: "set-" + id, name, kind: "box", position, scale, rotation: [0,0,0], color, keys: [] };
}

function room() {
  return [
    box("room-back", "后墙", [0,0,-4.5], [10,3.4,.24], "#bca88c"),
    box("room-left", "左侧墙", [-4.9,0,-2.65], [.24,3.4,3.7], "#918d82"),
    box("room-inset", "墙面饰板", [1.8,.5,-4.32], [3.8,2.35,.12], "#766d60"),
    box("room-window", "窗面", [-1.6,1.45,-4.31], [2.3,1.4,.13], "#91a9af"),
    box("room-window-mullion", "窗框竖边", [-1.6,1.44,-4.20], [.13,1.43,.10], "#515650"),
    box("room-window-sill", "窗台", [-1.6,1.39,-4.17], [2.65,.13,.36], "#645c4e"),
    box("room-console", "矮柜", [-3.3,0,-1.65], [1.7,.9,.66], "#82735e"),
    box("room-bench", "长凳", [3.45,0,-1.65], [1.6,.55,.74], "#916554"),
  ];
}
function street() {
  const objects=[
    box("street-road", "路面", [0,0,-.6], [6,.05,16], "#51575e"),
    box("street-sidewalk-left", "左侧人行道", [-4.12,0,-.6], [2.25,.15,16], "#8c8b85"),
    box("street-sidewalk-right", "右侧人行道", [4.12,0,-.6], [2.25,.15,16], "#9b978b"),
  ];
  for(let i=0;i<5;i++)objects.push(box("street-mark-"+(i+1), "道路中心线 "+(i+1), [0,.05,4.8-i*2.65], [.12,.05,1.36], "#c4aa68"));
  for(let i=0;i<3;i++){
    for(const side of [-1,1] as const){
      const suffix=(side<0?"left-":"right-")+(i+1), z=.8-i*3.6, h=3.7+i*.6;
      objects.push(box("street-building-"+suffix, (side<0?"左侧":"右侧")+"楼体 "+(i+1), [6.1*side,0,z], [2.15,h,3.2],
        side<0?["#71675f","#867d76","#677a81"][i]!:["#8d7462","#776e6a","#748598"][i]!));
      objects.push(box("street-window-"+suffix, (side<0?"左侧":"右侧")+"窗面 "+(i+1), [(6.1-1.1)*side,h*.46,z+.28], [.10,1.12,1.1], side<0?"#a3bcc4":"#c7ad91"));
    }
  }
  return objects;
}

const titles = { studio: "空景影棚", room: "室内布景", street: "街巷布景" } as const;
const floors = { studio: "#43474a", room: "#6c5949", street: "#4f555c" } as const;
const lights: Record<z.infer<typeof storyEnvironmentLightingSchema>, Omit<StoryStageEnvironment,"floor_color">> = {
  day: { background_color:"#8095a7", light_color:"#fff0d8", light_intensity:2.65, fill_intensity:1.06, light_position:[-6,10,7] },
  dusk: { background_color:"#6c596b", light_color:"#ffb879", light_intensity:2.05, fill_intensity:.73, light_position:[-8,4.5,5] },
  night: { background_color:"#192338", light_color:"#9fbffb", light_intensity:1.15, fill_intensity:.50, light_position:[-5,8,5] },
};

export function buildStoryEnvironment(raw: StoryEnvironmentInput) {
  const input=storyEnvironmentInputSchema.parse(raw);
  const stage=createEmptyStoryStage();
  const objects=input.preset==="room"?room():input.preset==="street"?street():[];
  for(const prop of input.props)objects.push({...prop,rotation:[0,0,0],keys:[]});
  // Aim down the open side and slightly down into the set. Bounding sphere gives a stable margin around edit-ready props.
  let xmin=-3,xmax=3,ymax=2,zmin=-2,zmax=2;
  for(const object of objects){
    const [x,y,z]=object.position, [w,h,d]=object.scale;
    xmin=Math.min(xmin,x-w/2);xmax=Math.max(xmax,x+w/2);ymax=Math.max(ymax,y+h);
    zmin=Math.min(zmin,z-d/2);zmax=Math.max(zmax,z+d/2);
  }
  const target:StoryStageVector=[(xmin+xmax)/2,ymax*.39,(zmin+zmax)/2];
  const radius=Math.hypot((xmax-xmin)/2,ymax*.61,(zmax-zmin)/2);
  const fov=48;
  const distance=Math.max(8,radius/Math.sin(fov*Math.PI/360)*1.08);
  const position:StoryStageVector=[target[0]+distance*.03,target[1]+distance*.35,target[2]+distance];
  return storyStageSchema.parse({
    ...stage,title:input.title??titles[input.preset],objects,
    camera:{position,target,fov,keys:[]},
    environment:{
      ...(input.preset==="studio"&&input.lighting==="day"?DEFAULT_STORY_STAGE_ENVIRONMENT:lights[input.lighting]),
      floor_color:floors[input.preset],
    },
  });
}
