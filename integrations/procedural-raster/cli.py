"""Bounded Pillow raster compositing + FFmpeg; no user code execution."""
import argparse, hashlib, json, math, pathlib, re, shutil, subprocess, sys
try:
    from PIL import Image, ImageColor, ImageDraw
except ImportError as exc:
    if sys.argv[1:] == ["probe"]: print(json.dumps({"ready":False,"error":"Pillow missing"}));sys.exit(0)
    raise SystemExit("Pillow missing; install in local Python environment") from exc
def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()
def fail(message): raise ValueError(message)
def keys(o,required):
    if type(o) is not dict or set(o)!=set(required.split()): fail("invalid fields")
def integer(x,a,b):
    if type(x) is not int or not a<=x<=b: fail("invalid integer")
    return x
def color(x):
    if not isinstance(x,str) or not re.fullmatch(r"#[0-9a-fA-F]{6}",x): fail("invalid color")
    return ImageColor.getrgb(x)
def pathbin(name):
    p=shutil.which(name)
    if not p: fail("missing "+name)
    return p
def command(args):
    return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120).stdout
def load(p):
    if not p.is_file() or p.stat().st_size>65536: fail("invalid input file")
    data=json.loads(p.read_text())
    keys(data,"schema width height fps frames background layers")
    if data["schema"]!="forma-raster-plan/v1":fail("invalid schema")
    w=integer(data["width"],64,1280);h=integer(data["height"],64,720);f=integer(data["fps"],12,30);n=integer(data["frames"],2,300)
    if w%2 or h%2 or w*h*n>150_000_000: fail("frame pixel budget")
    color(data["background"])
    if type(data["layers"]) is not list or not 1<=len(data["layers"])<=8:fail("invalid layers")
    imgs=[]
    for layer in data["layers"]:
        keys(layer,"file from to opacity")
        if not isinstance(layer["file"],str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}\.png",layer["file"]):fail("asset must be direct PNG beside input")
        q=(p.parent/layer["file"])
        if q.is_symlink() or not q.is_file() or q.stat().st_size>10_000_000:fail("invalid asset")
        for pt in [layer["from"],layer["to"]]:
            if type(pt) is not list or len(pt)!=2:fail("invalid position")
            for x in pt:integer(x,-2000,2000)
        op=integer(layer["opacity"],0,255)
        with Image.open(q) as im:
            if im.format!="PNG" or im.width*im.height>2_000_000 or max(im.size)>2048:fail("invalid PNG")
            img=im.convert("RGBA")
            if op<255:img.putalpha(img.getchannel("A").point(lambda x:x*op//255))
            imgs.append((img,sha(q),layer))
    return data,imgs
def render(inp,out):
    d,layers=load(inp); ff=pathbin("ffmpeg");fp=pathbin("ffprobe")
    if out.exists(): fail("output must be new")
    out.mkdir()
    w,h,f,n=[d[k] for k in ("width","height","fps","frames")]; raw=out/"frames.rgb"
    with raw.open("xb") as stream:
        for i in range(n):
            im=Image.new("RGBA",(w,h),color(d["background"])+(255,))
            t=i/(n-1)
            for img,_,l in layers:
                coords=tuple(round(a+(b-a)*t) for a,b in zip(l["from"],l["to"]))
                im.alpha_composite(img,coords)
            stream.write(im.convert("RGB").tobytes())
        im.convert("RGB").save(out/"final.png")
    movie=out/"scene.mp4"
    try:
        command([ff,"-v","error","-n","-f","rawvideo","-pix_fmt","rgb24","-s",f"{w}x{h}","-r",str(f),"-i",str(raw),"-c:v","libx264","-pix_fmt","yuv420p",str(movie)])
        meta=json.loads(command([fp,"-v","error","-count_frames","-select_streams","v:0","-show_entries","stream=nb_read_frames,width,height,r_frame_rate,codec_name","-of","json",str(movie)]))["streams"][0]
        if (int(meta["nb_read_frames"]),meta["width"],meta["height"],meta["r_frame_rate"])!=(n,w,h,f"{f}/1"):fail("bad video metadata")
        command([ff,"-v","error","-xerror","-i",str(movie),"-f","null","-"])
    finally: raw.unlink(missing_ok=True)
    ev={"schema":"forma-raster-evidence/v1","pillow":Image.__version__,"ffmpeg":command([ff,"-version"]).decode().splitlines()[0],"inputSha256":sha(inp),"assets":[{"file":l["file"],"sha256":s} for _,s,l in layers],"video":meta,"decodeVerified":True,"artifacts":{k:{"path":v,"sha256":sha(out/v)} for k,v in (("mp4","scene.mp4"),("png","final.png"))}}
    (out/"evidence.json").write_text(json.dumps(ev,indent=2)+"\n");print(json.dumps(ev))
def sample(out):
    if out.exists(): fail("sample directory must be new")
    out.mkdir();a=Image.new("RGBA",(260,160));dr=ImageDraw.Draw(a);dr.rounded_rectangle((2,2,258,158),radius=22,fill="#f6c77e");dr.line((20,32,180,32),fill="#253f43",width=8);dr.line((20,52,130,52),fill="#253f43",width=4);dr.ellipse((178,76,232,130),fill="#b24b39");a.save(out/"card.png")
    b=Image.new("RGBA",(80,80));draw=ImageDraw.Draw(b);draw.ellipse((2,2,78,78),fill="#68b9af");b.save(out/"orb.png")
    (out/"plan.json").write_text(json.dumps({"schema":"forma-raster-plan/v1","width":480,"height":270,"fps":24,"frames":72,"background":"#233741","layers":[{"file":"orb.png","from":[40,96],"to":[352,96],"opacity":255},{"file":"card.png","from":[110,60],"to":[110,60],"opacity":245}]}))
if __name__=="__main__":
    a=argparse.ArgumentParser();a.add_argument("command",choices=["probe","render","sample"]);a.add_argument("--input");a.add_argument("--output");p=a.parse_args()
    try:
        if p.command=="probe":
            try:print(json.dumps({"ready":True,"pillow":Image.__version__,"ffmpeg":command([pathbin("ffmpeg"),"-version"]).decode().splitlines()[0],"ffprobe":pathbin("ffprobe")}))
            except Exception as e:print(json.dumps({"ready":False,"error":str(e)}))
        elif p.command=="sample":sample(pathlib.Path(p.output).resolve())
        else:render(pathlib.Path(p.input).resolve(),pathlib.Path(p.output).resolve())
    except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
