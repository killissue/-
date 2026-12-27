// Benchmark recipe adapter: reuse the original native baker, not its copied implementation.
import {execFileSync} from "node:child_process";
import {resolve,dirname,join} from "node:path";
import {fileURLToPath} from "node:url";
const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,"../../..");
execFileSync(process.execPath,[join(root,"integrations/paper-bake/bake.mjs"),resolve(process.argv[2]??join(here,"baked")),"--specs",join(here,"specs.json"),"--cards",join(here,"cards")],{stdio:"inherit"});
