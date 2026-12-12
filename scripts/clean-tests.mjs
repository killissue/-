import { cleanTestRuns } from "./lib/test-work.mjs";

const args = process.argv.slice(2);
if (args.some(arg => arg !== "--preview")) throw new Error("Usage: node scripts/clean-tests.mjs [--preview]");
const preview = args.includes("--preview");
const runs = cleanTestRuns(undefined, preview);
console.log(JSON.stringify({ preview, directories: runs.length, runs }));
