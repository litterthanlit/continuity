"""Original 120 BPM cue. The glass resonator is played dry, cut, then re-pitched."""
import numpy as np
from scipy.signal import butter,sosfilt
from scipy.io.wavfile import write
from pathlib import Path
out=Path(__file__).resolve().parents[1]/'assets'
r=48000
rng=np.random.default_rng(42)
pi=np.pi
beat=np.zeros((r*21,2)); fx=beat.copy()
def time(d):return np.arange(int(d*r))/r
def hit(part,s,x,pan=0):
 i=round(s*r); n=min(len(x),len(part)-i)
 if n>0:part[i:i+n]+=x[:n,None]*np.sqrt([1-pan,1+pan])
def noise(t,f=7000,kind='highpass'):
 return sosfilt(butter(2,f,btype=kind,fs=r,output='sos'),rng.normal(size=t.size))
def hz(note):return 440*2**((note-69)/12)
def note(s,n,amp=.27,dec=.27,pan=0):
 t=time(1.7);w=2*pi*hz(n)*t
 x=sum(a*np.sin(w*f+.54*np.exp(-t*48)*np.sin(w*2))*np.exp(-t/(dec*d)) for a,f,d in [(1,1,1),(.29,2.01,.52),(.18,3.98,.32),(.11,6.32,.15)])
 x+=noise(t,2400,'lowpass')*np.exp(-150*t)*.46
 x*=np.minimum(1,t*900)*amp
 hit(fx,s,x,pan)
 for i in range(1,5):hit(fx,s+.375*i,x*.24**i,(-1)**i*.58)
def kick(s,amp=1):
 t=time(.62)
 x=np.sin(2*pi*(49*t+2.55*(1-np.exp(-43*t))+.24*(1-np.exp(-330*t))))
 hit(beat,s,amp*.74*np.tanh(1.6*x)*np.exp(-9*t))
 hit(fx,s,noise(t,1200)*np.exp(-300*t)*.1)
def snare(s,amp=1):
 t=time(.3)
 x=noise(t,1450)*np.exp(-21*t)*.95+np.sin(2*pi*192*t)*np.exp(-34*t)
 for o in [0,.013,.024]:hit(beat,s+o,.19*amp*x,rng.uniform(-.24,.24))
def hat(s,a=.095,dec=50):
 t=time(.35);hit(beat,s,a*noise(t,8200)*np.exp(-t*dec),rng.uniform(-.6,.6))
def bass(s,n,d):
 t=time(d);w=2*pi*t*hz(n); env=np.minimum(1,t*30)*np.minimum(1,(d-t)*35)
 hit(beat,s,.35*env*np.tanh(1.25*np.sin(w)+.35*np.sin(2*w)+.16*np.sin(3*w))*np.exp(-1.4*t))
def chord(s,ns,d,a):
 t=time(d)
 for i,n in enumerate(ns):
  w=2*pi*hz(n)*t
  x=(np.sin(w+.3*np.sin(2*w))+np.sin(w*1.004))*np.minimum(t*7,1)*np.minimum(1,(d-t)*2)*np.exp(-t*.7)
  hit(beat,s,a*x,(i%3-1)*.52)
def swipe(s,d=.45):
 t=time(d)
 for pan in [-.8,.8]:
  x=noise(t,2700,"lowpass")*.14*np.sin(pi*(t/d)**3)**2
  hit(fx,s-d,x,pan)
def click(s):
 t=time(.06);hit(fx,s,(noise(t,3000,"lowpass")*.38+.21*np.sin(2*pi*780*t))*np.exp(-100*t))
motif=[74,81,78,76]
for i,n in enumerate(motif):note(.13+i*.38,n,.29,.17,-.35+.2*i)
for s in [2,3,4,4.75,8,9,10,11,12,13,14,15,16,17,17.5,18.5]:kick(s)
for s in [2.5,3.5,4.5,8.5,9.5,10.5,11.5,12.5,13.5,14.5,15.5,16.5,17]:snare(s,.75)
for s in np.arange(2.25,4.9,.25):hat(s,.065)
for s in np.arange(8.25,17.45,.25):
 hat(s,.105 if s%1==.25 else .064,24 if s%1==.75 else 62)
 if s>11.8:hat(s+.133,.044)
for s in [2,5,8,10,14,17.5]:swipe(s)
for s in [5,8,8.5,9,9.5,14.5,15,15.5]:click(s)
for i,n in enumerate(motif):
 note(5.5+.5*i,n,.36,.19,i*.24-.36)
 note(8+.5*i,n-12,.3,.085,0)
for j in range(2):
 for i,n in enumerate([62,69,66,74,71,64,69,78,62,69,66,74,81,78,76,69]):
  if i+j*16<30:note(10+4*j+i*.25,n+([0,0,-2,-2][i//4] if j else 0),[.25,.13,.2,.17][i%4],.103 if i%2 else .19,(-1)**i*.23)
for s,n,d in [(2,38,1.5),(3.75,33,1.25),(8,35,1),(9,33,.75),(10,38,2),(12,35,2),(14,31,2),(16,33,1.45),(17.5,38,2.6)]:
 chord(s,[n+24,n+31,n+38,n+40 if n != 35 else n+39],d+.25,.055)
 if s in [10,12,14]:
  for dt,nt,length in [(0,0,.62),(.75,12,.19),(1,0,.35),(1.5,7,.16),(1.75,12,.2)]:bass(s+dt,n+nt,length)
 else:bass(s,n,d)
for j,n in enumerate([62,69,76,78]):note(17.5+j*.167,n,.26,.45,j*.2-.3)
note(19,86,.18,.38)
for name,track in [('pulse',beat),('glass',fx)]:
 # A small reflective room
 for delay,g,pan in [(0.043,.08,0),(0.081,.065,1),(.119,.05,0),(.173,.045,1),(.243,.024,0)]:
  i=round(r*delay);track[i:,pan]+=track[:-i,1-pan]*g
 track[-r:]*=np.linspace(1,0,r)[:,None]
 write(out/(name+'.wav'),r,(np.tanh(track)*29000).astype('int16'))
