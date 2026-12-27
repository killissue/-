"""Original non-musical machine/footstep effects; timed from the shared event file.
No external audio, voices, or soundtrack. 48k PCM stereo output.
"""
import json, sys, wave, numpy as np
from pathlib import Path
track=json.loads(Path(__file__).with_name("event-track.json").read_text())
fps=track["fps"]; duration=sum(x["frames"] for x in track["shots"])/fps
events={e["id"]:e["frame"]/fps for e in track["events"]}
sr=48000; N=round(duration*sr); a=np.zeros(N); rng=np.random.default_rng(12027)
def low_noise(n,window):
    v=rng.normal(0,1,n+window-1)
    return np.convolve(v,np.ones(window)/window,mode="valid")*np.sqrt(window)
def add(t,amount,d,kind):
    n=int(sr*d); x=np.arange(n)/sr
    if kind=="step":
        y=(.7*np.sin(2*np.pi*(90*x-23*x*x))+.2*low_noise(n,12))*np.exp(-x*40)
    elif kind=="tap":
        y=(.40*np.sin(2*np.pi*125*x)+.29*np.sin(2*np.pi*625*x)+.27*low_noise(n,4))*np.exp(-x*48)
    elif kind=="crank":
        y=(.22*np.sin(2*np.pi*190*x)+.55*low_noise(n,5))*np.exp(-x*30)
    elif kind=="lift":
        y=(.20*np.sin(2*np.pi*55*x)+.10*np.sin(2*np.pi*112*x)+.22*low_noise(n,80))*np.sin(np.pi*np.minimum(1,x/d))**.8
    elif kind=="power":
        y=(.30*low_noise(n,6)+.18*np.sin(2*np.pi*80*x))*np.exp(-x*7)
    else: y=low_noise(n,16)*np.exp(-x*18)
    y*=np.minimum(1,x/.004)*np.minimum(1,(d-x)/.018)
    i=round(t*sr); j=min(N,i+n)
    if j>i:a[i:j]+=amount*y[:j-i]
for start,end in [("approach","look"),("walk-to-crank","first-crank"),("cross","insert")]:
    for t in np.arange(events[start]+.15,events[end]-.08,.30):add(t,.12,.13,"step")
add(events["push"]+.2,.30,.32,"tap")
add(events["push"]+.8,.21,.2,"tap")
add(events["recoil"]+.13,.11,.15,"step")
for start,end in [("first-crank","first-fail"),("second-crank","lift"),("lift","latch")]:
    for t in np.arange(events[start]+.12,events[end]-.06,.25):add(t,.13,.13,"crank")
add(events["lift"],.29,events["latch"]-events["lift"],"lift")
add(events["latch"],.38,.22,"tap")
add(events["power"],.23,.24,"tap");add(events["power"]+.06,.22,.55,"power")
# Very quiet continuous air texture (not a harmonic or musical bed).
air=low_noise(N,120); a+=.006*air*np.minimum(1,np.arange(N)/sr)*np.minimum(1,(N-np.arange(N))/sr)
a=np.clip(a,-.83,.83)
stereo=np.stack([a,a],axis=1); out=Path(sys.argv[1]);out.parent.mkdir(parents=True,exist_ok=True)
with wave.open(str(out),"wb") as f:
    f.setnchannels(2);f.setsampwidth(2);f.setframerate(sr);f.writeframes((stereo*32767).astype("<i2").tobytes())
print(f"{duration:.3f}s; peak={abs(a).max():.3f}; original non-musical foley")
