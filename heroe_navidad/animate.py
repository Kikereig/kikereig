"""Anima el cartel 'Héroe – Más Fiesta en Navidad' (9:16) a partir de sus capas,
sincronizado a 120 BPM con la música de music.py.

Uso: python animate.py <carpeta_capas> <musica.wav> <salida.mp4>
"""
import math
import subprocess
import sys
from multiprocessing import Pool

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

W, H = 1080, 1920
FPS = 30
DUR = 17.0
BEAT = 0.5
BAR = 2.0

LAYERS = {}


def load(folder):
    def rgba(name):
        return Image.open(f"{folder}/{name}").convert("RGBA")

    LAYERS["fondo"] = rgba("01_Fondo.png")
    LAYERS["chica2"] = rgba("02_Chica_2_detras.png")
    LAYERS["chica1"] = rgba("03_Chica_1_delante.png")
    LAYERS["logo"] = rgba("04_Logo.png")
    texto = rgba("05_Texto.png")
    split = 388  # "EN NAVIDAD" por encima, "MÁS FIESTA" por debajo
    a = np.array(texto)
    top, bot = a.copy(), a.copy()
    top[split:, :, 3] = 0
    bot[:split, :, 3] = 0
    LAYERS["navidad"] = Image.fromarray(top)
    LAYERS["fiesta"] = Image.fromarray(bot)
    LAYERS["tabla"] = rgba("06_Tabla.png")
    LAYERS["tabla_np"] = np.array(LAYERS["tabla"])


# ---------------- easing ----------------
def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def prog(t, t0, t1):
    return clamp((t - t0) / (t1 - t0))


def ease_out_cubic(x):
    return 1 - (1 - x) ** 3


def ease_out_back(x, k=1.70158):
    x -= 1
    return 1 + (k + 1) * x ** 3 + k * x ** 2


def ease_out_bounce(x):
    n, d = 7.5625, 2.75
    if x < 1 / d:
        return n * x * x
    if x < 2 / d:
        x -= 1.5 / d
        return n * x * x + 0.75
    if x < 2.5 / d:
        x -= 2.25 / d
        return n * x * x + 0.9375
    x -= 2.625 / d
    return n * x * x + 0.984375


def ease_out_elastic(x):
    if x in (0, 1):
        return x
    return 2 ** (-10 * x) * math.sin((x * 10 - 0.75) * (2 * math.pi / 3)) + 1


def beat_pulse(t, start=0.0, decay=9.0):
    if t < start:
        return 0.0
    return math.exp(-((t - start) % BEAT) * decay)


def bar_hit(t, decay=10.0):
    return math.exp(-(t % BAR) * decay)


# ---------------- transform ----------------
def place(canvas, img, pivot, dx=0.0, dy=0.0, scale=1.0, rot_deg=0.0, alpha=1.0):
    """Composita img (tamaño lienzo) escalada/rotada respecto a pivot y trasladada."""
    if alpha <= 0.002 or scale <= 0.001:
        return
    px, py = pivot
    r = math.radians(rot_deg)
    c, s = math.cos(r), math.sin(r)
    # salida p -> origen q = R^-1((p - pivot - d)/scale) + pivot
    a = c / scale
    b = s / scale
    d_ = -s / scale
    e = c / scale
    ox, oy = px + dx, py + dy
    cc = -a * ox - b * oy + px
    f = -d_ * ox - e * oy + py
    layer = img.transform((W, H), Image.AFFINE, (a, b, cc, d_, e, f), resample=Image.BICUBIC)
    if alpha < 1:
        al = layer.getchannel("A").point(lambda v: int(v * alpha))
        layer.putalpha(al)
    canvas.alpha_composite(layer)


# ---------------- nieve / confeti ----------------
rng = np.random.default_rng(3)
N_FLAKES = 70
FLAKES = np.stack([
    rng.uniform(0, W, N_FLAKES),          # x0
    rng.uniform(0, H, N_FLAKES),          # y0
    rng.uniform(60, 170, N_FLAKES),       # velocidad px/s
    rng.uniform(3, 9, N_FLAKES),          # radio
    rng.uniform(0, 2 * math.pi, N_FLAKES),  # fase
    rng.integers(0, 3, N_FLAKES),         # color
], 1)
FLAKE_COLORS = [(255, 255, 255, 235), (255, 255, 255, 200), (230, 0, 110, 230)]


def draw_flakes(canvas, t, amount):
    if amount <= 0:
        return
    over = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dr = ImageDraw.Draw(over)
    for x0, y0, v, rad, ph, col in FLAKES:
        y = (y0 + v * t) % (H + 40) - 20
        x = x0 + 25 * math.sin(t * 1.3 + ph)
        rr = rad * (1 + 0.25 * beat_pulse(t, 0, 7))
        c = FLAKE_COLORS[int(col)]
        c = (*c[:3], int(c[3] * amount))
        dr.ellipse([x - rr, y - rr, x + rr, y + rr], fill=c)
    canvas.alpha_composite(over)


# ---------------- frame ----------------
def render(i):
    t = i / FPS
    canvas = Image.new("RGBA", (W, H), (255, 255, 255, 255))

    # sacudida de cámara al impacto de "MÁS FIESTA" (t=2.0) y al cambio de sección (t=8.0)
    shake = 0.0
    for t_hit, amp in ((2.0, 18), (8.0, 10)):
        if t_hit <= t < t_hit + 0.45:
            shake = max(shake, amp * (1 - (t - t_hit) / 0.45))
    sx = shake * math.sin(t * 97)
    sy = shake * math.cos(t * 83)

    # Fondo: zoom de entrada + Ken Burns + latido
    p = ease_out_cubic(prog(t, 0, 2.2))
    bg_scale = 1.28 - 0.22 * p + 0.035 * (t / DUR) + 0.008 * beat_pulse(t, 2.0) + 0.02 * bar_hit(t) * (t > 8)
    place(canvas, LAYERS["fondo"], (W / 2, H * 0.45), sx, sy + 40 * (1 - p), bg_scale)

    draw_flakes(canvas, t, 0.85 * prog(t, 0.6, 1.8))

    # Chica de detrás (izquierda)
    p = prog(t, 0.25, 1.25)
    if p > 0:
        e = ease_out_back(p)
        sway = 2.2 * math.sin(2 * math.pi * t / (2 * BEAT)) * prog(t, 1.2, 2.0)
        bounce = 0.018 * beat_pulse(t, 2.0)
        place(canvas, LAYERS["chica2"], (280, 1348),
              -260 * (1 - e) + sx * 0.9, 60 * (1 - e) + sy * 0.9 - 10 * bounce * 40,
              (0.85 + 0.15 * e) * (1 + bounce), sway - 8 * (1 - e), alpha=min(1, p * 2))

    # Chica de delante (derecha) — headbang en contrafase
    p = prog(t, 0.45, 1.45)
    if p > 0:
        e = ease_out_back(p)
        sway = -2.6 * math.sin(2 * math.pi * t / (2 * BEAT) + 0.6) * prog(t, 1.4, 2.2)
        bounce = 0.022 * beat_pulse(t, 2.0, 8)
        place(canvas, LAYERS["chica1"], (650, 1638),
              180 * (1 - e) + sx, 320 * (1 - e) + sy,
              (0.88 + 0.12 * e) * (1 + bounce), sway + 6 * (1 - e), alpha=min(1, p * 2))

    # Tabla de fechas: sube desde abajo y se revela de arriba a abajo
    p = prog(t, 3.0, 3.8)
    if p > 0:
        e = ease_out_cubic(p)
        reveal = prog(t, 3.25, 4.6)
        img = LAYERS["tabla"]
        if reveal < 1:
            a = LAYERS["tabla_np"].copy()
            y_line = int(1053 + (1741 - 1053 + 40) * ease_out_cubic(reveal))
            a[y_line:, :, 3] = 0
            img = Image.fromarray(a)
        place(canvas, img, (W / 2, 1400), sx * 0.5, 700 * (1 - e) + sy * 0.5, 1.0, -3 * (1 - e))

    # Logo: cae rebotando y late suave
    p = prog(t, 0.9, 1.7)
    if p > 0:
        e = ease_out_bounce(p)
        pulse = 0.03 * beat_pulse(t, 2.0, 7)
        place(canvas, LAYERS["logo"], (537, 187), sx, -340 * (1 - e) + sy, 1 + pulse)

    # "EN NAVIDAD": entra girando desde la izquierda
    p = prog(t, 1.45, 1.95)
    if p > 0:
        e = ease_out_back(p, 2.2)
        wob = 1.5 * math.sin(2 * math.pi * t / (4 * BEAT)) * prog(t, 2.5, 3.5)
        place(canvas, LAYERS["navidad"], (540, 325),
              -900 * (1 - e) + sx, sy, 1 + 0.03 * beat_pulse(t, 2.0, 7), -25 * (1 - e) + wob)

    # "MÁS FIESTA": portazo a t=2.0 + latido en cada beat + glitch RGB en cada compás
    p = prog(t, 1.85, 2.1)
    if p > 0:
        e = ease_out_cubic(p)
        settle = ease_out_elastic(prog(t, 2.1, 2.8))
        scale = 2.6 - 1.6 * e
        if t >= 2.1:
            scale = 1 + 0.08 * (1 - settle)
        scale *= 1 + 0.045 * beat_pulse(t, 2.0, 8)
        rot = 6 * (1 - e) + 1.2 * math.sin(2 * math.pi * t / (4 * BEAT)) * prog(t, 3, 4)
        fiesta_canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        place(fiesta_canvas, LAYERS["fiesta"], (540, 490), sx, sy, scale, rot, alpha=min(1, p * 3))
        g = bar_hit(t, 14) if t >= 4.0 else 0.0
        if g > 0.08:
            # aberración cromática: copia magenta y cian desplazadas detrás del texto
            off = int(16 * g)
            alpha = fiesta_canvas.getchannel("A")
            for col, d in (((235, 0, 120), -off), ((0, 210, 230), off)):
                ghost = Image.new("RGBA", (W, H), (*col, 0))
                ghost.putalpha(alpha.point(lambda v: int(v * 0.85 * g)))
                canvas.alpha_composite(ghost, (d, 0) if d >= 0 else (0, 0),
                                       (0, 0) if d >= 0 else (-d, 0))
        canvas.alpha_composite(fiesta_canvas)

    # Destello blanco inicial y en el impacto
    flash = max(1 - prog(t, 0, 0.45), 0.55 * (1 - prog(t, 2.0, 2.3)) if t >= 2.0 else 0)
    if flash > 0:
        canvas.alpha_composite(Image.new("RGBA", (W, H), (255, 255, 255, int(255 * flash))))

    return canvas.convert("RGB").tobytes()


def init(folder):
    load(folder)


def main():
    folder, wav, out = sys.argv[1:4]
    n_frames = int(DUR * FPS)
    cmd = [
        "ffmpeg", "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
        "-i", wav,
        "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
        "-profile:v", "high", "-movflags", "+faststart",
        "-c:a", "aac", "-b:a", "256k", "-shortest", out,
    ]
    ff = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    with Pool(initializer=init, initargs=(folder,)) as pool:
        for k, frame in enumerate(pool.imap(render, range(n_frames), chunksize=4)):
            ff.stdin.write(frame)
            if k % 60 == 0:
                print(f"frame {k}/{n_frames}", flush=True)
    ff.stdin.close()
    ff.wait()
    print("ok", out)


if __name__ == "__main__":
    main()
