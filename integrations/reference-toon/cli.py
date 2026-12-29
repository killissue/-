"""Forma's optional, data-only adapter for the pinned claude-2D-animation engine.
No network access, arbitrary scripts, shell, generation requests or model downloads.
"""
import argparse
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from functools import lru_cache

COMMIT = "7a4483b8a42da8a548b5bb510c349a2e7f255b46"
UPSTREAM = "https://github.com/sanskarprajapati/claude-2D-animation"
FILES = {
    "scripts/toon.py": "e2e4b617bcae349f86b094bb6743fb235d4b049f4da4e6e6bc8dbad09e356453",
    "scripts/lips.py": "59cb4f6d73715a932893d26f1af1367c9cb5f6d435c668427acb2936e1338ab5",
    "scripts/sfx.py": "02efaeb9195c7787d4e98fb28fefb683b805e5b5dcbb4056b08ceb06396a74a6",
    "assets/mouths_plain.png": "64083d95505719526178ede0a9e7635c38db3be07f9c289e4404a4b9342b6935",
    "assets/mouths_happy.jpg": "61e70dd75f9cfe23a80803309ef0800979181c07e32457c58c84215b05abae2e",
}
W, H, FPS = 1920, 1080, 24
SHAPES = {"rest", "flat", "smile", "uh", "eh", "ah", "laugh", "oo", "oh", "ee", "fv", "l", "worry"}
TOKEN = re.compile(r"^[a-z][a-z0-9_-]{0,47}$")
FILENAME = re.compile(r"^[A-Za-z0-9_-]{1,64}\.(?:png|jpg|jpeg|wav)$", re.I)
HEX = re.compile(r"^#[0-9a-fA-F]{6}$")

def fail(message):
    raise ValueError(message)

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1024*1024), b""):
            h.update(block)
    return h.hexdigest()

def fields(obj, required, extra=()):
    if type(obj) is not dict or not set(required) <= set(obj) <= set(required) | set(extra):
        fail("invalid fields: expected " + ",".join(required))

def integer(x, lo, hi):
    if type(x) is not int or not lo <= x <= hi:
        fail("integer out of range")
    return x

def number(x, lo, hi):
    if type(x) not in (int, float) or not math.isfinite(x) or not lo <= x <= hi:
        fail("number out of range")
    return x

def sequence(x, lo, hi):
    if type(x) is not list or not lo <= len(x) <= hi:
        fail("invalid array length")
    return x

def word(x):
    if not isinstance(x, str) or not TOKEN.fullmatch(x):
        fail("invalid asset/character id")
    return x

def text(x, limit=300):
    if not isinstance(x, str) or not 1 <= len(x.strip()) <= limit:
        fail("invalid source/license or text")
    return x

def color(x):
    if not isinstance(x, str) or not HEX.fullmatch(x):
        fail("invalid RGB color")
    return x

def local_file(base, name):
    if not isinstance(name, str) or not FILENAME.fullmatch(name):
        fail("asset must be a named PNG/JPEG/WAV directly beside the plan")
    p = base / name
    if p.is_symlink() or not p.is_file() or p.stat().st_size > 24_000_000 or p.stat().st_size == 0:
        fail("invalid local asset " + name)
    return p

def coord(x, y):
    integer(x, 0, W-1)
    integer(y, 0, H-1)

def sorted_events(items, start, end, name):
    last = start-1
    for item in items:
        if type(item) is not dict or "at" not in item:
            fail(name + " needs frame at")
        at = integer(item["at"], start, end-1)
        if at <= last:
            fail(name + " must be strictly ordered, unique absolute frame numbers")
        last = at

def load_plan(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 256_000:
        fail("invalid plan file")
    p = json.loads(path.read_text(encoding="utf-8"))
    fields(p, ["schema", "frames", "assets", "shots"], ["audio", "lip_sync", "mouth_events", "blinks"])
    if p["schema"] != "forma-reference-toon/v1":
        fail("invalid schema")
    n = integer(p["frames"], 2, 480)
    assets = {}
    filenames = set()
    for a in sequence(p["assets"], 1, 64):
        fields(a, ["id","file","kind","source","license"], ["character"])
        aid = word(a["id"])
        if aid in assets or a["file"] in filenames:
            fail("duplicate asset id/file")
        local_file(path.parent, a["file"])
        if a["kind"] not in ("pose", "character-sheet", "background", "voice", "mix"):
            fail("unknown asset kind")
        ext = Path(a["file"]).suffix.lower()
        if (a["kind"] in ("voice","mix")) != (ext == ".wav"):
            fail("asset kind/file mismatch")
        if a["kind"] in ("pose","character-sheet"):
            word(a.get("character"))
        elif "character" in a:
            fail("character only belongs to character assets")
        text(a["source"]); text(a["license"])
        assets[aid] = a; filenames.add(a["file"])
    def asset(aid, kind):
        if not isinstance(aid, str) or aid not in assets or assets[aid]["kind"] != kind:
            fail("missing " + kind + " asset")
        return assets[aid]
    shots = sequence(p["shots"], 1, 12)
    sorted_events(shots, 0, n, "shots")
    if shots[0]["at"] != 0:
        fail("first shot must start at frame 0")
    for i, shot in enumerate(shots):
        fields(shot, ["at","background","poses"])
        bg = shot["background"]
        if isinstance(bg, str) and HEX.fullmatch(bg):
            color(bg)
        else:
            asset(bg,"background")
        end = shots[i+1]["at"] if i+1 < len(shots) else n
        poses = sequence(shot["poses"], 1, 60)
        sorted_events(poses, shot["at"], end, "poses")
        if poses[0]["at"] != shot["at"]:
            fail("each shot needs an initial pose")
        for pose in poses:
            fields(pose, ["at","asset"], ["face","settle"])
            asset(pose["asset"],"pose")
            if "face" in pose:
                face = pose["face"]
                fields(face, ["mouth","skin","size"], ["eyes","rotation","chart"])
                x,y,rx,ry = sequence(face["mouth"],4,4)
                coord(x,y); integer(rx,1,160); integer(ry,1,120)
                color(face["skin"]); number(face["size"],.05,1.0)
                number(face.get("rotation",0),-45,45)
                if face.get("chart","plain") not in ("plain","happy"):
                    fail("unsupported mouth atlas")
                for eye in sequence(face.get("eyes",[]),0,2):
                    x,y,rx,ry,tilt = sequence(eye,5,5)
                    coord(x,y); integer(rx,1,100); integer(ry,1,100); number(tilt,-45,45)
            for pin in sequence(pose.get("settle",[]),0,6):
                x,y,r,dx,dy = sequence(pin,5,5)
                coord(x,y); integer(r,12,500); number(dx,-39,39); number(dy,-39,39)
                if math.hypot(dx,dy)>r/3:
                    fail("local deformation exceeds one third of radius")
    if "audio" in p:
        asset(p["audio"],"mix")
    if "lip_sync" in p:
        lip=p["lip_sync"]
        fields(lip,["voice","at","english_text"])
        asset(lip["voice"],"voice"); integer(lip["at"],0,n-1)
        transcript=text(lip["english_text"],500)
        if not re.search(r"[a-zA-Z]",transcript) or not transcript.isascii():
            fail("automatic approximate lips supports ASCII English only; use manual mouth_events otherwise")
        if "mouth_events" in p:
            fail("choose explicit mouth_events OR estimated lip_sync")
    events=sequence(p.get("mouth_events",[]),0,240)
    sorted_events(events,0,n,"mouth_events")
    for e in events:
        fields(e,["at","shape"])
        if e["shape"] not in SHAPES:
            fail("invalid mouth shape")
    blinks=sequence(p.get("blinks",[]),0,48)
    sorted_events(blinks,0,n,"blinks")
    for i,b in enumerate(blinks):
        fields(b,["at"])
        if b["at"]+6>n or (i and b["at"]<blinks[i-1]["at"]+6):
            fail("blink interval overlaps or exceeds clip")
    return p, assets

def command(args, timeout=180):
    return subprocess.run(args, check=True, capture_output=True, timeout=timeout).stdout

def engine():
    root = os.environ.get("FORMA_TOON_ROOT")
    if not root or not Path(root).is_absolute():
        fail("set FORMA_TOON_ROOT to the absolute path of the pinned upstream checkout")
    root=Path(root).resolve()/"skills"/"2d-animation"
    for rel,h in FILES.items():
        f=root/rel
        if not f.is_file() or f.is_symlink():
            fail("missing upstream file " + rel)
        raw=f.read_bytes()
        if f.suffix==".py":
            raw=raw.replace(b"\r\n",b"\n")
        if hashlib.sha256(raw).hexdigest()!=h:
            fail("upstream file differs from supported commit: "+rel)
    import cv2, numpy, PIL
    for exe in ("ffmpeg","ffprobe"):
        if not shutil.which(exe): fail("missing "+exe)
    return root, {"upstream":UPSTREAM,"commit":COMMIT,"opencv":cv2.__version__,"numpy":numpy.__version__,"pillow":PIL.__version__,
        "ffmpeg":command(["ffmpeg","-version"]).decode().splitlines()[0]}

def upstream_module(root,name):
    spec=importlib.util.spec_from_file_location("_forma_toon_"+name,root/"scripts"/(name+".py"))
    mod=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod

def render(path,out):
    p,assets=load_plan(path)
    root,versions=engine()
    from PIL import Image
    import wave
    n=p["frames"]
    if out.exists(): fail("output directory must be new")
    # Check actual headers/dimensions before creating output.
    for a in assets.values():
        f=path.parent/a["file"]
        if a["kind"] in ("voice","mix"):
            with wave.open(str(f)) as wav:
                if wav.getnchannels() not in (1,2) or wav.getsampwidth()!=2 or wav.getframerate() not in (16000,24000,44100,48000) or not 0 < wav.getnframes()/wav.getframerate() <= 20.05:
                    fail("WAV must be 16-bit mono/stereo PCM, max 20s")
        else:
            with Image.open(f) as im:
                if im.format not in ("PNG","JPEG") or im.width*im.height>8_400_000 or max(im.size)>4096:
                    fail("unsupported image size or format")
                if a["kind"] in ("pose","background") and im.width*9!=im.height*16:
                    fail("pose/background must be aligned 16:9 drawings")
                im.verify()
    def duration(aid):
        with wave.open(str(path.parent/assets[aid]["file"])) as wav:
            return wav.getnframes()/wav.getframerate()
    if "audio" in p and abs(duration(p["audio"])-n/FPS)>1/FPS:
        fail("final mix must match clip duration within one frame")
    if "lip_sync" in p:
        lip=p["lip_sync"]
        if lip["at"]/FPS+duration(lip["voice"])>n/FPS+1/FPS:
            fail("voice exceeds clip duration")
    out.mkdir(parents=False)
    staged=out/"source"; staged.mkdir()
    entries=[]
    for a in assets.values():
        q=staged/a["file"]; shutil.copyfile(path.parent/a["file"],q)
        entries.append({**a,"sha256":digest(q)})
    shutil.copyfile(path,staged/"plan.json")
    os.environ["TOON_ROOT"]=str(out)
    t=upstream_module(root,"toon")
    t.load=lru_cache(maxsize=12)(t.load.__wrapped__)
    def location(aid): return str(Path("source")/assets[aid]["file"])
    def file(aid): return out/location(aid)
    audio=file(p["audio"]) if "audio" in p else None
    mouths=["rest"]*n
    if "lip_sync" in p:
        lip=p["lip_sync"]; mp=out/"mouths.json"
        timings=command([sys.executable,"-I",str(root/"scripts"/"lips.py"),str(file(lip["voice"])),str(mp),"--text",lip["english_text"]])
        (out/"word-timing.txt").write_bytes(timings)
        mouths=t.visemes(str(mp),n,lip["at"])
        if audio is None:
            sfx=upstream_module(root,"sfx")
            audio=sfx.mix(str(out/"mix.wav"),n/FPS,voice=[(lip["at"]/FPS,file(lip["voice"]))])
    else:
        shape="rest"; events={e["at"]:e["shape"] for e in p.get("mouth_events",[])}
        for f in range(n):
            shape=events.get(f,shape); mouths[f]=shape
        (out/"mouths.json").write_text(json.dumps(mouths))
    blinks={b["at"]+i:s for b in p.get("blinks",[]) for i,s in enumerate((1,1,2,2,1,1))}
    schedule=[]
    for i,shot in enumerate(p["shots"]):
        end=p["shots"][i+1]["at"] if i+1<len(p["shots"]) else n
        for j,pose in enumerate(shot["poses"]):
            stop=shot["poses"][j+1]["at"] if j+1<len(shot["poses"]) else end
            for f in range(pose["at"],stop):
                schedule.append((i,j))
    @lru_cache(maxsize=4)
    def backdrop(i):
        bg=p["shots"][i]["background"]
        return t.flat(bg) if HEX.fullmatch(bg) else t.load(location(bg))
    @lru_cache(maxsize=8)
    def pic(i,j,mouth,blink,k):
        pose=p["shots"][i]["poses"][j]
        im=t.load(location(pose["asset"]))
        face=pose.get("face")
        if face and mouth!="rest":
            x,y,rx,ry=face["mouth"]
            im=t.patch(im,x,y,rx,ry,face["skin"],face.get("rotation",0))
            im=t.put_mouth(im,mouth,x,y,face["size"],face.get("rotation",0),skin=face["skin"],chart=face.get("chart","plain"))
        if face and face.get("eyes") and blink:
            im=t.blink(im,face["eyes"],skin=face["skin"],half=blink==1,width=6)
        if k<9 and pose.get("settle"):
            amp=t.settle(k)
            im=t.bend(im,[(x,y,r,dx*amp,dy*amp) for x,y,r,dx,dy in pose["settle"]])
        return t.over(backdrop(i),im)
    def shot(f):
        i,j=schedule[f]; pose=p["shots"][i]["poses"][j]
        k=(f-pose["at"])//2 if pose.get("settle") else 9
        return pic(i,j,mouths[f],blinks.get(f,0),min(k,9))
    movie=out/"scene.mp4"
    t.render(shot,n,str(movie),audio)
    info=json.loads(command(["ffprobe","-v","error","-count_frames","-show_entries","stream=codec_type,codec_name,width,height,r_frame_rate,nb_read_frames,duration","-of","json",str(movie)]))["streams"]
    vi=next((s for s in info if s["codec_type"]=="video"),{})
    if (vi.get("codec_name"),vi.get("width"),vi.get("height"),vi.get("r_frame_rate"),int(vi.get("nb_read_frames",-1)))!=("h264",W,H,"24/1",n):
        fail("rendered video frame metadata mismatch")
    au=next((s for s in info if s["codec_type"]=="audio"),None)
    if audio is not None and (not au or abs(float(au["duration"])-n/FPS)>1/FPS+.03):
        fail("rendered audio duration mismatch")
    command(["ffmpeg","-v","error","-xerror","-i",str(movie),"-f","null","-"])
    # Capture actual decoded output, not regenerated or synthetic preview.
    sample=sorted({0,n-1,*[po["at"] for sh in p["shots"] for po in sh["poses"]]})
    # 12 representative frames maximum; all frame locations remain in plan.
    if len(sample)>12: sample=[sample[round(i*(len(sample)-1)/11)] for i in range(12)]
    select="+".join("eq(n\\,"+str(f)+")" for f in sample)
    command(["ffmpeg","-v","error","-i",str(movie),"-vf",f"select='{select}',scale=320:180,tile=4x{math.ceil(len(sample)/4)}","-frames:v","1",str(out/"contact.jpg")])
    ev={"schema":"forma-reference-toon-evidence/v1","engine":versions,"planSha256":digest(staged/"plan.json"),"assets":entries,"streams":info,"decodedFramesVerified":n,
        "lipSync":"english-estimated" if "lip_sync" in p else "explicit-or-none","sampleFrames":sample,
        "unappliedMouthFrames":[f for f,m in enumerate(mouths) if m!="rest" and "face" not in p["shots"][schedule[f][0]]["poses"][schedule[f][1]]],
        "artifacts":{name:{"path":name,"sha256":digest(out/name)} for name in ("scene.mp4","contact.jpg","mouths.json")},
        "review":"technical checks only; inspect image continuity, timing, acting, mouth placement and listen before delivery"}
    (out/"evidence.json").write_text(json.dumps(ev,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print(json.dumps(ev,ensure_ascii=False))

def main():
    a=argparse.ArgumentParser()
    a.add_argument("command",choices=["probe","validate","render"]); a.add_argument("--input"); a.add_argument("--output")
    args=a.parse_args()
    if args.command=="probe":
        if args.input or args.output: fail("probe takes no paths")
        try:
            _,versions=engine(); print(json.dumps({"ready":True,**versions}))
        except Exception as e: print(json.dumps({"ready":False,"error":str(e)}))
    elif args.command=="validate":
        if not args.input or args.output: fail("validate requires --input only")
        p,assets=load_plan(Path(args.input).absolute()); print(json.dumps({"valid":True,"frames":p["frames"],"assets":len(assets)}))
    else:
        if not args.input or not args.output: fail("render requires --input and --output")
        render(Path(args.input).absolute(),Path(args.output).absolute())
if __name__=="__main__":
    try: main()
    except Exception as exc:
        print(str(exc),file=sys.stderr);sys.exit(1)
