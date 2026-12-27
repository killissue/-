import {test,expect} from "bun:test";
import {fitsLessonFormat} from "../shared/lesson-format.mjs";
test("lesson formats reject only incompatible single formats",()=>{
 expect(fitsLessonFormat("竖屏专用",[],["wide"])).toBe(false);
 expect(fitsLessonFormat("横屏构图",["wide"],["vertical"])).toBe(false);
 expect(fitsLessonFormat("横屏构图",["wide"],["vertical","wide"])).toBe(true);
 expect(fitsLessonFormat("横屏与竖屏",["wide","vertical"],["vertical"])).toBe(true);
});
