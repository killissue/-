import { test,expect } from "bun:test";
import {notesFrom,echoes,matches,signature} from "../shared/creative-review";
test("创作复盘仅提示同类重复描述，兼容缺失分镜",()=>{
  expect(notesFrom("bad")).toEqual([]);
  const rows=notesFrom(JSON.stringify({scenes:[{camera:"平移",motion:" "},{camera:" 平移 "},{motion:"平移"}]}));
  expect(echoes(rows)).toEqual([["机位 · 平移",[0,1]]]);
});
test("跳过空白、字幕和相邻采样，保留间隔呼应",()=>{
  const image=new Uint8ClampedArray(64*36*4);
  image.fill(255,64*33*4);
  expect(signature(image,64,36)).toBeNull();
  image.fill(255,64*15*4,64*18*4);
  const vector=signature(image,64,36);
  const frames=[0,1,2].map(time=>({time,thumb:"",vector}));
  expect(matches(frames).map(p=>[p.left.time,p.right.time])).toEqual([[0,2]]);
});
import { intervals } from "../scripts/lib/creative-review.mjs";
test("近静止区间保留零时刻和片尾，忽略重复日志",()=>{
  expect(intervals("lavfi.freezedetect.freeze_start=0\nlavfi.freezedetect.freeze_end=2.5\nlavfi.freezedetect.freeze_start: 3\nlavfi.freezedetect.freeze_start=4",9))
    .toEqual({count:2,longest_seconds:[[4,9],[0,2.5]]});
});
import { moments, spokenBeats, reviewQuestion } from "../shared/expression-review";
test("相邻字幕合句，保留句末和时间断点",()=>{
  const source="\uFEFF1\r\n00:00:00,000 --> 00:00:01,000\r\n发现花源\r\n\r\n2\r\n00:00:01,000 --> 00:00:02,000\r\n传递方向。\r\n\r\n3\r\n00:00:02,000 --> 00:00:03,000\r\n然后呢？";
  const beats=spokenBeats(source,3);
  expect(beats.map(b=>b.text)).toEqual(["发现花源，传递方向。","然后呢？"]);
  expect(moments(beats[0]!)).toEqual([.32,1,1.68]);
  expect(reviewQuestion(beats[1]!.text)).toContain("假设");
  expect(spokenBeats("没有时间码",4)).toEqual([]);
  expect(spokenBeats(source,1)).toHaveLength(1);
});
import {parseDirectorArgs} from "../scripts/director-args.mjs";
test("独立配乐仅随完整复盘读取",()=>{
 const args=["context","--run","1"];
 expect(parseDirectorArgs([...args,"--full","--music","bed.wav"]).music).toBe("bed.wav");
 expect(()=>parseDirectorArgs([...args,"--music","bed.wav"])).toThrow();
 expect(()=>parseDirectorArgs([...args,"--full","--music"])).toThrow();
});

import {reviewFocus} from "../scripts/lib/review-focus.mjs";
test("双区域停顿保留原区间并关联跨句图版，不吞并短暂停顿",()=>{
  const rows=[0,2,4].map((start,i)=>({start,end:start+2,sheet:1,row:i+1,text:String(i)}));
  const focus=reviewFocus({stillness:{
    middle:{longest_seconds:[[1,4]]},whole:{longest_seconds:[[1.2,4],[5,7]]}
  }},rows);
  expect(focus.pauses).toEqual([
    {ranges:{middle:[1,4],whole:[1.2,4]},lines:["1/1","1/2"]},
    {ranges:{whole:[5,7]},lines:["1/3"]}
  ]);
});
test("相似采样按左闭右开匹配，字幕空隙不猜测，缺失证据不产生结论",()=>{
  const rows=[{start:1,end:2,sheet:3,row:1,text:"测试",question:"画面如何变化？"}];
  const focus=reviewFocus({visual:{examples_seconds:[[1,2],[0,3]]}},rows);
  expect(focus.echoes.map(e=>e.lines)).toEqual([["3/1",null],[null,null]]);
  expect(focus.lines["3/1"].question).toBe("画面如何变化？");
  expect(reviewFocus({}).pauses).toEqual([]);
});

test("检测尾部跨一帧不引入下一句，短句完整覆盖仍保留",()=>{
  const rows=([{start:0,end:2},{start:2,end:2.15},{start:2.15,end:5}]).map((t,i)=>({...t,sheet:2,row:i+1,text:String(i)}));
  const focus=reviewFocus({stillness:{middle:{longest_seconds:[[0,2.18]]}}},rows);
  expect(focus.pauses[0]?.lines).toEqual(["2/1","2/2"]);
});
