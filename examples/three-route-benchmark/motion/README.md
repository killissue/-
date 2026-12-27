# 把光还给夜晚 · Motion Graphics benchmark

Original vector-style Canvas artwork. Four locked cuts, 0–84 / 84–168 / 168–252 / 252–360 frames at 24 fps. Child discovers one golden firefly, captures it in a jar, watches it dim, opens the lid, releases it and walks the now softly illuminated path. Geometry, paint layers, path key timing, color and transitions are editable in `night.scene.ts`. This is graphic illustration and authored motion, not skeletal/physics simulation. No audio or external artwork.

Actual Forma native module: `client/src/motion/render.ts` film(), `shared/press-motion.ts` progress(), registered capability `forma-choreography` (exposure contract: analytic-scene → motion-film; at the original V1 trial time not yet a typed whole-film MP4 contract; V1.1 now provides render-authored-motion-film). The native film setup/absolute-time clock/paint sampling is reused, not a mock. Single sub-sample because motion graphics calls for crisp edges; no claim of multi-sample optics use. No automatic registry receipt or project database write.

Render locally from Forma root, with a real local Chromium executable and FFmpeg/ffprobe:
```sh
DIRECTOR_DEBUG_BROWSER=/path/to/chromium node work/three-route-benchmark/motion/render.mjs
```
Optional `--stills` just captures 8 native samples and repeats random seek. For the exact official CLI:
```sh
# Unique temporary untracked wrapper, remove after render.
printf 'export {default} from "../../../work/three-route-benchmark/motion/night.scene";\n' > client/src/motion/benchmark-night-workonly.scene.ts
DIRECTOR_DEBUG_BROWSER=/path/to/chromium node scripts/render-motion.mjs work/three-route-benchmark/motion/native-job.json work/three-route-benchmark/motion/native-output
rm client/src/motion/benchmark-night-workonly.scene.ts
```
Cloud uses temporary Chromium 131.0.6778.0, executable /tmp/forma-benchmark-browser/chromium and adjacent libraries via LD_LIBRARY_PATH=/tmp/forma-benchmark-browser. Not part of deliverable; install your own system-compatible browser.

Evidence: actual sampled PNGs and contact sheet in output/, complete local native CLI report in native-output/ if successful, media probe and decode checks, all source retained. No Windows/device/mobile tests; 15s runtime independently verified.

V1.2：从 event-track.json 直接采样公共状态与 route-bindings.json 的局部时钟。捕入、释放、开盖、微光和同伴显现采用共享状态；原 native film()/render-motion 仍是实际绘制与编码入口。
