import { reviewGeometrySchema } from "./review-geometry";
import { z } from "zod";
export const reverseSourceSchema=z.object({
  id:z.string().regex(/^[a-f0-9]{64}$/), start:z.number().finite().nonnegative().max(180), end:z.number().finite().positive().max(180),
}).refine(part=>part.end>part.start,"片段终点必须晚于起点");
export type ReverseSource=z.output<typeof reverseSourceSchema>;

// 原片播放时间（不是项目帧号，也不声称是解码器的精确帧 PTS）。
export const roiFormat = "原画面左上角为原点，roi 依次为左、上、宽、高，均为 0–1 的比例，second 为原片秒数。drawing 为精确标记，point 是点，stroke 的末点是箭头指向，frame 是整帧。";
export const sourceMarkSchema = z.object({
  id: z.string().regex(/^[a-f0-9]{64}$/),
  second: z.number().finite().nonnegative().max(180),
  basis: z.enum(["media", "timeline"]),
  drawing: z.union([
    z.object({kind:z.literal("point"), x:z.number().min(0).max(1), y:z.number().min(0).max(1)}),
    z.object({kind:z.literal("frame")}),
    reviewGeometrySchema,
  ]).optional(),
  roi: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().positive().max(1), z.number().positive().max(1)])
    .refine(([x,y,w,h])=>x+w<=1 && y+h<=1).optional(),
});

// Only measured point/rectangle centres from the SAME named subject and scene.
// Hold both endpoints. These are portable screen coordinates, never evidence of
// successful tracking, depth, contact, or camera compensation.
export const annotatedTrackSchema=z.object({
  name:z.string(),basis:z.literal("manual"),fps:z.number(),frames:z.number(),
  keys:z.array(z.tuple([z.number(),z.number(),z.number()]))
});
export function annotatedTracks(source:ReverseSource,fps:number,frames:number,marks:unknown){
  const rows=z.array(z.object({note:z.string().optional(),frame:z.number().int(),source_mark:sourceMarkSchema.optional()})).safeParse(marks);
  if(!rows.success||frames<2)return [];
  const groups=new Map<string,Map<number,[number,number]>>();
  const conflicts=new Set<string>();
  for(const {note,frame,source_mark:m} of rows.data){
    const name=note?.trim();
    if(!name||!m?.roi||m.id!==source.id||m.second<source.start||m.second>=source.end||
       frame<0||frame>=frames||m.drawing?.kind==="stroke"||m.drawing?.kind==="frame")continue;
    const [x,y,w,h]=m.roi;
    const point:[number,number]=m.drawing?.kind==="point"?[m.drawing.x,m.drawing.y]:[x+w/2,y+h/2];
    const group=groups.get(name)??new Map<number,[number,number]>();
    if(group.has(frame))conflicts.add(name);
    group.set(frame,point);groups.set(name,group);
  }
  return [...groups].flatMap(([name,group])=>{
    if(group.size<2||conflicts.has(name))return [];
    const keys=[...group].sort(([a],[b])=>a-b).map(([f,[x,y]]):[number,number,number]=>[f,x,y]);
    const first=keys[0]!,last=keys[keys.length-1]!;
    if(first[0]>0)keys.unshift([0,first[1],first[2]]);
    if(last[0]<frames-1)keys.push([frames-1,last[1],last[2]]);
    return [{name,basis:"manual" as const,fps,frames,keys}];
  });
}
