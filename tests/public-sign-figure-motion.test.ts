import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dialoguePose, dialoguePresets, runPose, drawJointChain, armBendDuringTurn, solveProjectedArm } from "../library/guides/design-assets/public-sign-figure/motion/index.mjs";

import { syncPreviews } from "../library/guides/design-assets/public-sign-figure/motion/sync-previews.mjs";
import fight from "./fixtures/public-sign-aftershock.json";

type Point=[number,number];
test("public sign figure includes both reusable motion paths without adding a resource", () => {
  const catalogUrl = new URL("../library/guides/design-assets/catalog.json", import.meta.url);
  const catalog = JSON.parse(readFileSync(catalogUrl, "utf8"));
  const records = catalog.resources.filter((entry: { id: string }) => entry.id === "public-sign-figure");
  expect(records).toHaveLength(1);
  const base = "/guides/design-assets/public-sign-figure/";
  // The spatial rig is the default. The original 2D source must remain accessible.
  expect(records[0].archive).toBe(base+"spatial-source.zip");
  expect(records[0].files.some((entry:{ref:string})=>entry.ref===base+"source.zip")).toBe(true);
  for (const file of ["dialogue-preview.html", "running-preview.html", "README.md"]) {
    const ref = "/guides/design-assets/public-sign-figure/motion/" + file;
    expect(records[0].files.some((entry: { ref: string }) => entry.ref === ref)).toBe(true);
    expect(existsSync(fileURLToPath(new URL("../library" + ref, import.meta.url)))).toBe(true);
  }
});
test("body language bends the inner elbow forward and running keeps grounded feet still", () => {
  expect(dialoguePresets).toHaveLength(8);
  const frame = 152;
  for (const { id } of dialoguePresets) {
    for (let i=0;i<frame;i++) {
      const pose=dialoguePose(id,i/24,{anchorSec:1.5});
      const {shoulder:a,elbow:b,wrist:c}=(pose.limbs as Record<"L",{shoulder:Point;elbow:Point;wrist:Point}>).L;
      const u=[b[0]-a[0],b[1]-a[1]], v=[c[0]-b[0],c[1]-b[1]];
      expect(u[0]!>=-4.8 && u[0]!<4 && u[0]!*v[1]!-u[1]!*v[0]!<0).toBe(true);
    }
  }
  let count=0,flex=0,flight=0;
  for(let i=0;i<2880;i++){
    const pose=runPose(i/330);
    if(pose.phase==="air")flight++;
    for(const leg of [pose.L,pose.R]){
      expect(leg.orientation<=0).toBe(true);
      if(leg.load){expect(leg.foot).toEqual([leg.anchor,0]);count++;flex+=180-leg.angle;}
    }
  }
  expect(flight).toBeGreaterThan(0);
  expect(flex/count).toBeLessThan(41);
});

test("offline previews use the published joint source without drifting", () => {
  expect(() => syncPreviews({ check: true })).not.toThrow();
});

test("Aftershock guard keeps the original contact and joins the arm in one stroke", () => {
  for (const [i, arm] of fight.guard.arms.entries()) {
    const p = solveProjectedArm(arm.shoulder, arm.target, fight.length, i ? -1 : 1);
    expect(p.wrist).toEqual(fight.guard.contact);
    expect(p.reachError).toBe(0);
    const calls: { op: string; pts: number[] }[] = [];
    const track = (op: string) => (...pts: number[]) => calls.push({ op, pts });
    const ctx = { save: track("save"), restore: track("restore"), beginPath: track("begin"),
      moveTo: track("move"), lineTo: track("line"), quadraticCurveTo: track("curve"), stroke: track("stroke") };
    drawJointChain(ctx, p, { stroke: "#35facc", width: 14.7 * fight.scale, rounding: 2.25 * fight.scale });
    expect(calls.map(e => e.op)).toEqual(["save", "begin", "move", "line", "curve", "line", "stroke", "restore"]);
    expect(calls[4]?.pts.slice(0, 2)).toEqual(p.elbow);
    expect(calls[5]?.pts).toEqual(p.wrist);
  }
});

test("Aftershock turns over successive frames instead of snapping the elbow to the other side", () => {
  const turn = fight.turn, frames = turn.frames;
  for (let i = 0; i < 2; i++) {
    const facing = i ? -1 : 1;
    const measured = frames.map(({ t, arms }) => {
      const arm = arms[i]!;
      const progress = (t - turn.start) / (turn.end - turn.start);
      const bend = armBendDuringTurn(progress, facing);
      const pose = solveProjectedArm(arm.shoulder, arm.target, fight.length, bend);
      const distance = Math.hypot(arm.target[0]! - arm.shoulder[0]!, arm.target[1]! - arm.shoulder[1]!);
      if (distance > 2 * fight.length) {
        expect(pose.reachError).toBeCloseTo(distance - 2 * fight.length);
        expect(Math.hypot(pose.wrist[0] - pose.shoulder[0], pose.wrist[1] - pose.shoulder[1])).toBeCloseTo(2 * fight.length);
        return bend; // At full extension there is no visible elbow offset.
      }
      expect(pose.wrist).toEqual(arm.target);
      const [dx, dy] = [pose.wrist[0] - pose.shoulder[0], pose.wrist[1] - pose.shoulder[1]];
      const elbowOffset = ((pose.elbow[1] - pose.shoulder[1]) * dx - (pose.elbow[0] - pose.shoulder[0]) * dy) / Math.hypot(dx,dy);
      const fullOffset = Math.sqrt(fight.length ** 2 - (dx ** 2 + dy ** 2) / 4);
      return elbowOffset / fullOffset;
    });
    expect(measured[0]).toBeCloseTo(facing);
    expect(measured.at(-1)).toBeCloseTo(-facing);
    expect(Math.min(...measured.map(Math.abs))).toBeLessThan(.25);
    expect(Math.max(...measured.slice(1).map((v, k) => Math.abs(v - measured[k]!)))).toBeLessThan(.55);
    const snapped = frames.map(({ t }) => t <= (turn.start + turn.end) / 2 ? facing : -facing);
    expect(Math.max(...snapped.slice(1).map((v, k) => Math.abs(v - snapped[k]!)))).toBe(2);
  }
});
