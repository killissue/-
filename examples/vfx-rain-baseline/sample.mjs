// bun examples/vfx-rain-baseline/sample.mjs plan.json output.json
import {readFile,writeFile} from "node:fs/promises";
import {compileRain} from "../../shared/vfx/rain.ts";
const [, ,input,output]=process.argv;
if(!input||!output)throw Error("usage: bun examples/vfx-rain-baseline/sample.mjs plan.json output.json");
const track=compileRain(JSON.parse(await readFile(input,"utf8")));
const frames=Array.from({length:track.frames},(_,f)=>track.at(f));
await writeFile(output,JSON.stringify({schema:"forma-vfx-rain-samples/v1",fps:track.fps,frames,contacts:track.contacts}));
