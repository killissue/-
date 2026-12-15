import { expect,test } from "bun:test";
import { manuscriptUnitGroups as groups } from "../client/src/manuscript-typesetting";

test("读稿排版只标出保持原字串的短数字单位",()=>{
  const text="🙂以24 fps播放，距离 6.5 km，声音 −3 dB。";
  const spans=groups(text);
  expect(spans.map(({start,end})=>text.slice(start,end))).toEqual(["24 fps","6.5 km","−3 dB"]);
  expect(spans[0]?.start).toBe(text.indexOf("24"));
});

test("读稿排版不拼段、不吃作者空白，也不把型号或任意英语当成单位",()=>{
  const text="AB12 fps；24\nfps；24\tfps；24  fps；15 fpsGuide；20 unknown；5\u00A0ms；-2 °C";
  expect(groups(text).map(({start,end})=>text.slice(start,end))).toEqual(["5\u00A0ms","-2 °C"]);
});
