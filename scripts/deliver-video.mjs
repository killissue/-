import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { deliverVideo } from "../runtime/deliver-video.mjs";
export { deliverVideo } from "../runtime/deliver-video.mjs";

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try {
    if (process.argv.length !== 3) throw new Error("用法：node scripts/deliver-video.mjs <交付规格 JSON>");
    const spec = JSON.parse(await readFile(process.argv[2], "utf8"));
    console.log(JSON.stringify(await deliverVideo(spec), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
