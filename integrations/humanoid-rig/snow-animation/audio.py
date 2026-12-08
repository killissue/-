import numpy as np
from scipy.signal import butter,sosfilt
import wave
f,T=48000,15
t=np.arange(f*T)/f
rng=np.random.default_rng(705)
v=sosfilt(butter(2,[102,1200],btype='bandpass',fs=f,output='sos'),rng.normal(0,1,len(t)))
u=sosfilt(butter(2,[200,1600],btype='bandpass',fs=f,output='sos'),rng.normal(0,1,len(t)))
x=np.vstack([v*(.018+.008*np.sin(2*np.pi*.26*t)),(.87*v+.24*u)*(.017+.009*np.sin(.8+2*np.pi*.22*t))]).T
def note(sec,m,amp,dec,pan=0):
  i=int(sec*f); q=np.arange(min(5*f,len(x)-i))/f; hz=440*2**((m-69)/12); phase=2*np.pi*hz*q
  sig=(np.sin(phase)+.17*np.sin(2.003*phase)*np.exp(-q*2.7)+.08*np.sin(3.015*phase)*np.exp(-q*5.2))
  sig*=amp*(1-np.exp(-q*30))*np.exp(-q/dec)
  x[i:i+len(q),:]+=sig[:,None]*np.array([np.sqrt((1-pan)/2),np.sqrt((1+pan)/2)])
for sec,ns in [(.75,[48,55,62]),(3.4,[52,59,64]),(6.3,[45,57,64]),(9.3,[53,60,67]),(12.05,[48,55,64])]:
 for j,m in enumerate(ns):note(sec+j*.22,m,.058 if j==0 else .047,1.33,(-1)**j*.28)
for sec,key in [(1.39,72),(2.15,74),(2.86,76),(4.25,79),(5.2,76),(5.95,74),(6.97,72),(7.67,76),(9.17,77),(10.12,76),(10.81,72),(12.76,71),(13.60,72)]:note(sec,key,.044,.73,.2)
for sec,m,pan in [(8.28,84,-.15),(8.325,91,.35),(9.43,88,.19)]:note(sec,m,.070 if m==84 else .033,.63,pan)
x*=np.clip(t/.6,0,1)[:,None]*np.clip((15-t)/.85,0,1)[:,None]
with wave.open('block-audio.wav','wb') as o:
 o.setparams((2,2,f,0,'NONE','not compressed'));o.writeframes(np.int16(np.clip(x*2.5,-.95,.95)*32767).tobytes())
