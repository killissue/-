// CLI wrapper. Production helpers live in runtime/review-revision.mjs.
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { prepareRevision, verifyRevision } from "../runtime/review-revision.mjs";
export * from "../runtime/review-revision.mjs";

const id = z.number().int().positive();

async function main(args) {
  const [mode, a, b, c] = args;
  if (args.length !== 4 || !["prepare", "verify"].includes(mode)) throw new Error(
    "用法：review-revision.mjs prepare <run> <annotation> <plan.json> 或 verify <plan.json> <deliverables/video.mp4> <deliverables/report.json>");
  if (mode === "prepare") {
    const summary = await prepareRevision(id.parse(Number(a)), id.parse(Number(b)));
    await writeFile(c, JSON.stringify(summary, null, 2) + "\n", { flag: "wx" });
    console.log(JSON.stringify(summary));
    return;
  }
  const { evidence, batch_args } = await verifyRevision(JSON.parse(await readFile(a, "utf8")), b, c);
  console.log(JSON.stringify({ evidence, batch_args }, null, 2));
  if (!batch_args) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main(process.argv.slice(2)).catch(error => { console.error(error.message); process.exitCode = 1; });
}
