"""Pista original de indie synth-pop psicodélico (estilo MGMT) sintetizada desde cero.
120 BPM, Re mayor, 8 compases = 16 s. Uso: python music.py salida.wav
"""
import sys
import wave
import numpy as np

SR = 44100
BPM = 120
BEAT = 60 / BPM
BAR = 4 * BEAT
N_BARS = 8
DUR = N_BARS * BAR + 1.0  # cola de reverb/delay
N = int(SR * DUR)
rng = np.random.default_rng(7)


def midi(n):
    return 440.0 * 2 ** ((n - 69) / 12)


def onepole_lp(x, cutoff):
    """Lowpass de un polo; cutoff puede ser escalar o array."""
    cutoff = np.broadcast_to(cutoff, x.shape)
    a = 1 - np.exp(-2 * np.pi * cutoff / SR)
    y = np.empty_like(x)
    s = 0.0
    for i in range(len(x)):
        s += a[i] * (x[i] - s)
        y[i] = s
    return y


def saw(freq, t, phase=0.0):
    return 2 * ((freq * t + phase) % 1.0) - 1


def place(buf, sig, start):
    i = int(start * SR)
    j = min(len(buf), i + len(sig))
    if i < len(buf):
        buf[i:j] += sig[: j - i]


def env_adsr(n, a=0.005, d=0.1, s=0.6, r=0.1, hold=None):
    hold = n / SR if hold is None else hold
    t = np.arange(n) / SR
    e = np.where(t < a, t / a, s + (1 - s) * np.exp(-(t - a) / d))
    rel = np.clip((t - hold) / r, 0, 1)
    return e * (1 - rel)


# ---------------- Drums ----------------
def kick():
    n = int(0.45 * SR)
    t = np.arange(n) / SR
    f = 45 + 110 * np.exp(-t * 28)
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-t * 7)
    s += 0.3 * rng.standard_normal(n) * np.exp(-t * 300)
    return np.tanh(1.8 * s)


def snare():
    n = int(0.35 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = noise - onepole_lp(noise, 1500)  # paso alto
    s = 0.7 * noise * np.exp(-t * 16) + 0.5 * np.sin(2 * np.pi * 190 * t) * np.exp(-t * 25)
    return s


def hat(open_=False):
    n = int((0.25 if open_ else 0.06) * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = noise - onepole_lp(noise, 7000)
    return noise * np.exp(-t * (14 if open_ else 70))


def clap():
    n = int(0.3 * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    noise = noise - onepole_lp(noise, 1000)
    e = np.zeros(n)
    for k, off in enumerate([0, 0.011, 0.022]):
        e += np.where(t >= off, np.exp(-(t - off) * (60 if k < 2 else 13)), 0)
    return noise * e * 0.6


drums = np.zeros(N)
sidechain = np.ones(N)
K, S, H, HO, CL = kick(), snare(), hat(), hat(True), clap()
for bar in range(N_BARS):
    b0 = bar * BAR
    for beat in range(4):
        t0 = b0 + beat * BEAT
        place(drums, 0.95 * K, t0)
        # ducking "pumping" del pad/bajo con cada bombo (muy MGMT/french-touch)
        i = int(t0 * SR)
        L = int(0.3 * SR)
        j = min(N, i + L)
        sidechain[i:j] = np.minimum(sidechain[i:j], 1 - 0.65 * np.exp(-np.arange(j - i) / SR * 9))
        if bar >= 2 and beat in (1, 3):
            place(drums, 0.55 * S, t0)
            place(drums, 0.35 * CL, t0)
        if bar >= 1:
            place(drums, 0.18 * H, t0)
            place(drums, 0.22 * HO, t0 + BEAT / 2)
            if bar >= 2:
                place(drums, 0.1 * H, t0 + BEAT * 0.25)
                place(drums, 0.1 * H, t0 + BEAT * 0.75)
    if bar == 3:  # redoble al final del compás 4
        for k in range(4):
            place(drums, (0.25 + 0.1 * k) * S, b0 + 3 * BEAT + k * BEAT / 4)

# ---------------- Armonía ----------------
# D - Bm - G - A  (I - vi - IV - V), un compás cada uno, dos vueltas
D4 = 62
chords = [
    [62, 66, 69, 74],  # D
    [59, 62, 66, 71],  # Bm
    [55, 59, 62, 67],  # G
    [57, 61, 64, 69],  # A
] * 2
roots = [38, 35, 31, 33] * 2

t_all = np.arange(N) / SR
wobble = 1 + 0.004 * np.sin(2 * np.pi * 0.35 * t_all)  # deriva de cinta psicodélica

pad = np.zeros(N)
for bar, ch in enumerate(chords):
    n = int(BAR * SR) + int(0.4 * SR)
    t = np.arange(n) / SR
    s = np.zeros(n)
    for note in ch:
        f = midi(note)
        for det in (-0.12, 0.0, 0.11):
            s += saw(f * 2 ** (det / 12), t, rng.random())
    s *= env_adsr(n, a=0.08, d=0.6, s=0.7, r=0.35, hold=BAR)
    place(pad, s / 12, bar * BAR)
cut = 900 + 1400 * (0.5 + 0.5 * np.sin(2 * np.pi * t_all / (BAR * 2)))
pad = onepole_lp(onepole_lp(pad, cut), cut) * sidechain

bass = np.zeros(N)
for bar, r in enumerate(roots):
    for e in range(8):  # corcheas con octava en contratiempo
        note = r + (12 if e % 2 else 0)
        n = int(BEAT / 2 * SR)
        t = np.arange(n) / SR
        f = midi(note)
        s = 0.6 * saw(f, t) + 0.5 * np.sign(np.sin(2 * np.pi * f * t))
        s *= env_adsr(n, a=0.003, d=0.12, s=0.5, r=0.03, hold=BEAT / 2 - 0.03)
        place(bass, s, bar * BAR + e * BEAT / 2)
bass = onepole_lp(onepole_lp(bass, 600), 900) * (0.5 + 0.5 * sidechain)

# Arpegio brillante tipo "toy synth"
arp = np.zeros(N)
for bar, ch in enumerate(chords):
    pattern = [ch[0], ch[1], ch[2], ch[3], ch[2] + 12, ch[3], ch[1] + 12, ch[2]]
    for k in range(16):
        note = pattern[k % 8] + 12
        n = int(BEAT / 4 * SR)
        t = np.arange(n) / SR
        f = midi(note)
        s = np.sin(2 * np.pi * f * t + 1.5 * np.sin(2 * np.pi * f * 2 * t) * np.exp(-t * 20))
        s *= np.exp(-t * 18)
        place(arp, s, bar * BAR + k * BEAT / 4)
arp *= np.clip((t_all - 0.0) / 2.0, 0, 1)

# Melodía principal (original) — sintetizador "lead" con vibrato y portamento
# (nota midi, inicio en negras, duración en negras)
phrase_a = [
    (74, 0, 1.5), (76, 1.5, 0.5), (78, 2, 1), (76, 3, 1),
    (74, 4, 1), (71, 5, 1), (69, 6, 2),
    (67, 8, 1.5), (69, 9.5, 0.5), (71, 10, 1), (74, 11, 1),
    (73, 12, 1.5), (71, 13.5, 0.5), (69, 14, 2),
]
phrase_b = [
    (78, 0, 1.5), (81, 1.5, 0.5), (78, 2, 1), (76, 3, 1),
    (74, 4, 1.5), (76, 5.5, 0.5), (78, 6, 2),
    (79, 8, 1), (78, 9, 1), (76, 10, 1), (74, 11, 1),
    (76, 12, 1.5), (73, 13.5, 0.5), (74, 14, 2),
]
lead = np.zeros(N)
# compases 1-2 intro, 3-4 media frase A, 5-8 frase B
melody = [(n, 8 + s, d) for n, s, d in phrase_a if s < 8] + [(n, 16 + s, d) for n, s, d in phrase_b]
for note, s_beat, d_beat in melody:
    if s_beat >= N_BARS * 4:
        continue
    n = int((d_beat * BEAT + 0.15) * SR)
    t = np.arange(n) / SR
    f = midi(note) * (1 + 0.006 * np.sin(2 * np.pi * 5.5 * t) * np.clip(t / 0.25, 0, 1))
    ph = np.cumsum(f) / SR
    s = 0.55 * (2 * (ph % 1) - 1) + 0.45 * (2 * ((ph * 1.003 + 0.3) % 1) - 1)
    s += 0.3 * np.sign(np.sin(2 * np.pi * ph * 0.5))
    s *= env_adsr(n, a=0.02, d=0.3, s=0.75, r=0.12, hold=d_beat * BEAT)
    place(lead, s, s_beat * BEAT)
lead = onepole_lp(onepole_lp(lead, 2600), 3200)


def delay(x, time, fb, mix):
    d = int(time * SR)
    y = x.copy()
    for k in range(1, 6):
        g = mix * fb ** (k - 1)
        y[d * k:] += g * x[: len(x) - d * k]
    return y


lead = delay(lead, BEAT * 0.75, 0.45, 0.35)
arp = delay(arp, BEAT * 0.75, 0.4, 0.3)

# ---------------- Mezcla estéreo ----------------
pan_l = 0.5 + 0.5 * np.sin(2 * np.pi * t_all * 0.25)
L = 0.85 * drums + 0.75 * bass + 0.55 * pad * 1.1 + 0.16 * arp * pan_l + 0.32 * lead
R = 0.85 * drums + 0.75 * bass + 0.55 * pad * 0.9 + 0.16 * arp * (1 - pan_l) + 0.32 * lead
# ligero chorus en el pad (desfase estéreo)
d = int(0.012 * SR)
R[d:] += 0.15 * pad[:-d]
mix = np.stack([L, R], 1) * wobble[:, None]
mix = np.tanh(1.3 * mix) / np.tanh(1.3)
mix /= np.max(np.abs(mix)) / 0.92
fade = np.clip((DUR - t_all) / 1.0, 0, 1) ** 1.5
fade *= np.clip(t_all / 0.02, 0, 1)
mix *= fade[:, None]

out = sys.argv[1] if len(sys.argv) > 1 else "musica.wav"
with wave.open(out, "wb") as w:
    w.setnchannels(2)
    w.setsampwidth(2)
    w.setframerate(SR)
    w.writeframes((mix * 32767).astype(np.int16).tobytes())
print("ok", out, DUR)
