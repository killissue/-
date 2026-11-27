import { expect, test } from "bun:test";
import { inflateSync } from "node:zlib";
import { randomUUID } from "node:crypto";
import { motionThumbnail, supportsScreenReversal } from "../server/src/motion-analysis";
import { motionAnalysisSchema, type MotionAnalysis } from "../shared/motion-reference";

const box={left:12,top:12,right:110,bottom:60};
function frame(x:number,fill=200,background=18) {
  const buffer=Buffer.alloc(128*72*3,background);
  for(let y=26;y<43;y++) for(let u=x-8;u<=x+8;u++) buffer.fill(fill,(y*128+u)*3,(y*128+u+1)*3);
  return buffer;
}

test("only clear opposite screen displacements support a reversal",()=>{
  expect(supportsScreenReversal(frame(43),frame(50),frame(46),box)).toBe(true);
  expect(supportsScreenReversal(frame(43),frame(50,96),frame(56,96),box)).toBe(false);
  expect(supportsScreenReversal(frame(50),frame(50,96),frame(50,200),box)).toBe(false);
  expect(supportsScreenReversal(frame(43),frame(50,200,80),frame(46),box)).toBe(false);
  expect(supportsScreenReversal(frame(43),frame(44),frame(43),box)).toBe(false);
  expect(supportsScreenReversal(frame(43),frame(50),frame(50),box)).toBe(false);
});

test("legacy analyses remain readable, and evidence belongs to the selected frame interval",()=>{
  const thumbnail="iVBORw0KGgoAAA=";
  const base:MotionAnalysis={id:randomUUID(),at:new Date().toISOString(),range:{start:1,end:2,region:[0,0,100,100]},
    frames:24,aspect:16/9,points:[{kind:"rebound",frame:12,thumbnail}]};
  expect(motionAnalysisSchema.parse(base)).toEqual(base);
  const withEvidence=(before:number,after:number,kind="rebound")=>({...base,points:[{...base.points[0],kind,
    evidence:{before:{frame:before,thumbnail},after:{frame:after,thumbnail},reversal:"supported"}}]});
  expect(motionAnalysisSchema.safeParse(withEvidence(6,18)).success).toBe(true);
  expect(motionAnalysisSchema.safeParse(withEvidence(13,18)).success).toBe(false);
  expect(motionAnalysisSchema.safeParse(withEvidence(6,24)).success).toBe(false);
  expect(motionAnalysisSchema.safeParse(withEvidence(6,18,"settle")).success).toBe(false);
});

test("small evidence PNG header matches the encoded rows",()=>{
  const pixels=Buffer.alloc(64*36*3,42);
  const png=Buffer.from(motionThumbnail(pixels,64,36),"base64");
  expect(png.readUInt32BE(16)).toBe(64);
  expect(png.readUInt32BE(20)).toBe(36);
  expect(png.subarray(37,41).toString()).toBe("IDAT");
  const scan=inflateSync(png.subarray(41,41+png.readUInt32BE(33)));
  expect(scan.length).toBe(36*(64*3+1));
  expect(scan[0]).toBe(0);
  expect(scan[1]).toBe(42);
});
