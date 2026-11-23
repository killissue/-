import { z } from "zod";

export const musicKeyPattern = /^[a-f0-9]{64}$/;
export const musicKey = z.string().regex(musicKeyPattern);
export const musicMaxSeconds = 120;
export const musicMaxUpload = 15 * 1024 * 1024;
export const musicInstant = z.number().int().min(0).max(musicMaxSeconds * 1000);
export const musicKind = z.enum(["beat","onset"]);
export const musicUse = z.enum(["transition","action"]);
export const musicPoint = z.object({ kind:musicKind, ms:musicInstant });
export const musicMark = musicPoint.extend({ use:musicUse });
const metadata = z.object({
  key:musicKey, duration_ms:musicInstant.min(250), bpm:z.number().min(10).max(400).nullable(),
  version:z.string().regex(/^\d+\.\d+\.\d+$/),
});
const ordered = (values:number[],duration:number) => values.every((value,i)=>value<duration&&(!i||value>values[i-1]!));
export const musicAnalysisSchema = metadata.extend({
  beats:z.array(musicInstant).max(500), onsets:z.array(musicInstant).max(1500),
}).refine(item=>ordered(item.beats,item.duration_ms)&&ordered(item.onsets,item.duration_ms),"时间点顺序或范围无效");
const referenceInput = z.object({
  key:musicKey, title:z.string().trim().min(1).max(120), source_start_ms:z.number().int().min(0).max(86_400_000),
  start_frame:z.number().int().min(0).max(1_000_000), marks:z.array(musicMark).max(40),
});
export const musicReferenceInput = referenceInput.refine(item=>
  new Set(item.marks.map(musicPointId)).size===item.marks.length,"节拍标记重复");
export const musicReferenceSchema = referenceInput.extend(metadata.omit({key:true}).shape)
  .refine(item=>item.marks.every(point=>point.ms<item.duration_ms)&&new Set(item.marks.map(musicPointId)).size===item.marks.length,"节拍标记重复或超出参考区间");
export type MusicAnalysis = z.infer<typeof musicAnalysisSchema>;
export type MusicReference = z.infer<typeof musicReferenceSchema>;
export type MusicReferenceInput = z.infer<typeof musicReferenceInput>;
export type MusicPoint = z.infer<typeof musicPoint>;
export type MusicMark = z.infer<typeof musicMark>;
export function musicPointId(point:MusicPoint) {return `${point.kind}:${point.ms}`;}
export function musicFrame(start:number,ms:number,fps:number) {return start+Math.round(ms*fps/1000);}
export const musicUseLabel = {transition:"转场",action:"主体动作"} as const;
export const musicKindLabel = {beat:"拍点",onset:"声音起点"} as const;
