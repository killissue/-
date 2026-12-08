import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dialoguePose, dialoguePresets, runPose } from "../library/guides/design-assets/public-sign-figure/motion/index.mjs";

type Point=[number,number];
test("public sign figure includes both reusable motion paths without adding a resource", () => {
  const catalogUrl = new URL("../library/guides/design-assets/catalog.json", import.meta.url);
  const catalog = JSON.parse(readFileSync(catalogUrl, "utf8"));
  const records = catalog.resources.filter((entry: { id: string }) => entry.id === "public-sign-figure");
  expect(records).toHaveLength(1);
  expect(records[0].archive.endsWith("/source.zip")).toBe(true);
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
