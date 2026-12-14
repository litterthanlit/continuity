"""Generate Tempo's original two stems with Python, NumPy and SciPy."""
from pathlib import Path
import numpy as np
from scipy.io.wavfile import write
from scipy.signal import butter, sosfilt

out = Path(__file__).resolve().parents[1] / 'assets'
rate = 48000
rng = np.random.default_rng(23)
music = np.zeros((11*rate, 2))
fx = music.copy()
tau = np.pi*2

def place(track, at, sample, pan=0):
    first = round(rate*at)
    n = min(len(track)-first,len(sample))
    track[first:first+n] += sample[:n,None]*np.sqrt([1-pan,1+pan])

def key(at, pitch, amp, pan):
    t = np.arange(6000)/rate
    attack = sosfilt(butter(2, 2200, 'high', fs=rate, output='sos'), rng.normal(0,.35,len(t)))
    hit = attack*np.exp(-t*540)
    for k,a,d in [(1,.4,110),(3.1,.19,220),(6.92,.1,340)]:
        hit += a*np.exp(-t*d)*np.sin(tau*t*pitch*k)
    place(fx,at,amp*hit,pan)

def tone(at,freq,amp,decay,pan=0):
    t = np.arange(rate*3)/rate
    env = (1-np.exp(-t*120))*np.exp(-decay*t)
    wave = sum(a*np.sin(tau*t*freq*k) for a,k in [(1,1),(.26,2),(.12,3.01),(.052,6.99)])
    place(music,at,amp*wave*env,pan)

for i in range(25):
    key(.2+(i+1)/15, 485+rng.uniform(-18,18), .7 if i%5==4 else .37, (i-12)/32)
for i in range(9):
    key(2.5+i, 315 if i else 172, .36 if i else .85, -.16)
for at,pitch in [(0,73.42),(2.5,73.42),(4,110),(5,146.83),(6,98),(7.5,73.42),(8,110)]:
    tone(at,pitch,.26,2.4)
for at,pitch in [(1.87,880),(2.5,587.33),(4.5,440),(5,659.26),(5.25,880),(6,493.88),(7,440),(8,293.66),(8.5,440),(8.75,659.26),(9,880)]:
    tone(at,pitch,.058,2.5,.23)
    tone(at+.1875,pitch,.014,3,-.48)
for track,name in [(music,'notes'),(fx,'ratchet')]:
    track[-12000:] *= np.linspace(1,0,12000)[:,None]
    write(out/(name+'.wav'),rate,(track*30000).clip(-32767,32767).astype('int16'))
