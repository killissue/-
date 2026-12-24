import assert from "node:assert/strict";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {readFile,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {testDir} from "../scripts/lib/test-work.mjs";
import {runFfmpeg} from "../scripts/lib/video-output.mjs";
const dir=testDir("shot-interval-cache");
const spec=resolve(dir,"spec.json");
await writeFile(spec,JSON.stringify({scene:"shelter",start:0,end:60,base:{impact:1},trials:[{impact:.3},{impact:.7},{impact:1.5}]}));
const run=async(mode,name)=>{
 const path=resolve(dir,name),t=performance.now();
 await promisify(execFile)(process.execPath,["scripts/live-preview.mjs",spec,path],{env:{...process.env,DIRECTOR_SHOT_INTERVAL_CACHE:mode},timeout:180000,maxBuffer:4*1024*1024});
 return {path,wall_ms:Math.round(performance.now()-t),report:JSON.parse(await readFile(resolve(path,"report.json"),"utf8"))};
};
const baseline=await run("0","suffix");
const shadow=await run("1","shadow");
assert.equal(shadow.report.interval_cache,"shadow-verified");
for(let i=0;i<3;i++){
 const a=baseline.report.reports[i],b=shadow.report.reports[i];
 assert.deepEqual(a.difference,b.difference);
 assert.ok(b.verified);
 // Encoder output itself can carry metadata; compare decoded frame hashes.
 const hashes=async(path)=>{const file=resolve(dir,path+".hash");await runFfmpeg(["-v","error","-i",resolve(dir,path.replace(/\.mp4$/,"")+".mp4"),"-f","framemd5",file]);return (await readFile(file,"utf8")).split("\n").filter(x=>/^0,/.test(x));};
 const h1=await hashes("suffix/trial-"+(i+1)+".mp4");
 const h2=await hashes("shadow/trial-"+(i+1)+".mp4");
 assert.equal(h1.length,60);assert.deepEqual(h1,h2);
}
const draws=x=>x.report.reports.map(r=>r.drawn_frames);
assert.deepEqual(draws(baseline),[[60,60],[0,36],[0,36]]);
assert.deepEqual(draws(shadow),[[60,60],[0,17],[0,17]]);
console.log(JSON.stringify({baseline:{draws:draws(baseline),wall_ms:baseline.wall_ms,render_ms:baseline.report.reports.map(r=>r.render_ms)},shadow:{draws:draws(shadow),wall_ms:shadow.wall_ms,render_ms:shadow.report.reports.map(r=>r.render_ms)},decoded_frames_identical:180}));
