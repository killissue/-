import { expect, test } from "bun:test";
import { audioLanes, audioTimelineMatchesOutputs, reviewAudioSchema } from "../shared/review-audio";
const splash={id:"splash",label:"水花",start_frame:16,end_frame:57,preview_ref:"deliverables/splash.wav",peaks:[0,.45,1,.2]};
const tap={id:"tap",label:"碰撞",start_frame:47,end_frame:61};
const bed={id:"bed",label:"环境底声",start_frame:0,end_frame:90};
const audio={version:1,asset_ref:"deliverables/with-audio.mp4",fps:30,media_start_frame:0,media_frames:90,tracks:[
  {id:"hits",label:"动作",kind:"sfx",clips:[splash,tap]},
  {id:"ambient",label:"环境",kind:"ambience",clips:[bed]},
]};

test("audio metadata keeps overlapping sounds as independent clips",()=>{
  const plan=reviewAudioSchema.parse(audio);
  expect(audioLanes(plan.tracks[0]!.clips)).toEqual({lanes:2,placed:[{clip:splash,lane:0},{clip:tap,lane:1}]});
  expect(audioTimelineMatchesOutputs(plan,[{ref:audio.asset_ref},{ref:splash.preview_ref}])).toBe(true);
  expect(audioTimelineMatchesOutputs(plan,[{ref:audio.asset_ref}])).toBe(false);
  const noOverlap={...tap,start_frame:splash.end_frame};
  expect(audioLanes([noOverlap,splash]).lanes).toBe(1);
});

test("audio timeline rejects invalid coverage, duplicate ids and unsafe previews",()=>{
  const clips=(...items:unknown[])=>({...audio,tracks:[{...audio.tracks[0],clips:items}]});
  expect(reviewAudioSchema.safeParse(clips(splash,{...tap,end_frame:91})).success).toBe(false);
  expect(reviewAudioSchema.safeParse(clips(splash,{...tap,id:splash.id})).success).toBe(false);
  expect(reviewAudioSchema.safeParse(clips({...splash,end_frame:splash.start_frame})).success).toBe(false);
  expect(reviewAudioSchema.safeParse(clips({...splash,preview_ref:"deliverables/../splash.wav"})).success).toBe(false);
  expect(reviewAudioSchema.safeParse(clips({...splash,peaks:[0,2]})).success).toBe(false);
});
