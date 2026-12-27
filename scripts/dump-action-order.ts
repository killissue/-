// Writes the current action key order to tests/fixtures/action-order.json.
// Used by scripts/refresh-contract.ps1 after the user approves the current interface as the new baseline.
import { resolve } from "node:path";
import { Actions } from "../server/src/actions";

const path = resolve(import.meta.dir, "../tests/fixtures/action-order.json");
const names = Object.keys(Actions);
await Bun.write(path, JSON.stringify(names) + "\n");
await Bun.write(resolve(import.meta.dir,"../server/src/actions/published-order.json"),JSON.stringify(names,null,2)+"\n");
console.log(`action-order.json: ${names.length} actions`);
