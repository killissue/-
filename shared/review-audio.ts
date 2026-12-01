import { z } from "zod";

const id = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/i);
const label = z.string().trim().min(1).max(120);
const frame = z.number().int().min(0).max(10_000_000);
const safePath = /^deliverables\/(?:[\p{L}\p{N}_-][\p{L}\p{N}_.-]*\/)*[\p{L}\p{N}_-][\p{L}\p{N}_.-]*$/u;
const output = (suffix: RegExp) => z.string().max(600).refine(path => safePath.test(path) && suffix.test(path));
const clipSchema = z.object({
  id, label, start_frame: frame, end_frame: frame,
  preview_ref: output(/\.(wav|m4a|mp3|ogg|opus|flac)$/i).optional(),
  peaks: z.array(z.number().min(0).max(1)).min(2).max(128).optional(),
});
export const reviewAudioSchema = z.object({
  version: z.literal(1),
  asset_ref: output(/\.(mp4|webm|mov|m4v|ogv)$/i),
  fps: z.number().int().min(1).max(120),
  media_start_frame: frame,
  media_frames: frame.min(1),
  tracks: z.array(z.object({
    id, label, kind: z.enum(["dialogue","music","sfx","ambience","mix","other"]),
    clips: z.array(clipSchema).min(1).max(128),
  })).min(1).max(16),
}).refine(({tracks,media_frames,media_start_frame})=>{
  const clips=tracks.flatMap(track=>track.clips);
  return clips.length<=384 && tracks.every(track=>new Set(track.clips.map(clip=>clip.id)).size===track.clips.length) &&
    new Set(tracks.map(track=>track.id)).size===tracks.length && clips.every(c=>
      c.start_frame>=media_start_frame && c.end_frame>c.start_frame && c.end_frame<=media_start_frame+media_frames);
},"音轨和同轨片段 ID 必须唯一，片段时长必须在成片覆盖内");

export type ReviewAudio = z.infer<typeof reviewAudioSchema>;
export type ReviewAudioTrack = ReviewAudio["tracks"][number];
export type ReviewAudioClip = ReviewAudioTrack["clips"][number];

export function audioTimelineMatchesOutputs(timeline:ReviewAudio, outputs:readonly {ref:string}[]) {
  const refs=new Set(outputs.map(item=>item.ref));
  return refs.has(timeline.asset_ref) && timeline.tracks.every(track=>track.clips.every(clip=>!clip.preview_ref||refs.has(clip.preview_ref)));
}

/** Keep overlapping clips visible inside one track without changing their time or source. */
export function audioLanes<T extends {id:string;start_frame:number;end_frame:number}>(clips:readonly T[]) {
  const tails:number[]=[];
  const placed=[...clips].sort((a,b)=>a.start_frame-b.start_frame || a.end_frame-b.end_frame || a.id.localeCompare(b.id)).map(clip=>{
    const empty=tails.findIndex(end=>end<=clip.start_frame);
    const lane=empty===-1 ? tails.length : empty;
    tails[lane]=clip.end_frame;
    return {clip,lane};
  });
  return {lanes:Math.max(1,tails.length),placed};
}

// Separate from picture geometry: a clip note identifies the immutable delivered track and clip.
const audioTarget = { frame, output_ref:z.string().trim().min(1).max(1024) };
export const audioAnchorSchema = z.discriminatedUnion("kind",[
  z.object({ ...audioTarget, kind:z.literal("time") }),
  z.object({ ...audioTarget, kind:z.literal("clip"), track_id:id, clip_id:id }),
]);
export type ReviewAudioAnchor = z.infer<typeof audioAnchorSchema>;

export function findAudioClip(report:ReviewAudio|undefined, anchor:ReviewAudioAnchor|undefined) {
  if(!report || !anchor || anchor.kind!=="clip" || report.asset_ref!==anchor.output_ref) return null;
  const track=report.tracks.find(track=>track.id===anchor.track_id);
  const clip=track?.clips.find(clip=>clip.id===anchor.clip_id);
  return track && clip ? {track,clip} : null;
}
