import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { auditPaperBeats } from "./beats.mjs";

const [planPath, videoPath, evidencePath, ...rest] = process.argv.slice(2);
if (!planPath || !!videoPath !== !!evidencePath || rest.length) {
  console.error("Usage: node check.mjs <shot-plan.json> [<encoded.mp4> <evidence.json>]");
  process.exit(2);
}
const plan = JSON.parse(await readFile(planPath, "utf8"));
const evidence = evidencePath ? JSON.parse(await readFile(evidencePath, "utf8")) : undefined;
const result = auditPaperBeats(plan, evidence);
if (videoPath && createHash("sha256").update(await readFile(videoPath)).digest("hex") !== evidence?.videoSha256) {
  result.status = "fail";
  result.issues.push({code:"wrong-video-revision"});
}
console.log(JSON.stringify(result, null, 2));
if (result.status === "fail") process.exitCode = 1;
