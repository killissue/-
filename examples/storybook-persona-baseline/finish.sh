set -eu
p=${1:-work/paper-neighborhood-final}
test -s "$p/native-evidence.json"
conv=$(node --input-type=module -e 'import {generatedSrgbToRec709Filter as f} from "./scripts/lib/video-output.mjs";console.log(f("smpte170m"))')
target="$p/纸墨居民-真实三维转面与表演.mp4"
# Native output: intentionally no audio, overlays, grain or compositing texture.
ffmpeg -nostdin -v error -n -i "$p/native-personas.mp4" -vf "$conv,setsar=1,setparams=range=limited:color_primaries=bt709:color_trc=bt709:colorspace=bt709" -an -r 24 -fps_mode cfr -c:v libx264 -crf 17 -threads 3 -pix_fmt yuv420p -colorspace bt709 -color_trc bt709 -color_primaries bt709 -color_range tv -movflags +faststart "$target"
python integrations/cinetic-studio/upstream/scripts/review.py "$target" --fps 24 --seconds 10 --size 1280x720 --silent --out "$p/review" --frame 13 52 84 132 184 217 234 --radius 0 >"$p/review.log" 2>&1
OUTPUT_DIR="$p" node --input-type=module - <<'JS'
import {verifyVideoOutput,probeStreams} from "./scripts/lib/video-output.mjs";import {readFile,writeFile} from "node:fs/promises";import {createHash} from "node:crypto";
const dir=process.env.OUTPUT_DIR,f=dir+"/纸墨居民-真实三维转面与表演.mp4",media=await verifyVideoOutput(f,{width:1280,height:720,fps:24,frames:240}),s=(await probeStreams(f)).streams,v=s.find(x=>x.codec_type==="video"),a=s.find(x=>x.codec_type==="audio"),r=JSON.parse(await readFile(dir+"/review/report.json","utf8"));
if(v.color_transfer!=="bt709"||v.color_space!=="bt709"||v.color_primaries!=="bt709"||v.sample_aspect_ratio!=="1:1"||a||r.errors.length)throw Error(JSON.stringify({s,errors:r.errors}));
await writeFile(dir+"/final-evidence.json",JSON.stringify({media,color:v.color_transfer,intentionalSilence:true,screenGrain:false,reviewErrors:r.errors,sha256:createHash("sha256").update(await readFile(f)).digest("hex")},null,2));console.log("PASS",media);
JS
