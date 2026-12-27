"""Reproduce the paper-stage sample. Existing stage and character assets stay read-only."""
import argparse, hashlib, io, json, math, os, random, subprocess, wave, zipfile
from array import array
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).resolve().parent
ASSETS = Path(os.environ["FORMA_PAPER_ASSETS"]).resolve() if os.environ.get("FORMA_PAPER_ASSETS") else HERE.parent.parent / "library/guides/design-assets"
PLAN = json.loads((HERE / "sample.json").read_text())
FPS, COUNT = PLAN["fps"], PLAN["frames"]
CUES = {e["id"]:e["frame"] for s in PLAN["shots"] for e in s["events"]}
W,H = 720,1280
L = Image.Resampling.LANCZOS
def asset(pack, name):
    with zipfile.ZipFile(ASSETS / f"paper-library-{pack}" / "resource.zip") as z:
        return Image.open(io.BytesIO(z.read(name))).convert("RGBA")
plate = asset("stage","stage3d/plates/library-overscan.png").crop((108,192,1188,2112)).resize((W,H),L)
poses = {x:asset("warden",f"characters/cards/warden_{x}.png") for x in ["idle","alarm","listen","tear","quiet"]}
desk = asset("desk","props/cards/desk.png").resize((626,350),L)
book = asset("book","props/cards/book.png").crop((32,16,174,131)).resize((157,127),L)
origin=(118,333)
hands=[(169,449),(361,440)]
grips=[(origin[0]+x,origin[1]+y) for x,y in hands]
serif="/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"
sans="/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
def font(size, family=serif): return ImageFont.truetype(family,size,index=2)
def smooth(t):
    t=max(0.,min(1.,t))
    return t*t*(3-2*t)
def drop(dst,layer,xy,blur=9,offset=(5,10),opacity=.43):
    sh=Image.new("RGBA",layer.size,(28,17,13,0))
    sh.putalpha(layer.getchannel("A").point(lambda p: int(p*opacity)).filter(ImageFilter.GaussianBlur(blur)))
    dst.alpha_composite(sh,(xy[0]+offset[0],xy[1]+offset[1]))
    dst.alpha_composite(layer,xy)
def paper(size,bg,head,sub=None,accent="#5e372b",big=36):
    w,h=size; im=Image.new("RGBA",size); d=ImageDraw.Draw(im)
    pts=[(3,4),(w-7,2),(w-2,h-7),(6,h-2)]
    d.polygon(pts,fill=bg,outline="#715747",width=2)
    d.line(pts[:2],fill="#fff1ce",width=3)
    rng=random.Random(302)
    texture=Image.new("RGBA",size); dt=ImageDraw.Draw(texture)
    for _ in range(w*h//29):
        x=rng.randrange(8,w-8);y=rng.randrange(8,h-8)
        dt.line((x,y,min(w-9,x+1),y),fill=(102,66,45,rng.randrange(6,32)))
    im.alpha_composite(texture)
    d=ImageDraw.Draw(im);d.text((w/2,h*(.38 if sub else .5)),head,fill=accent,font=font(big),anchor="mm")
    if sub: d.text((w/2,h*.70),sub,fill="#544b3e",font=font(19,sans),anchor="mm")
    return im
note=paper((244,120),"#dccb98","昨晚停电","还书口暂停开放",big=32)
result=paper((216,103),"#e5d6a8","免罚","图书已归还","#365c51",39)
ticket=paper((222,103),"#debd8c","逾期罚单",accent="#824438",big=32)
seam=[(110,0),(106,9),(116,18),(110,29),(118,40),(108,52),(114,63),(105,74),(113,85),(109,94),(112,103)]
halves=[]
for points in [[(0,0),*seam,(0,103)],[(222,0),*seam,(222,103)]]:
    mask=Image.new("L",ticket.size); ImageDraw.Draw(mask).polygon(points,fill=255)
    im=ticket.copy()
    im.putalpha(ImageChops.multiply(ticket.getchannel("A"),mask))
    # Both halves use the same torn contour; fine exposed paper fibers are revealed by separation.
    ImageDraw.Draw(im).line(seam,fill="#f4dfac",width=2,joint="curve")
    im.putalpha(ImageChops.multiply(im.getchannel("A"),mask))
    halves.append(im)
ticket_xy=(272,734)
ticket_contact=[(15,48),(207,39)]
book_y=823
def draw(n):
    a=plate.copy()
    progress=smooth((n-11)/13)
    quiet=n>=CUES["quiet"]
    pose="idle" if n<CUES["alarm"] else "alarm" if n<48 else "listen" if n<CUES["grab"] else "tear" if n<153 else "quiet"
    p=poses[pose]
    floor=Image.new("RGBA",(390,70)); ImageDraw.Draw(floor).ellipse((23,12,366,58),fill=(41,22,19,117))
    a.alpha_composite(floor.filter(ImageFilter.GaussianBlur(10)),(182,963))
    a.alpha_composite(p,origin)
    drop(a,desk,(53,789),11)
    x=round(-159+309*progress)
    drop(a,book,(x,book_y),6,offset=(4,7))
    if CUES["note"]<=n<101:
        reveal=smooth((n-CUES["note"]+4)/14)
        drop(a,note,(132,round(book_y+65-130*reveal)),6)
    if CUES["grab"]<=n<147:
        if n<CUES["tear"]:
            drop(a,ticket,ticket_xy,3,offset=(2,4))
        else:
            delta=smooth((n-CUES["tear"]+3)/13)
            for j,half in enumerate(halves):
                gx,gy=ticket_contact[j]
                # Rotate about the same grips the fingers cover, not about the center of the ticket.
                width=1-.25*delta
                fold=half.transform(half.size,Image.Transform.AFFINE,(1/width,0,gx*(1-1/width),0,1,0),resample=Image.Resampling.BICUBIC)
                rot=fold.rotate((1 if j==0 else -1)*7*delta,
                                resample=Image.Resampling.BICUBIC,
                                center=(gx,gy))
                fall=smooth((n-133)/13)
                drop(a,rot,(ticket_xy[0]+round((-1 if j==0 else 1)*88*fall),ticket_xy[1]+round(88*fall)),3,offset=(2,4))
        for xh,yh in hands:
            box=(xh-22,yh-16,xh+22,yh+16)
            over=p.crop(box); mask=Image.new("L",over.size)
            ImageDraw.Draw(mask).ellipse((4,4,40,28),fill=255)
            over.putalpha(ImageChops.multiply(over.getchannel("A"),mask))
            a.alpha_composite(over,(origin[0]+box[0],origin[1]+box[1]))
    if n>=CUES["result"]:
        shift=round((1-smooth((n-CUES["result"]+3)/7))*23)
        drop(a,result,(417,824-shift),5)
    if 48<=n<101: box=(54,296,666,1158)
    elif 101<=n<147: box=(89,329,651,1106)
    else: box=(0,0,W,H)
    # Use ratio-matched close-up rectangles; each cut is motivated by a detail.
    if box[0]:
        x0,y0,x1,_=box
        # Preserve geometry: crop a 9:16 window rather than stretching the original.
        window=round((x1-x0)*H/W)
        y0=min(y0,H-window)
        box=(x0,y0,x1,y0+window)
    image=a.crop(box).resize((W,H),L).convert("RGB")
    if n==CUES["grab"]:
        assert all(p.getpixel((x,y))[3]>230 for x,y in hands)
        # Straight top grip band. Cut-space scale matters for the pixel allowance.
        assert all(ticket.getpixel(p)[3]>230 for p in ticket_contact)
        errors=[math.dist(hand,(ticket_xy[0]+x,ticket_xy[1]+y)) for hand,(x,y) in zip(grips,ticket_contact)]
        anchor_error=max(errors)*(W/(box[2]-box[0]))
    else: anchor_error=None
    anchors={"actor":origin,"grips":grips,"ticket":ticket_xy}
    return image,anchor_error,anchors

def audio(out):
    rate=48000; rng=random.Random(32); count=round(COUNT/FPS*rate)
    track=[0.0]*count
    def effect(frame,length,amp,kind,hz=180):
        start=round(frame/FPS*rate)
        for i in range(min(round(length*rate),count-start)):
            t=i/rate
            fade=min(1,t/.007)*math.exp(-t/(length*.23))
            harmon=math.sin(2*math.pi*hz*t)+.31*math.sin(2*math.pi*hz*2.01*t)
            val=harmon if kind=="wood" else rng.uniform(-1,1)*(.68+.32*math.sin(2*math.pi*(28+100*t)*t))+.27*harmon
            track[start+i]+=amp*fade*val
    for frame,length,amp,kind,hz in [
      (12,.60,.11,"paper",105),(23,.22,.25,"wood",126),(35,.17,.17,"wood",610),(42,.16,.13,"wood",660),
      (62,.40,.17,"paper",320),(107,.14,.20,"paper",420),(122,.38,.39,"paper",280),
      (139,.37,.09,"paper",250),(153,.36,.10,"wood",349),(167,.28,.24,"wood",160),
      (173,.64,.08,"wood",523),(181,.44,.07,"wood",659)]:
        effect(frame,length,amp,kind,hz)
    with wave.open(str(out),"wb") as w:
        w.setparams((1,2,rate,0,"NONE","not compressed"))
        w.writeframes(array("h",(round(max(-1.,min(1.,v*1.28))*32766) for v in track)).tobytes())
def main():
    ap=argparse.ArgumentParser()
    ap.add_argument("out",type=Path); ap.add_argument("--stills",action="store_true")
    opts=ap.parse_args(); out=opts.out; out.mkdir(parents=True,exist_ok=True)
    marked={0,23,48,80,101,107,125,150,180}
    if opts.stills:
        for n in sorted(marked): draw(n)[0].save(out/f"frame-{n:03}.jpg",quality=91)
        return
    audio(out/"foley.wav")
    media=out/"今天不罚-纸片动画.mp4"
    cmd=["ffmpeg","-hide_banner","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24",
        "-s",f"{W}x{H}","-r",str(FPS),"-i","-","-i",str(out/"foley.wav"),
        "-c:v","libx264","-preset","fast","-threads","3","-crf","17","-pix_fmt","yuv420p",
        "-c:a","aac","-b:a","160k","-movflags","+faststart",str(media)]
    geom={}
    with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc:
        for n in range(COUNT):
            im,err,_=draw(n)
            if n in marked: im.save(out/f"frame-{n:03}.jpg",quality=91)
            if err is not None: geom[n]=err
            enc.stdin.write(im.tobytes())
        enc.stdin.close()
        if enc.wait(): raise RuntimeError("encode failed")
    subprocess.run(["ffmpeg","-v","error","-xerror","-err_detect","explode","-i",str(media),"-f","null","-"],check=True)
    info=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-of","json",str(media)]))
    video,sound=info["streams"]
    assert (video["width"],video["height"],video["avg_frame_rate"],int(video["nb_read_frames"]))==(W,H,f"{FPS}/1",COUNT)
    assert abs(float(sound["duration"])-COUNT/FPS) < 1/FPS
    decoded=subprocess.check_output(["ffmpeg","-v","error","-i",str(media),"-vf","scale=180:320,format=gray","-f","rawvideo","-"])
    pix=180*320
    assert len(decoded)==COUNT*pix
    evidence={"fps":FPS,"frames":COUNT,"videoSha256":hashlib.sha256(media.read_bytes()).hexdigest(),"events":{}}
    for label,n in CUES.items():
        before=decoded[(n-1)*pix:n*pix]; after=decoded[n*pix:(n+1)*pix]
        # Compare encoded main picture, leaving off upper/lower margins.
        diff=sum(abs(a-b)>=14 for a,b in zip(before[30*180:290*180],after[30*180:290*180]))
        proof={"frame":n,"changedPixels":diff}
        if n in geom: proof["anchorErrorPx"]=geom[n]
        evidence["events"][label]=proof
    (out/"evidence.json").write_text(json.dumps(evidence,indent=2)+"\n")
if __name__=="__main__": main()
