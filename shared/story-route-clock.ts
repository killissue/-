import { z } from "zod";
import { compileStoryEventTrack } from "./story-event-track";
const routeNames=["storybook","paper","motion"] as const;
const entry=z.strictObject({event:z.string().min(1).max(64),edge:z.enum(["start","end"]),localFrame:z.number().finite().min(0).max(14400)});
export const storyRouteBindingsSchema=z.strictObject({schema:z.literal("forma-story-route-bindings/v1"),routes:z.strictObject({storybook:z.array(entry).max(100),paper:z.array(entry).max(100),motion:z.array(entry).max(100)}),paper_boundaries:z.array(z.number().int().nonnegative()).max(100).default([])});
export type StoryRoute=typeof routeNames[number];
export function compileStoryRouteClock(track:unknown,bindings:unknown,route:StoryRoute){
 const shared=compileStoryEventTrack(track),config=storyRouteBindingsSchema.parse(bindings);
 const points=[...shared.track.shots.map(s=>({globalFrame:s.start,localFrame:s.start,name:"shot:"+s.id})),{globalFrame:shared.totalFrames,localFrame:shared.totalFrames,name:"end"},
 ...config.routes[route].map(b=>({globalFrame:b.edge==="start"?shared.eventFrame(b.event):shared.eventEnd(b.event),localFrame:b.localFrame,name:b.event+":"+b.edge}))].sort((a,b)=>a.globalFrame-b.globalFrame);
 const unique:typeof points=[];
 for(const p of points){
  const last=unique.at(-1);
  if(last?.globalFrame===p.globalFrame&&last.localFrame===p.localFrame)continue;
  if(last&&(p.globalFrame<=last.globalFrame||p.localFrame<=last.localFrame)||p.localFrame>shared.totalFrames)throw Error("路线 "+route+" 时间锚点交叉、越界或不一致："+p.name);
  unique.push(p);
 }
 function map(f:number,input:"globalFrame"|"localFrame",output:"globalFrame"|"localFrame"){
  if(!Number.isFinite(f)||f<0||f>shared.totalFrames)throw Error("路线取样时刻越界");
  const upper=unique.findIndex(p=>p[input]>=f);
  const b=unique[upper]!;
  if(b[input]===f||upper===0)return b[output];
  const a=unique[upper-1]!;
  return a[output]+(b[output]-a[output])*(f-a[input])/(b[input]-a[input]);
 }
 return {shared,anchors:unique,localFrame:(f:number)=>map(f,"globalFrame","localFrame"),globalFrame:(f:number)=>map(f,"localFrame","globalFrame")};
}
