import {test,expect} from "bun:test";
import {visualFrameValues} from "../server/src/actions/lib/visual-calibration";
test("display-code metrics use consistent thresholds and exclude other regions",()=>{
  const bytes=new Uint8Array(128*72*3);
  for(let y=0;y<72;y++)for(let x=64;x<128;x++)bytes.fill(255,(y*128+x)*3,(y*128+x)*3+3);
  const both=visualFrameValues(bytes,[0,0,1,1]);
  expect(both.mean_luminance).toBeCloseTo(50,8);
  expect(both.dark_ratio).toBe(50);
  expect(both.pure_black_ratio).toBe(50);
  expect(visualFrameValues(bytes,[0,0,.5,1])).toEqual({mean_luminance:0,dark_ratio:100,pure_black_ratio:100});
  expect(visualFrameValues(bytes,[.5,0,.5,1]).mean_luminance).toBeCloseTo(100,8);
});
