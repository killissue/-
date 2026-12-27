from pathlib import Path
import sys, random, math, json, hashlib, subprocess, io
from PIL import Image, ImageDraw, ImageFilter
import numpy as np
P=Path(__file__).resolve().parent; root=P.parents[2]; sys.path.insert(0,str(root/'integrations/paper-render-relations'))
from relations import Layer, PaperRelations
tape=json.loads((P.parent/'compiled-event-tape.json').read_text())
assert tape['track_sha256']==hashlib.sha256((P.parent/'event-track.json').read_bytes()).hexdigest(), "stale compiled event tape"
track=json.loads((P.parent/'event-track.json').read_text())
W,H=track['width'],track['height']; FPS=tape['fps']; N=tape['frames']
def event(key):return tape['events'][key]['frame']
spec=json.loads((P/'specs.json').read_text()); cards={x['id']:Image.open(P/'baked'/(x['id']+'.png')).convert('RGBA') for x in spec}
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def smoother(t):t=max(0,min(1,t));return t*t*(3-2*t)
def interp(f,rows):
    if f<=rows[0][0]:return rows[0][1]
    for (a,x),(b,y) in zip(rows,rows[1:]):
        if f<=b:return x+(y-x)*smoother((f-a)/(b-a))
    return rows[-1][1]
def xyinterp(f,rows):return tuple(interp(f,[(i,pt[k]) for i,pt in rows]) for k in (0,1))
def card(key,xy,scale=1,anchors=None):
    im=cards[key]
    if scale!=1:im=im.resize((round(im.width*scale),round(im.height*scale)),Image.Resampling.LANCZOS)
    return Layer(im,tuple(round(v) for v in xy),{k:tuple(v*scale for v in q) for k,q in (anchors or {}).items()})
def world(layer,anchor):return tuple(a+b for a,b in zip(layer.xy,layer.anchors[anchor]))
# Native bake assets are used as individual cards, never textured as a full image.
# Vector anatomy uses rotated paper limbs with named anchors after local transform.
def limb(name,start,end,startlocal,endlocal,thickness=1):
    im=cards[name]; dist=math.dist(start,end); dx=end[0]-start[0];dy=end[1]-start[1];angle=math.atan2(dx,dy)
    sy=dist/(endlocal[1]-startlocal[1]); sx=thickness
    def project(pt):
        a=(pt[0]-startlocal[0])*sx;b=(pt[1]-startlocal[1])*sy
        return (start[0]+math.cos(angle)*a+math.sin(angle)*b,start[1]-math.sin(angle)*a+math.cos(angle)*b)
    # Local x/y projection: endpoint x anchor may differ, both asset pairs align vertically.
    corners=[project((x,y)) for x in (0,im.width) for y in (0,im.height)]
    left=math.floor(min(c[0] for c in corners));top=math.floor(min(c[1] for c in corners));right=math.ceil(max(c[0] for c in corners));bottom=math.ceil(max(c[1] for c in corners))
    a=math.cos(angle)/sx;b=-math.sin(angle)/sx;d=math.sin(angle)/sy;e=math.cos(angle)/sy
    c=startlocal[0]+a*(left-start[0])+b*(top-start[1]);g=startlocal[1]+d*(left-start[0])+e*(top-start[1])
    q=im.transform((max(1,right-left),max(1,bottom-top)),Image.Transform.AFFINE,(a,b,c,d,e,g),resample=Image.Resampling.BICUBIC)
    return Layer(q,(left,top),{'grip':(end[0]-left,end[1]-top)})
def glow(radius,strength):
    # local radial light, not post-process/fullscreen texture
    r=max(2,int(radius));yy,xx=np.ogrid[-r:r+1,-r:r+1];z=np.sqrt(xx*xx+yy*yy)/r
    alpha=(np.maximum(0,1-z)**2*150*strength).clip(0,255).astype('uint8')
    pix=np.empty((2*r+1,2*r+1,4),dtype=np.uint8);pix[:,:,:3]=(255,198,73);pix[:,:,3]=alpha
    return Image.fromarray(pix,'RGBA')
r=random.Random(38)
# quiet paper-sky color grad, clean and no paper-texture mask
sky=Image.new('RGBA',(W,H));d=ImageDraw.Draw(sky)
for y in range(H):
    t=min(1,y/H);d.line((0,y,W,y),fill=(round(20+20*t),round(36+34*t),round(60+31*t),255))
for i in range(80):
    x=r.randint(8,W-8);y=r.randint(7,330);rr=r.choices([1,2,3],[7,3,1])[0];d.ellipse((x-rr,y-rr,x+rr,y+rr),fill=(177,190,176,r.randint(80,220)))
sky.alpha_composite(cards['moon'],(1000,55))
sky.alpha_composite(cards['distant-hills'],(0,222))
sky.alpha_composite(cards['meadow'],(0,375))
sky.alpha_composite(cards['trail'],(240,382))
for i in range(22):
    x=r.randint(5,1245);y=r.randint(380,570);s=r.uniform(.17,.45);q=card(r.choice(['tuft1','tuft2','tuft3']),[x,y],s);sky.alpha_composite(q.image,q.xy)
# selected foreground cutouts; frame-stable spatial placement, visible in wide and close.
foreground=[('tuft2',(-10,590),1.15),('reed',(103,518),.96),('tuft3',(1120,575),1),('tuft2',(1198,590),1.15),('tuft1',(10,646),.8),('stone',(1000,650),.8),('tuft1',(920,635),.67),('stone',(188,672),.7),('reed',(1210,485),.8)]
fg=Image.new('RGBA',(W,H))
for key,pt,s in foreground:
    q=card(key,pt,s);fg.alpha_composite(q.image,q.xy)
# Explicit frozen relation card contract. Jar-to-hand in every frame; lid-to-mouth while closed;
# trapped firefly stays jar-local, escaped fly takes authored world trajectory.
relations=[
 dict(id='jar-grip',kind='bound_to',scope=dict(start_frame=0,end_frame=N),**{'from':'jar','to':'arm-far'},anchors=dict(child='grip',parent='grip',max_error_px=1)),
 dict(id='lid-closed-start',kind='bound_to',scope=dict(start_frame=0,end_frame=event('open-first')),**{'from':'lid','to':'jar'},anchors=dict(child='center',parent='mouth',max_error_px=1)),
 dict(id='lid-closed-after-catch',kind='bound_to',scope=dict(start_frame=event('close-and-dim'),end_frame=event('open-for-release')),**{'from':'lid','to':'jar'},anchors=dict(child='center',parent='mouth',max_error_px=1)),
 dict(id='fly-in-jar',kind='bound_to',scope=dict(start_frame=event('capture'),end_frame=event('release')),**{'from':'fly','to':'jar'},anchors=dict(child='center',parent='center',max_error_px=1)),
 dict(id='hand-front-jar',kind='occludes',scope=dict(start_frame=0,end_frame=N),**{'from':'arm-front','to':'jar'}),
 dict(id='glow-source',kind='bound_to',scope=dict(start_frame=0,end_frame=N),**{'from':'halo','to':'fly'},anchors=dict(child='center',parent='center',max_error_px=1)),
]
contract=dict(schema='director-render-relations/v1',scene_id='paper-benchmark',digest=hashlib.sha256(json.dumps(relations,sort_keys=True).encode()).hexdigest(),frames=N,fps=FPS,relations=relations)
(P/'relations.json').write_text(json.dumps(contract,ensure_ascii=False,indent=2))
engine=PaperRelations(contract)
# Child's body moves forward along path, legs step in opposition; phase stops for jar handling.
def actor(f,state=None):
    x=interp(f,[(0,280),(16,280),(84,585),(251,585),(360,910)]);baseY=interp(f,[(0,607),(84,590),(251,590),(360,470)])
    walk=interp(f,[(0,0),(13,1),(78,1),(87,0),(251,0),(262,1),(360,1)])
    phase=f*.25;bob=abs(math.sin(phase))*5*walk
    y=baseY-297-bob
    pose=('sad' if state['child-mood']=='sad' else 'smile' if state['child-mood']=='happy' else 'wonder') if state else ('wonder' if f<165 else 'sad' if f<216 else 'smile')
    body=card('child-'+pose,(x-65,y),1,{'shoulder':(91,133),'other':(41,137),'hip1':(52,209),'hip2':(96,209),'eyes':(88,76)})
    pFar=world(body,'hip1');pNear=world(body,'hip2')
    l1=limb('leg',pFar,(pFar[0]-5+math.sin(phase)*23*walk,baseY-6-max(0,math.cos(phase))*13*walk),(20,3),(20,87),.87)
    l2=limb('leg',pNear,(pNear[0]+5-math.sin(phase)*23*walk,baseY-6-max(0,-math.cos(phase))*13*walk),(20,3),(20,87),.92)
    shoulder=world(body,'shoulder');other=world(body,'other')
    # Jar hand lifts from waist toward firefly then lowers after release.
    dx=interp(f,[(0,10),(70,8),(91,33),(122,44),(145,32),(194,32),(221,37),(251,9)])
    dy=interp(f,[(0,85),(72,85),(107,37),(128,16),(155,48),(194,48),(220,35),(251,85)])
    grip=(shoulder[0]+dx,shoulder[1]+dy)
    arm_far=limb('arm',shoulder,grip,(17,6),(17,89),1)
    jar=card('jar',(grip[0]-22,grip[1]-91),1,{'grip':(22,91),'center':(43,59),'mouth':(43,19)})
    jmouth=world(jar,'mouth');jcenter=world(jar,'center')
    # Front reaching hand lifts lid; palm returns to the jar side when watching.
    lift=(57*state["lid-opening"]) if state else interp(f,[(0,0),(91,0),(108,52),(122,52),(136,0),(188,0),(208,57),(235,57),(251,0)])
    touch=interp(f,[(0,0),(75,0),(94,1),(147,1),(166,.15),(187,.15),(198,1),(240,1),(252,0)])
    handrest=(other[0]-6+math.sin(phase)*12*walk,other[1]+81)
    lidpos=handrest if state and state["child-action"]=="walk" else (jmouth[0]-16*(lift/57),jmouth[1]-lift)
    hand_target=(lidpos[0]-13,lidpos[1]+2) if lift>0 else (jmouth[0]-18,jmouth[1]+8)
    reach=(handrest[0]+(hand_target[0]-handrest[0])*touch,handrest[1]+(hand_target[1]-handrest[1])*touch)
    arm_front=limb('arm',other,reach,(17,6),(17,89),1)
    lid=card('lid',(lidpos[0]-28,lidpos[1]-9),1,{'center':(28,9)})
    return x,baseY,body,l1,l2,arm_far,arm_front,jar,lid,jcenter
# Capture and release use end-point trajectories exactly continuous at authored frame boundaries.
_,_,_,_,_,_,_,jar128,_,capture=actor(128)
_,_,_,_,_,_,_,jar220,_,release=actor(220)
def fly_xy(f):
    if 128<=f<220:return actor(f)[-1]
    if f<128:return xyinterp(f,[(0,(470,315)),(34,(514,345)),(68,(640,318)),(85,(682,323)),(106,(capture[0]+25,capture[1]-95)),(128,capture)])
    return xyinterp(f,[(220,release),(228,(release[0]+8,release[1]-77)),(248,(755,295)),(272,(853,369)),(302,(990,423)),(359,(1155,418))])
def position_camera(f):
    # very gentle push in first shot, cut closer at 84, settle, wide at 252.
    if f<84:return (0,0,W,H)
    if f<252:
        x=585; y=interp(f,[(84,433),(167,435),(220,420),(251,422)])
        width=810;height=width*H/W
        return tuple(round(v) for v in (x-width/2,y-height/2,x+width/2,y+height/2))
    return (0,0,W,H)
def fly_layer(pt,strength,sc=1):
    im=card('firefly',(pt[0]-21*sc,pt[1]-13*sc),sc,{'center':(21,13)})
    if strength<.99:im.image.putalpha(im.image.getchannel('A').point(lambda x:round(x*(.45+.55*strength))))
    return im
def make_frame(gf):
    sample=tape['samples'][gf];state=sample['state'];f=sample['routeFrames']['paper']
    x,baseY,body,l1,l2,arm_far,arm_front,jar,lid,jcenter=actor(f,state);pt=jcenter if state['fly-container']=='jar' else fly_xy(f)
    intensity=state['fly-brightness']
    pulse=intensity*(.9+.1*math.sin(f*.34))
    fly=fly_layer(pt,intensity,.85)
    haloim=glow(40+28*pulse,pulse);halo=Layer(haloim, (round(pt[0]-haloim.width/2),round(pt[1]-haloim.height/2)),{'center':(haloim.width//2,haloim.height//2)})
    # Local paper contact shadow under child, not an exported full-frame overlay.
    shadow=Image.new('RGBA',(152,38));ImageDraw.Draw(shadow).ellipse((5,8,145,33),fill=(8,25,31,120));shadow=shadow.filter(ImageFilter.GaussianBlur(5))
    layers={'shadow':Layer(shadow,(int(x-76),int(baseY-24))), 'leg-far':l1,'leg-near':l2,'body':body,'arm-far':arm_far,'jar':jar,'halo':halo,'fly':fly,'lid':lid,'arm-front':arm_front}
    # In final shot other glowing paper insects materialize progressively along the path.
    if f>=252:
        for k,(px,py) in enumerate([(812,406),(930,378),(1014,454),(1098,390),(1164,458),(1199,368)]):
            a=state["swarm-presence"]*smoother((f-(253+k*7))/22)
            if a<=0:continue
            p=(px+13*math.sin(f*.12+k),py+12*math.sin(f*.09+k*1.7));g=glow(45,a*(.8+.2*math.sin(f*.18+k)));layers['glow'+str(k)]=Layer(g,(round(p[0]-g.width/2),round(p[1]-g.height/2)))
            layers['firefly'+str(k)]=fly_layer(p,a,.45)
    scene=sky.copy()
    engine.draw(scene,gf,layers)
    scene.alpha_composite(fg)
    cam=position_camera(f)
    if cam!=(0,0,W,H):scene=scene.crop(cam).resize((W,H),Image.Resampling.LANCZOS)
    return scene.convert('RGB')
# Direct pipe to FFmpeg, no giant frame file. Exact authored frame clock.
(P/'frames').mkdir(exist_ok=True)
out=P/'paper-collage.mp4'
cmd=['ffmpeg','-y','-v','error','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','-','-an','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart',str(out)]
proc=subprocess.Popen(cmd,stdin=subprocess.PIPE);shots={18,73,116,147,182,215,238,280,341}
unique=set()
for f in range(N):
    im=make_frame(f);raw=im.tobytes();unique.add(hashlib.sha256(raw).hexdigest());proc.stdin.write(raw)
    if f in shots:im.save(P/'frames'/f'frame-{f:03}.png')
    if f%60==0:print('frame',f,flush=True)
proc.stdin.close()
if proc.wait():raise RuntimeError('ffmpeg failed')
evidence=engine.evidence()
(P/'anchor-evidence.json').write_text(json.dumps(evidence,indent=2))
assert len(engine.frames)==N and all(not c['failed_frames'] for c in evidence['checks']),evidence
info=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames','-show_streams','-show_format','-of','json',str(out)]))
v=info['streams'][0];assert len(info['streams'])==1 and v['codec_type']=='video' and (int(v['nb_read_frames']),v['width'],v['height'],v['r_frame_rate'])==(360,1280,720,'24/1') and abs(float(v['duration'])-15)<.001
subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(out),'-f','null','-'],check=True)
manifest=json.loads((P/'baked/manifest.json').read_text())
ev={'title':'把光还给夜晚','route':'2D cut-paper card bake','event_track_sha256':tape['track_sha256'],'release_frame':event('release'),'video':out.name,'video_sha256':sha(out),'frames':360,'unique_authored_frames':len(unique),'duration':15,'size':[1280,720],'fps':24,'silent':True,'decodeVerified':True,'codec':v['codec_name'],'source':{'story_sha256':sha(P/'story.json'),'render_sha256':sha(P/'render_story.py'),'relations_sha256':sha(P/'relations.json'),'bake_manifest_sha256':sha(P/'baked/manifest.json'),'native_baker_sha256':sha(root/'integrations/paper-bake/bake.mjs'),'legacy_print_fx_sha256':manifest['legacyPrintFxSha256']},'card_count':len(manifest['cards']),'relation_checks':evidence['checks'],'limitations':'2D authored limbs and plane anchors, no skeletal IK or actual physics; local light aura not path tracing. Original historical algorithm with compatible noise shim; story-specific specs/path substitution only; offscreen artifact not Forma UI runtime.'}
(P/'evidence.json').write_text(json.dumps(ev,ensure_ascii=False,indent=2))
print('PASS',ev,flush=True)
