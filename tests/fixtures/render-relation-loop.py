"""Reconstruct the bench/lamp failure with observable pixels, not invented scores."""
import hashlib
import os
import json
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "integrations/paper-render-relations"))
from relations import Layer, PaperRelations
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "integrations/render-preflight"))
from preflight import require_render_ready

contract_path, run_id, out, name, variant = sys.argv[1:]
contract = json.loads(Path(contract_path).read_text())
root = Path(out)
renderer = PaperRelations(contract)

def tile(size, color):
    img = Image.new("RGBA", size)
    ImageDraw.Draw(img).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), 3, fill=color)
    return img

def get_layers(f):
    girl = Layer(tile((28, 44), "#97c8b4"), (75 + f, 42), {"grip": (23, 23)})
    seat = Layer(tile((112, 15), "#ce8056"), (34, 70))
    lamp = Layer(tile((16, 22), "#f3d070"), (67, 78), {"handle": (8, 0), "wick": (8, 8)})
    halo = Layer(tile((30, 30), "#59645a"), (26, 31), {"center": (15, 15)})
    if variant == "no-lamp-anchor":
        lamp.anchors.pop("handle")
    return dict(girl=girl,seat=seat,lamp=lamp,halo=halo)

# The fixture's anchor sets are invariant over the shot; the same builder supplies pixels.
sample = get_layers(0)
if os.environ.get("DIRECTOR_URL"):
    require_render_ready(os.environ["DIRECTOR_URL"],int(run_id),contract,
        ["bound_to","occludes","in_front"],
        [dict(id=k,start_frame=0,end_frame=contract["frames"],anchors=list(layer.anchors)) for k,layer in sample.items()])

frames = bytearray()
for f in range(contract["frames"]):
    stage = Image.new("RGBA", (192, 112), "#192a36")
    ImageDraw.Draw(stage).rectangle((0, 80, 191, 111), fill="#32454b")
    layers=get_layers(f)
    girl,seat,lamp,halo=(layers[k] for k in ("girl","seat","lamp","halo"))
    if variant == "good":
        renderer.draw(stage, f, {"halo": halo, "girl": girl, "lamp": lamp, "seat": seat})
    elif variant == "partial":
        renderer.observe(stage, f, {"halo": halo, "seat": seat, "girl": girl, "lamp": lamp})
    else:
        renderer.observe(stage, f, {"halo": halo, "girl": girl, "lamp": lamp, "seat": seat})
    frames.extend(stage.convert("RGB").tobytes())

video = root / (name + ".mp4")
subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-f", "rawvideo", "-pixel_format", "rgb24",
                "-video_size", "192x112", "-framerate", str(contract["fps"]), "-i", "pipe:0",
                "-c:v", "libx264", "-pix_fmt", "yuv420p", str(video)], input=frames, check=True)
proof = dict(schema="director-render-receipt/v1", run_id=int(run_id),
             video_sha256=hashlib.sha256(video.read_bytes()).hexdigest(), scenes=[renderer.evidence()])
(root / (name + ".render-receipt.json")).write_text(json.dumps(proof))
