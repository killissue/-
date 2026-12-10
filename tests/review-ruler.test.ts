import {expect,test} from "bun:test";
import {reviewRulerTicks} from "../shared/review-ruler";

test("窄屏只减少可见刻度，不改时间轴起止",()=>{
  const phone=reviewRulerTicks(480,30,269),desktop=reviewRulerTicks(480,30,840);
  expect(phone.length).toBeLessThan(desktop.length);
  expect(phone[0]).toEqual({fraction:0,label:"0s"});
  expect(phone.at(-1)).toEqual({fraction:1,label:"16s"});
  expect(desktop.at(-1)).toEqual(phone.at(-1));
});
test("单帧及短片的起止显示可辨，空时间轴只显示零",()=>{
  for(const count of [1,3,8]){
    const marks=reviewRulerTicks(count,120,800);
    expect(new Set(marks.map(x=>x.label)).size).toBe(marks.length);
    expect(marks.at(-1)?.fraction).toBe(1);
    expect(marks.at(-1)?.label).not.toBe("0s");
  }
  expect(reviewRulerTicks(0,30,390)).toEqual([{fraction:0,label:"0s"}]);
});
