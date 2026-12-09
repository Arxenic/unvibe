"""Original soundtrack for the Unvibe film, synthesized with numpy (no samples, no licences).
Usage: python -I score.py out.wav
Cues are timed to film.html's timeline."""
import sys, wave
import numpy as np

SR = 48000
DUR = 30.0
N = int(SR * DUR)
rng = np.random.default_rng(7)
L = np.zeros(N); R = np.zeros(N)

def t_(d): return np.arange(int(d * SR)) / SR
def place(sig, at, gain=1.0, pan=0.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if i >= N or j <= i: return
    s = sig[: j - i] * gain
    L[i:j] += s * np.sqrt((1 - pan) / 2) * 1.414
    R[i:j] += s * np.sqrt((1 + pan) / 2) * 1.414
def env(n, a, r):  # attack/release in seconds over n samples
    e = np.ones(n); na, nr = int(a * SR), int(r * SR)
    if na: e[:na] = np.linspace(0, 1, na)
    if nr: e[-nr:] *= np.linspace(1, 0, nr)
    return e
def lp(x, cut):  # one-pole low-pass, cut may be array
    a = np.exp(-2 * np.pi * np.broadcast_to(cut, x.shape) / SR)
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)):
        acc = (1 - a[i]) * x[i] + a[i] * acc; y[i] = acc
    return y
def lp_fast(x, cut):  # constant-cutoff low-pass via FFT
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X / np.sqrt(1 + (f / cut) ** 4), len(x))
def hp_fast(x, cut):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    return np.fft.irfft(X * (f / cut) ** 2 / np.sqrt(1 + (f / cut) ** 4), len(x))
def note(m): return 440 * 2 ** ((m - 69) / 12)

# ---------- pad (detuned saws, low-passed) ----------
def pad(freqs, d, cut=1200, a=0.8, r=1.2):
    tt = t_(d); s = np.zeros_like(tt)
    for f in freqs:
        for det in (-0.12, 0.0, 0.11):
            ph = rng.random()
            s += 2 * (((f * (1 + det / 100 * 2)) * tt + ph) % 1) - 1
    s = lp_fast(s / (len(freqs) * 3), cut)
    return s * env(len(s), a, r)

# ---------- sub drone for the cold open ----------
tt = t_(6.2)
drone = (np.sin(2 * np.pi * note(33) * tt) * .55 + np.sin(2 * np.pi * note(45) * tt + np.sin(2 * np.pi * .2 * tt)) * .25)
drone *= env(len(tt), 1.2, .5) * (0.5 + 0.5 * np.clip(tt / 5, 0, 1))
place(drone, 0, .35)
place(pad([note(57), note(60), note(64)], 6.2, cut=500, a=2.0, r=.6), 0, .22)

# ---------- keystrokes ----------
def click(bright=1.0):
    n = int(.03 * SR); x = rng.standard_normal(n) * np.exp(-np.arange(n) / (SR * .004))
    x = hp_fast(np.pad(x, (0, 256)), 1800 * bright)[:n]
    body = np.sin(2 * np.pi * (180 + 60 * rng.random()) * np.arange(n) / SR) * np.exp(-np.arange(n) / (SR * .006)) * .5
    return (x + body) * .6
def typing(a, b, rate, gain):
    t = a
    while t < b:
        place(click(0.8 + .5 * rng.random()), t, gain * (.6 + .4 * rng.random()), pan=rng.uniform(-.3, .3))
        t += (1 / rate) * rng.uniform(.55, 1.45)
typing(0.1, 3.2, 22, .16)      # AI writing code fast
typing(9.2, 12.8, 9, .22)      # you typing
typing(18.4, 19.9, 9, .22)     # filling a gap
typing(20.5, 21.5, 12, .18)    # own words

# ---------- whoosh / riser / impact ----------
def whoosh(d=.6, up=True):
    n = int(d * SR); x = rng.standard_normal(n)
    sweep = np.linspace(300, 5000, n) if up else np.linspace(5000, 300, n)
    y = lp(x, sweep)
    e = np.sin(np.linspace(0, np.pi, n)) ** 2
    return y * e * .9
def riser(d):
    n = int(d * SR); tt = np.arange(n) / SR
    noise = lp(rng.standard_normal(n), np.linspace(200, 9000, n) ** 1.0) * .6
    tone = np.sin(2 * np.pi * np.cumsum(np.linspace(110, 880, n)) / SR) * .25
    return (noise + tone) * (tt / d) ** 2.2
def impact(big=1.0):
    n = int(3.5 * SR); tt = np.arange(n) / SR
    f = 30 + 90 * np.exp(-tt * 18)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 1.6)
    hit = lp_fast(rng.standard_normal(n) * np.exp(-tt * 9), 2500) * .5
    return (sub * 1.0 + hit) * big
def ding(m, d=1.2):
    tt = t_(d); s = sum(np.sin(2 * np.pi * note(m) * k * tt) / k ** 1.6 for k in (1, 2, 3, 4.2))
    return s * np.exp(-tt * 3.2) * env(len(tt), .004, .05) * .5

place(whoosh(.5), 0.78, .25, -.4)        # "Your AI built the app."
place(whoosh(.5, False), 3.15, .2, .4)   # "Can you explain…"
place(riser(2.6), 3.4, .32)
place(impact(1.0), 6.0, .9)              # logo
for at, pan in ((8.45, -.5), (12.85, .5), (16.45, -.5), (20.05, .5), (23.45, -.5), (24.95, .5)):
    place(whoosh(.45), at, .2, pan)
place(whoosh(.3, False), 17.88, .25)     # shuffle gaps
place(ding(69, .8), 21.62, .22)          # score 4 (low)
place(ding(76) + ding(81) * .7, 22.55, .3)  # score 7 (up)
place(riser(1.5), 25.05, .28)
place(impact(.8), 26.55, .75)            # end card

# ---------- groove from the logo hit to the end card ----------
BPM = 120; beat = 60 / BPM
def kick():
    tt = t_(.45); f = 45 + 110 * np.exp(-tt * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 7)
def hat():
    n = int(.06 * SR); return hp_fast(rng.standard_normal(n + 256), 7000)[:n] * np.exp(-np.arange(n) / (SR * .012))
def pluck(m, d=.35):
    tt = t_(d); s = 2 * ((note(m) * tt) % 1) - 1
    return lp_fast(s, 2200) * np.exp(-tt * 9) * .5
chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]]   # Am F C G
start, stop = 6.5, 26.5
k = 0; t = start
while t < stop - 1e-6:
    bar = int((t - start) / (beat * 4)); ch = chords[bar % 4]
    inten = min(1, (t - start) / 8)
    if k % 4 == 0:
        place(pad([note(x) for x in ch] + [note(ch[0] - 12)], beat * 4 + .3, cut=900 + 900 * inten, a=.15, r=.4), t, .16)
        place(np.sin(2 * np.pi * note(ch[0] - 24) * t_(beat * 4)) * env(int(beat * 4 * SR), .02, .3), t, .22)
    if t > 8.6: place(kick(), t, .45 * (.7 + .3 * inten))
    if t > 9.0: place(hat(), t + beat / 2, .12, .3)
    if t > 13.0:
        for s16 in range(4):
            m = ch[(k * 4 + s16) % 3] + 12 * (1 + (s16 == 3))
            place(pluck(m), t + s16 * beat / 4, .07 * inten, pan=(-.4 if s16 % 2 else .4))
    k += 1; t = start + k * beat
# end pad
place(pad([note(57), note(64), note(69), note(72)], 3.6, cut=1600, a=.05, r=2.6), 26.55, .2)

# ---------- simple stereo reverb ----------
ir_n = int(2.2 * SR)
def ir(seed):
    r = np.random.default_rng(seed).standard_normal(ir_n) * np.exp(-np.arange(ir_n) / (SR * .55))
    return lp_fast(r, 5000) / 40
def conv(x, h):
    n = len(x) + len(h); m = 1 << (n - 1).bit_length()
    return np.fft.irfft(np.fft.rfft(x, m) * np.fft.rfft(h, m), m)[:len(x)]
L2 = L + conv(L, ir(1)) * .35; R2 = R + conv(R, ir(2)) * .35

# master: fade, soft clip, normalize
fade = np.ones(N); fn = int(.8 * SR); fade[-fn:] = np.linspace(1, 0, fn)
st = np.stack([L2, R2], 1) * fade[:, None]
st = np.tanh(st / np.max(np.abs(st)) * 1.4) / np.tanh(1.4) * .89
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((st * 32767).astype('<i2').tobytes())
print('wrote', sys.argv[1])
