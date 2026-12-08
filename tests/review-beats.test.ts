import { expect, test } from "bun:test";
import { beatsForVideo, checkBeatCoverage, compareBeat, narrationBeatsSchema } from "../shared/review-beats";

const timeline = {fps:30,total:270,scenes:[
  {id:"intro",title:"序幕",start:0,dur:30,moments:{}},
  {id:"night",title:"入夜",start:30,dur:210,moments:{}},
  {id:"outro",title:"天亮",start:240,dur:30,moments:{}},
]};
const full = {hasAudio:true,duration:9,videoStart:0,audioStart:0,audioEnd:9};
const beat = {scene_id:"night",key:"three",words:"三双眼睛",picture:"第三双亮起",criterion:"说三双时能数清",voice_frame:60,picture_frame:180};
const receipt = (ref: string, picture_frame = beat.picture_frame) => narrationBeatsSchema.parse({
  ref, sha256:"0".repeat(64), beats:[{...beat,picture_frame,tolerance_frames:2}],
});
const a = receipt("deliverables/a.mp4");
const b = receipt("deliverables/b.mp4", 61);
const batch = (id: string, ref: string, covers: string[], narration_beats?: typeof a) =>
  ({id,covers,outputs:[{ref}],narration_beats});

test("audience beat measures marked actual offsets, including early and intentionally offset cues", () => {
  expect(compareBeat(a.beats[0]!)).toEqual({offset:120,within:false});
  expect(compareBeat(b.beats[0]!)).toEqual({offset:1,within:true});
  expect(compareBeat({...a.beats[0]!,picture_frame:58})).toEqual({offset:-2,within:true});
  expect(compareBeat({...a.beats[0]!,picture_frame:50,expected_offset_frames:-10})).toEqual({offset:-10,within:true});
  expect(narrationBeatsSchema.safeParse({...a,beats:[beat,beat]}).success).toBe(false);
});

test("only the new film's own observations are current; unrelated shots don't surface the old beat", () => {
  const versions = [batch("a",a.ref,[],a),batch("draft","deliverables/draft.mp4",["night"]),batch("b",b.ref,[],b),
    batch("other","deliverables/other.mp4",["intro"]),batch("next","deliverables/next.mp4",[])];
  const read = (i: number) => beatsForVideo(versions,i,versions[i]!.outputs[0]!.ref,timeline);
  expect(read(0)).toEqual([{current:true,beat:a.beats[0]!}]);
  expect(read(1)).toEqual([{current:false,beat:a.beats[0]!}]);
  expect(read(2)).toEqual([{current:true,beat:b.beats[0]!}]);
  expect(read(3)).toEqual([]);
  expect(read(4)).toEqual([{current:false,beat:b.beats[0]!}]);
  expect(beatsForVideo(versions,2,a.ref,timeline)).toEqual([]);
});

test("both marked points must fall in the frozen scene and the measured continuous output; voice must have audio", () => {
  expect(() => checkBeatCoverage(a,timeline,{covers:[]},full)).not.toThrow();
  expect(() => checkBeatCoverage(a,timeline,{covers:["night"]},{...full,duration:7})).not.toThrow();
  expect(() => checkBeatCoverage(a,timeline,{covers:["intro","outro"]},full)).toThrow("连续");
  expect(() => checkBeatCoverage(a,timeline,{covers:[]},{...full,duration:4})).toThrow("时长");
  expect(() => checkBeatCoverage(a,timeline,{covers:[]},{...full,hasAudio:false})).toThrow("有旁白");
  expect(() => checkBeatCoverage(a,timeline,{covers:[]},{...full,audioEnd:1.2})).toThrow("音轨范围");
  expect(() => checkBeatCoverage(receipt(a.ref,240),timeline,{covers:[]},full)).toThrow("实际帧范围");
});
