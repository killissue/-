import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,resolve} from "node:path";
import {compileStoryRouteClock,storyRouteBindingsSchema} from "../../shared/story-route-clock";
const base=resolve(process.argv[2]??import.meta.dir),raw=readFileSync(join(base,"event-track.json"));
const track=JSON.parse(raw.toString("utf8")),bindings=storyRouteBindingsSchema.parse(JSON.parse(readFileSync(join(base,"route-bindings.json"),"utf8")));
const clocks=Object.fromEntries((["storybook","paper","motion"] as const).map(r=>[r,compileStoryRouteClock(track,bindings,r)]));
const paper=clocks.paper!,shared=paper.shared;
const tape={schema:"forma-story-event-tape/v1",track_sha256:createHash("sha256").update(raw).digest("hex"),fps:shared.track.fps,frames:shared.totalFrames,shots:shared.track.shots,events:Object.fromEntries(shared.scheduled),
 anchors:Object.fromEntries(Object.entries(clocks).map(([key,clock])=>[key,clock.anchors])),
 paper_boundaries:Object.fromEntries(bindings.paper_boundaries.map(f=>[String(f),Math.ceil(paper.globalFrame(f)-1e-8)])),
 samples:Array.from({length:shared.totalFrames},(_,f)=>({...shared.at(f),routeFrames:Object.fromEntries(Object.entries(clocks).map(([key,clock])=>[key,clock.localFrame(f)]))}))};
writeFileSync(join(base,"compiled-event-tape.json"),JSON.stringify(tape,null,2)+"\n");
console.log(JSON.stringify({track_sha256:tape.track_sha256,frames:tape.frames,release:shared.eventFrame("release"),release_end:shared.eventEnd("release"),paper_boundaries:tape.paper_boundaries}));
