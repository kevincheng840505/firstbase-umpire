#!/usr/bin/env python3
"""Paint the ground texture (grass, dirt, chalk) into assets/textures/field.webp.

The game used to draw this on a 2048 px canvas at start-up (60k speckles, 1600 gradients), which blocked the first
paint. This is the same drawing, step for step. Needs numpy + Pillow; only re-run it to change the field --
build.py just embeds the finished image.
"""
import pathlib
import numpy as np
from PIL import Image

S, X0, Z0, W = 2048, -70.0, -30.0, 140.0
K = S / W                                    # pixels per metre
rng = np.random.default_rng(1)
zz, xx = np.mgrid[0:S, 0:S].astype(np.float32)
xx = X0 + (xx + 0.5) / K; zz = Z0 + (zz + 0.5) / K      # each pixel's centre, in metres
img = np.empty((S, S, 3), np.float32)
hexc = lambda h: np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], np.float32)


def over(color, alpha, at=(slice(None), slice(None))):
    img[at] += (np.asarray(color, np.float32) - img[at]) * alpha[..., None]


cover = lambda sd: np.clip(0.5 - sd * K, 0, 1)           # signed distance (m) -> antialiased coverage
disc = lambda x, z, r: cover(np.hypot(xx - x, zz - z) - r)


def poly(pts):                                            # convex polygon
    cx, cz = np.mean(pts, axis=0); sd = np.full((S, S), -1e9, np.float32)
    for (ax, az), (bx, bz) in zip(pts, pts[1:] + pts[:1]):
        n = np.array([bz - az, ax - bx]); n /= np.hypot(*n)
        if n @ (cx - ax, cz - az) > 0: n = -n
        sd = np.maximum(sd, (xx - ax) * n[0] + (zz - az) * n[1])
    return cover(sd)


def line(a, b, w):                                        # butt-ended stroke
    a, b = np.array(a, float), np.array(b, float); L = np.hypot(*(b - a)); t = (b - a) / L
    u = (xx - a[0]) * t[0] + (zz - a[1]) * t[1]; v = -(xx - a[0]) * t[1] + (zz - a[1]) * t[0]
    return np.clip(w * K, 0, 1) * cover(np.abs(v) - w / 2) * cover(np.maximum(-u, u - L))


def blob(x, z, r, color, a0, fade_to_black=True, mask=None):   # radial gradient, color at a0 -> transparent black
    i0, i1 = max(0, int((z - r - Z0) * K)), min(S, int((z + r - Z0) * K) + 2)
    j0, j1 = max(0, int((x - r - X0) * K)), min(S, int((x + r - X0) * K) + 2)
    if i0 >= i1 or j0 >= j1: return
    at = (slice(i0, i1), slice(j0, j1))
    f = 1 - np.clip(np.hypot(xx[at] - x, zz[at] - z) / r, 0, 1)
    a = a0 * f if mask is None else a0 * f * mask[at]
    c = np.asarray(color, np.float32) * (f[..., None] if fade_to_black else 1)
    over(c, a, at)


# grass, mowed in soft-edged stripes both ways (45 degrees)
img[:] = hexc('#41762f')
for coord, color, a0, edge in (((xx + zz) / 2 ** .5, (120, 170, 80), 0.13, 0.15), ((zz - xx) / 2 ** .5, (20, 50, 10), 0.08, 0.2)):
    i = np.floor(coord / 6); f = coord / 6 - i
    over(color, a0 * np.clip(np.minimum(f, 1 - f) / edge, 0, 1) * (i % 2 == 1))
for _ in range(900):                                      # uneven turf
    x, z, r = X0 + rng.random() * W, Z0 + rng.random() * W, rng.uniform(1.5, 5)
    if rng.random() < 0.5: blob(x, z, r, (25, 45, 15), 0.12)
    else: blob(x, z, r, (150, 170, 90), 0.08)
DIRT = hexc('#a8693f')
wedge = poly([(0, -1.8), (62, 60.2), (-62, 60.2)])
over(DIRT, wedge * disc(0, 18.4, 29))                     # dirt arc
s = 0.925                                                 # infield grass
over(hexc('#438534'), poly([(x * s, 19.4 + (z - 19.4) * s) for x, z in ((0, 0), (19.4, 19.4), (0, 38.8), (-19.4, 19.4))]))
BAGS = [(0, 0), (19.4, 19.4), (0, 38.8), (-19.4, 19.4)]
for x, z, r in ((0, 0, 3.96), (0, 18.4, 2.74), (19.4, 19.4, 2.9), (0, 38.8, 2.9), (-19.4, 19.4, 2.9)):
    over(DIRT, disc(x, z, r))                             # cutouts
for _ in range(700):                                      # raked dirt
    x, z, r = rng.uniform(-30, 30), rng.uniform(-4, 48), rng.uniform(0.6, 2.5)
    if rng.random() < 0.55: blob(x, z, r, (90, 45, 20), 0.10, mask=wedge)
    else: blob(x, z, r, (225, 170, 120), 0.08, mask=wedge)
for a, b in zip(BAGS, BAGS[1:] + BAGS[:1]): over((80, 40, 18), 0.10 * line(a, b, 0.9))   # worn base paths
for x, z in BAGS + [(0, 18.4)]: blob(x, z, 2.2, (70, 35, 15), 0.16, fade_to_black=False)
for _ in range(60000):                                    # speckle: 0.12 m squares
    x, z, w = rng.random() * S, rng.random() * S, 0.12 * K
    j, i = int(x), int(z)
    cx = np.clip(np.minimum(x + w, np.arange(j, j + 3) + 1) - np.maximum(x, np.arange(j, j + 3)), 0, 1)[:S - j]
    cz = np.clip(np.minimum(z + w, np.arange(i, i + 3) + 1) - np.maximum(z, np.arange(i, i + 3)), 0, 1)[:S - i]
    white = rng.random() < 0.5
    over((255,) * 3 if white else (0,) * 3, np.outer(cz, cx) * (0.05 if white else 0.06), (slice(i, i + 3), slice(j, j + 3)))
# chalk: foul lines, batter's boxes, running lane
CHALK = hexc('#f4f2ea')
h = 0.5 ** 0.5
strokes = [((0, 0), (70, 70), 0.09), ((0, 0), (-70, 70), 0.09)]
for bx in (-1.97, 0.75):
    x0, x1, z0, z1, e = bx, bx + 1.22, -0.6, 1.23, 0.038
    strokes += [((x0 - e, z0), (x1 + e, z0), 0.076), ((x0 - e, z1), (x1 + e, z1), 0.076), ((x0, z0 - e), (x0, z1 + e), 0.076), ((x1, z0 - e), (x1, z1 + e), 0.076)]
o = np.array([-h, -h]) * 0.91; first = np.array([-19.4, 19.4]); half = first / 2; run = np.array([-h, h])
strokes += [(half + o, first + o + run * 0.045, 0.09), (first + o, first, 0.09)]
mask = np.zeros((S, S), np.float32)
for a, b, w in strokes: mask = np.maximum(mask, line(a, b, w))
over(CHALK, mask)

out = pathlib.Path(__file__).resolve().parent.parent / 'assets/textures/field.webp'
out.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray(np.clip(img + 0.5, 0, 255).astype(np.uint8)).save(out, quality=93, method=6)
print('wrote', out.name, out.stat().st_size // 1024, 'KB')
