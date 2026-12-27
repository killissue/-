"""Actual 2D paper-card scene. Existing art remains read-only; new SVG cards
are baked once with the recovered printFx module. Compose using the existing
PaperRelations, no secondary bone engine, no screen-wide grain."""
import argparse, hashlib, io, json, math, subprocess, sys, wave
from pathlib import Path
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont, ImageFilter
import numpy as np

HERE=Path(__file__).resolve().parent
ROOT=HERE.parent.parent
sys.path.insert(0,str(HERE.parent/"paper-render-relations"))
from relations import Layer,PaperRelations

PLAN=json.loads((HERE/"sample.json").read_text()); FPS=PLAN["fps"];FRAMES=PLAN["frames"]
W,H=720,1280; L=Image.Resampling.LANCZOS

def ease(x):x=max(0,min(1,x));return x*x*(3-2*x)
def mix(a,b,t): return a+(b-a)*t
def pt(a,b,t):return tuple(mix(a[i],b[i],t) for i in (0,1))
def sha_bytes(b):return hashlib.sha256(b).hexdigest()
def sha_file(p):return sha_bytes(p.read_bytes())
def zread(path,name):
 import zipfile
 with zipfile.ZipFile(path) as z:return z.read(name)
def image_bytes(b):return Image.open(io.BytesIO(b)).convert("RGBA")
def rgba_png(path):return Image.open(path).convert("RGBA")

def contract():
 def bound(id,child,parent,start,end,ka,kb):
  return dict(id=id,kind="bound_to",**{"from":child,"to":parent},scope={"start_frame":start,"end_frame":end},anchors={"child":ka,"parent":kb,"max_error_px":.8})
 def front(id,a,b,start,end):
  return dict(id=id,kind="occludes",**{"from":a,"to":b},scope={"start_frame":start,"end_frame":end})
 rel=[
  front("desk-warden","desk","warden",0,FRAMES),
  front("desk-shadow","desk","desk-shadow",0,FRAMES),
  front("feet-shadow","chestnut","chestnut-shadow",0,FRAMES),
  front("book-desk","book","desk",60,FRAMES),
  front("book-carry","book","chestnut",60,70),
  bound("reveal-slot","bookmark","reveal-driver",96,126,"grip","slot"),
  front("desk-reveal","desk","bookmark",96,126),
  front("book-reveal","book","bookmark",96,126),
  bound("grip-warden","bookmark","warden",126,155,"grip","hand"),
  front("lift-desk","bookmark","desk",126,FRAMES),
  front("lift-book","bookmark","book",126,FRAMES),
  front("finger-grip","hand-cover","bookmark",126,155),
  bound("return-slot","bookmark","return-driver",155,FRAMES,"grip","slot"),
  front("tag-shadow-on-desk","tag-shadow","desk",188,FRAMES),front("return-tag","tag","tag-shadow",188,FRAMES)
 ]
 p={"schema":"director-render-relations/v1","scene_id":"paper-bookmark","frames":FRAMES,"fps":FPS,"relations":rel}
 p["digest"]=sha_bytes(json.dumps(p,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode())
 return p

class PaperScene:
 def __init__(self,assets,cards):
  self.assets=Path(assets);self.cards=Path(cards)
  self.manifest=json.loads((self.cards/"manifest.json").read_text())
  self.fxs={i["id"]:i for i in self.manifest["cards"]}
  for id,r in self.fxs.items():
   if not r.get("alreadyBaked") or sha_file(self.cards/(id+".png"))!=r["bakedSha256"]:raise ValueError("Unpinned or unbaked card "+id)
  self.stage_raw=self.asset("stage","stage3d/plates/library-overscan.png")
  # Existing overscan plate is already baked; never run printFx on it again.
  self.stage=self.stage_raw.crop((108,192,1188,2112)).resize((W,H),L)
  self.manifests={id:json.loads(zread(self.pack(id),f"{'characters' if id in ['warden','chestnut'] else 'props'}/cards/{id}-manifest.json"))["cards"] for id in ("warden","chestnut","desk","book")}
  self.contract=contract()
  self.book=self.asset("book","props/cards/book.png").crop((33,17,173,130)).resize((84,68),L)
  self.book_grip=(42,34);self.bookmark=rgba_png(self.cards/"bookmark.png").resize((95,189),L)
  self.mark_grip=(round(106*95/210),round(72*189/420))
  self.tag=rgba_png(self.cards/"return-tag.png").resize((170,90),L)
  self.shadow_cache={}
  self.fontpath="/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"

 def pack(self,id):
  p=self.assets/f"paper-library-{id}"/"resource.zip"
  if not p.is_file():raise FileNotFoundError(f"Recover original paper-library-{id}/resource.zip into the selected local asset root first: {p}")
  return p
 @lru_cache(maxsize=64)
 def asset(self,id,name):return image_bytes(zread(self.pack(id),name))
 @lru_cache(maxsize=80)
 def card(self,id,pose,scale):
  name=f"{id}_{pose}" if pose else id; folder="characters" if id in ("warden","chestnut") else "props";m=self.manifests[id][name]
  im=self.asset(id,f"{folder}/cards/{m['file']}");s=im.resize((round(im.width*scale),round(im.height*scale)),L)
  feet=(m['feet']['x']*scale,m['feet']['y']*scale)
  shadow=None;shadowFeet=None
  if m.get("shadow"):
   sh=self.asset(id,f"{folder}/cards/{m['shadow']}");shadow=sh.resize((round(sh.width*scale),round(sh.height*scale)),L)
   shadowFeet=(m['shadowFeet']['x']*scale,m['shadowFeet']['y']*scale)
  return s,feet,shadow,shadowFeet
 def placed(self,id,pose,scale,foot,hand=None):
  im,feet,shadow,shadowFeet=self.card(id,pose,scale)
  xy=tuple(round(foot[i]-feet[i]) for i in (0,1))
  anchors={"feet":feet}
  if hand:anchors["hand"]=(hand[0]*scale,hand[1]*scale)
  layer=Layer(im,xy,anchors)
  shadow_layer=Layer(shadow,tuple(round(foot[i]-shadowFeet[i]) for i in (0,1))) if shadow is not None else Layer()
  return layer,shadow_layer
 def shadow(self,id,im,xy,offset=(5,6),blur=5):
  if id not in self.shadow_cache:
   im2=Image.new("RGBA",im.size,(44,26,16,0));im2.putalpha(im.getchannel("A").point(lambda p:round(p*.26)).filter(ImageFilter.GaussianBlur(blur)))
   self.shadow_cache[id]=im2
  return Layer(self.shadow_cache[id],(xy[0]+offset[0],xy[1]+offset[1]))
 def scene_layers(self,n):
  sx=mix(-90,210,ease(n/48));foot=(sx,949)
  # Original baked sprites; pose swaps have fixed recorded feet.
  if n<48:sp=f"walk{(n//5)%4}"
  elif n<60:sp="carry"
  elif n<106:sp="idle"
  elif n<155:sp="shock"
  else:sp="pleased" if n>=188 else "idle"
  s,ss=self.placed("chestnut",sp,.62,foot)
  wp="idle" if n<103 else "point" if n<155 else "quiet"
  w,ws=self.placed("warden",wp,.65,(508,946),hand=(75,342))
  desk,ds=self.placed("desk","",.69,(475,975))
  # The source book is baked into the carry card. One authored pose switch
  # uses the observed book center from that card (265,495), not invented IK.
  carry_xy=(round(210-257*.62),round(949-676*.62))
  initialBook=(carry_xy[0]+265*.62,carry_xy[1]+495*.62)
  bookTarget=(414,789)
  bookCenter=pt(initialBook,bookTarget,ease((n-60)/20))
  bookXY=tuple(round(bookCenter[i]-self.book_grip[i]) for i in (0,1))
  book=Layer(self.book if n>=60 else None,bookXY,{"center":self.book_grip})
  hand=(w.xy[0]+w.anchors["hand"][0],w.xy[1]+w.anchors["hand"][1])
  # Deliberately visible reveal before the next cut: lift ribbon and
  # paper above the desk early, then lead the card to the actual hand.
  revealMid=(bookCenter[0]-18,hand[1]-8)
  reveal=pt((bookCenter[0],815),revealMid,ease((n-96)/16)) if n<112 else pt(revealMid,hand,ease((n-112)/14))
  revealDriver=Layer(None,(round(reveal[0]),round(reveal[1])),{"slot":(reveal[0]-round(reveal[0]),reveal[1]-round(reveal[1]))})
  returnGrip=pt(hand,(333,774),ease((n-155)/24))
  # Keep released paper resting at the author-defined surface; no dynamics.
  returnDriver=Layer(None,(round(returnGrip[0]),round(returnGrip[1])),{"slot":(returnGrip[0]-round(returnGrip[0]),returnGrip[1]-round(returnGrip[1]))})
  bookmark=Layer(self.bookmark if n>=96 else None,(0,0),{"grip":self.mark_grip})
  # Actual hand crop from the original point pose; fingers occlude bookmark.
  if 126<=n<155:
   cx,cy=w.anchors["hand"];box=(round(cx-15),round(cy-12),round(cx+15),round(cy+12))
   crop=w.image.crop(box);mask=Image.new("L",crop.size);ImageDraw.Draw(mask).ellipse((1,1,crop.width-2,crop.height-2),fill=255)
   from PIL import ImageChops
   crop.putalpha(ImageChops.multiply(crop.getchannel("A"),mask));cover=Layer(crop,(w.xy[0]+box[0],w.xy[1]+box[1]))
  else:cover=Layer()
  tag=Layer(self.tag if n>=188 else None,(475,732-round((1-ease((n-188)/9))*18)))
  tagShadow=self.shadow("tag",self.tag,tag.xy,offset=(3,4),blur=3) if n>=188 else Layer()
  # Shadows are separately cached and tied to actual feet. Rendering order is
  # stable and explicit; rules below validate actual overlap and hand binding.
  return {"warden-shadow":ws,"desk-shadow":ds,"chestnut-shadow":ss,"warden":w,"desk":desk,"chestnut":s,"bookmark":bookmark,"book":book,"hand-cover":cover,"tag-shadow":tagShadow,"tag":tag,"reveal-driver":revealDriver,"return-driver":returnDriver}
 def draw(self,n,relations=None):
  stage=self.stage.copy();layers=self.scene_layers(n)
  adapter=relations or PaperRelations(self.contract)
  placed,order=adapter.draw(stage,n,layers,record=relations is not None)
  # Mild camera croppings apply to entire solved 2D composition uniformly.
  if 64<=n<126:box=(64,248,656,1300-64)
  elif n>=188:box=(49,172,671,1280)
  else:box=(0,0,W,H)
  if box[0]:
   x,y,x2,_=box;hh=round((x2-x)*H/W);y=min(y,H-hh);stage=stage.crop((x,y,x2,y+hh)).resize((W,H),L)
  if n<45:
   d=ImageDraw.Draw(stage);f=ImageFont.truetype(self.fontpath,40);small=ImageFont.truetype(self.fontpath,18)
   d.text((45,47),"遗落的书签",fill="#efe2bc",font=f);d.text((47,104),"纸片舞台 · 2D BAKED CUTOUT",fill="#cbb48d",font=small)
  return stage.convert("RGB"),placed,order

def foley(out):
 sr=48000;N=round(FRAMES/FPS*sr);rng=np.random.default_rng(77);a=np.zeros(N)
 for frame,dur,amp,hz in [(15,.18,.04,130),(36,.18,.045,130),(60,.25,.1,110),(80,.22,.18,120),(105,.16,.06,490),(126,.13,.09,620),(166,.28,.11,140),(188,.28,.08,360)]:
  x=np.arange(int(dur*sr))/sr;en=np.minimum(1,x/.015)*np.exp(-10*x)
  sound=(.76*rng.uniform(-1,1,len(x))+.24*np.sin(2*np.pi*hz*x))*amp*en
  n=round(frame/FPS*sr);a[n:n+len(x)]+=sound
 with wave.open(str(out),"wb") as w:w.setnchannels(2);w.setsampwidth(2);w.setframerate(sr);w.writeframes(np.int16(np.stack([a,a],axis=-1)*32767).tobytes())

def main():
 p=argparse.ArgumentParser();p.add_argument("out",type=Path);p.add_argument("--assets",type=Path,default=ROOT/"library/guides/design-assets");p.add_argument("--cards",type=Path,required=True);p.add_argument("--preview",action="store_true");o=p.parse_args();o.out.mkdir(parents=True,exist_ok=True)
 s=PaperScene(o.assets,o.cards);marked=[13,48,60,78,108,125,126,141,166,189,210]
 if o.preview:
  for n in marked:s.draw(n)[0].save(o.out/f"frame-{n:03}.png")
  # The same absolute time must be independent of seek history.
  a=s.draw(141)[0].tobytes();s.draw(210);b=s.draw(141)[0].tobytes()
  assert a==b
  print("PREVIEW PASS; seek repeated exactly");return
 adapter=PaperRelations(s.contract)
 out=o.out;foley(out/"foley.wav")
 raw=out/"raw.mp4";video=out/"遗落的书签-二维纸片烘焙.mp4"
 cmd=["ffmpeg","-nostdin","-v","error","-y","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(FPS),"-i","-","-i",str(out/"foley.wav"),"-c:v","libx264","-crf","17","-threads","3","-pix_fmt","yuv420p","-c:a","aac","-b:a","160k","-t",str(FRAMES/FPS),str(raw)]
 with subprocess.Popen(cmd,stdin=subprocess.PIPE) as enc:
  for n in range(FRAMES):
   im,placed,order=s.draw(n,adapter)
   if n in marked:im.save(out/f"frame-{n:03}.png")
   enc.stdin.write(im.tobytes())
  enc.stdin.close()
  if enc.wait():raise RuntimeError("encode failed")
 # Existing Forma standard sRGB generated image to Rec.709 output.
 filt=subprocess.check_output(["node","--input-type=module","-e",'import {generatedSrgbToRec709Filter as f} from "./scripts/lib/video-output.mjs"; console.log(f("smpte170m"))'],cwd=ROOT,text=True).strip()
 subprocess.run(["ffmpeg","-nostdin","-v","error","-y","-i",str(raw),"-vf",filt+",setsar=1","-c:v","libx264","-crf","17","-threads","3","-pix_fmt","yuv420p","-c:a","copy","-colorspace","bt709","-color_trc","bt709","-color_primaries","bt709","-color_range","tv","-movflags","+faststart",str(video)],check=True)
 subprocess.run(["ffmpeg","-v","error","-xerror","-i",str(video),"-f","null","-"],check=True)
 probe=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-of","json",str(video)]))
 vs=next(x for x in probe["streams"] if x["codec_type"]=="video");audio=next(x for x in probe["streams"] if x["codec_type"]=="audio")
 assert (vs["width"],vs["height"],vs["avg_frame_rate"],int(vs["nb_read_frames"]))==(W,H,f"{FPS}/1",FRAMES)
 assert abs(float(audio["duration"])-FRAMES/FPS)<1/FPS
 receipt=adapter.evidence();assert len(adapter.frames)==FRAMES and all(c["failed_frames"]==0 for c in receipt["checks"]),receipt
 grip=next(c for c in receipt["checks"] if c["id"]=="grip-warden")
 data=subprocess.check_output(["ffmpeg","-v","error","-i",str(video),"-vf","scale=180:320,format=gray","-f","rawvideo","-"])
 a=np.frombuffer(data,dtype=np.uint8).reshape(FRAMES,320,180).astype(np.int16)
 events={}
 for shot in PLAN["shots"]:
  for event in shot["events"]:
   n=event["frame"];diff=int(np.count_nonzero(np.abs(a[n,30:290]-a[n-1,30:290])>=14))
   events[event["id"]]={"frame":n,"changedPixels":diff}
   if event["kind"]=="contact":events[event["id"]]["anchorErrorPx"]=grip["max_error_px"]
 evidence={"fps":FPS,"frames":FRAMES,"videoSha256":sha_file(video),"events":events}
 (out/"relation-contract.json").write_text(json.dumps(s.contract,ensure_ascii=False,indent=2))
 (out/"relations-evidence.json").write_text(json.dumps(receipt,ensure_ascii=False,indent=2))
 (out/"evidence.json").write_text(json.dumps(evidence,ensure_ascii=False,indent=2))
 (out/"render-evidence.json").write_text(json.dumps({"video":str(video.name),"width":W,"height":H,"fps":FPS,"frames":FRAMES,"color":vs["color_transfer"],"audio":audio["duration"],"full_decode":True,"screen_overlay":False,"bake_manifest_sha256":sha_file(o.cards/"manifest.json"),"old_assets":"historical baked cards reused without re-baking","contact":grip},ensure_ascii=False,indent=2))
 subprocess.run(["node",str(HERE.parent/"paper-stage-story/check.mjs"),str(HERE/"sample.json"),str(video),str(out/"evidence.json")],check=True)
 print("RENDER PASS",receipt)
if __name__=="__main__":main()
