"""Render a labelled comparison over the SAME exported silent native video.
No synthetic shot rendering: every pixel inside the two viewports originates
from the verified native export. Requires Pillow only for optional proof."""
import json, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
native, tracks_path, dst = map(Path, sys.argv[1:])
data=json.loads(tracks_path.read_text())
fps, frames=data["fps"], len(data["samples"])
W,H,VPW,VPH=1280,720,608,342
bg=(13,21,31); panel=(20,34,47); ink=(230,238,244); muted=(153,173,186)
green=(68,222,161); orange=(245,183,80); red=(255,100,100); gray=(132,145,154)
fontfile=Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc")
boldfile=Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc")
def font(size,bold=False):
    return ImageFont.truetype(str(boldfile if bold else fontfile),size,index=2)
title, head, body, small=font(36,True),font(25,True),font(21),font(16)
anchors=[next(e for e in s["entities"] if e["id"]=="actor:walker") for s in data["samples"]]
colors={"visible":green,"occluded":red,"unknown":gray,"out_of_frame":gray}
decode=subprocess.Popen(["ffmpeg","-v","error","-i",str(native),"-map","0:v:0","-vf",f"scale={VPW}:{VPH}","-f","rawvideo","-pix_fmt","rgb24","-"],stdout=subprocess.PIPE)
encode=subprocess.Popen(["ffmpeg","-v","error","-n","-f","rawvideo","-pix_fmt","rgb24","-s",f"{W}x{H}","-r",str(fps),"-i","-","-an","-c:v","libx264","-preset","fast","-crf","18","-pix_fmt","yuv420p","-movflags","+faststart",str(dst)],stdin=subprocess.PIPE)
def mark(d,x,y,color,blocked=False):
    d.ellipse((x-14,y-14,x+14,y+14),outline=(4,9,14),width=5)
    d.ellipse((x-13,y-13,x+13,y+13),outline=color,width=3)
    if blocked:
        d.line((x-6,y-6,x+6,y+6),fill=color,width=3);d.line((x+6,y-6,x-6,y+6),fill=color,width=3)
last_event=-100;event=""
try:
    for i,a in enumerate(anchors):
        raw=decode.stdout.read(VPW*VPH*3)
        if len(raw)!=VPW*VPH*3:raise RuntimeError("native frame missing")
        image=Image.frombytes("RGB",(VPW,VPH),raw)
        canvas=Image.new("RGB",(W,H),bg);d=ImageDraw.Draw(canvas)
        d.text((24,16),"影棚真实深度遮挡 · 前后对照",font=title,fill=ink)
        d.text((26,66),"同一冻结场景 / 同一原生渲染帧 / 同一机位，只改变诊断证据",font=body,fill=muted)
        for x,label,color in [(24,"修改前 · 只记录投影位置",orange),(648,"修改后 · 精确网格遮挡",green)]:
            d.rounded_rectangle((x-2,110,x+VPW+2,520),radius=10,fill=panel,outline=(56,77,92),width=1)
            d.text((x+10,116),label,font=head,fill=color)
            canvas.paste(image,(x,153))
        d=ImageDraw.Draw(canvas)
        prev=anchors[i-1]["visibility"] if i else None
        vis=a["visibility"];color=colors[vis];blocked=vis=="occluded"
        if i and prev!=vis:
            event={"occluded":"进入遮挡 · 不推断隐蔽运动","visible":"遮挡解除 · 恢复可见观测"}.get(vis,"可见性状态改变")
            last_event=i
        if a.get("position"):
            x,y=(a["position"][0]*VPW,a["position"][1]*VPH+153)
            mark(d,24+x,y,orange);mark(d,648+x,y,color,blocked)
        co=a.get("mesh_samples",{})
        d.rounded_rectangle((24,530,632,630),radius=10,fill=panel)
        d.text((42,544),"投影点仍存在" if a.get("position") else "投影点出画",font=head,fill=orange)
        d.text((42,585),"无深度证据，不能判断人物是否被挡。",font=body,fill=muted)
        d.rounded_rectangle((648,530,1256,630),radius=10,fill=panel)
        status={"visible":"可见 · 实体网格样本","occluded":"遮挡 · 被墙柱挡住","unknown":"不明 · 无可核验网格","out_of_frame":"出画 · 无投影点"}[vis]
        d.text((666,544),status,font=head,fill=color)
        d.text((666,581),f"可见 {co.get('visible',0)}  /  遮挡 {co.get('occluded',0)}  /  不明 {co.get('unknown',0)}",font=body,fill=ink)
        d.text((26,644),f"原生渲染  {i/fps:04.2f}s  |  帧 {i+1:02d}/{frames:02d}",font=small,fill=muted)
        if i-last_event<=8:d.text((654,642),event,font=small,fill=color)
        tx0,tx1,ty=26,1254,683
        for k,b in enumerate(anchors):
            d.rectangle((tx0+(tx1-tx0)*k/frames,ty,tx0+(tx1-tx0)*(k+1)/frames+1,ty+10),fill=colors[b["visibility"]])
        cursor=tx0+(tx1-tx0)*i/frames
        d.line((cursor,ty-5,cursor,ty+16),fill=ink,width=3)
        encode.stdin.write(canvas.tobytes())
    encode.stdin.close()
    if decode.wait()!=0 or encode.wait()!=0:raise RuntimeError("video processing failed")
finally:
    if decode.poll() is None:decode.kill()
    if encode.poll() is None:encode.kill()
