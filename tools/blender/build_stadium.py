"""The ballpark: field outline, stands, dugouts, suites, scoreboard, floodlights and the city behind, as ONE mesh with ONE texture atlas,
lit once by Cycles and stored in the vertex colours (rgb = light / LIGHT_SCALE, alpha = 1 where a surface glows by itself).

Authored in game space (metres, home plate at the origin, centre field +Z, first base +X). Writes, into assets/models and assets/textures:
  ballpark.glb        meshes "ballpark" (stands), "net" and "ground" (the field up to the wall; u = metres from the wall)
  ballpark.webp       2048 atlas
  seats.bytes         one record per occupied seat: int16 x, y, z (cm), uint8 person, uint8 light, int16 facing (degrees), uint8 zone, uint8 random;
                      zone 0 lower deck, 1 upper deck, 2 outfield, 3 dugout; zone 9 is not a seat but a bank of floodlights

    python tools/blender/build_stadium.py [output folder]      (pip install bpy numpy pillow scipy; about a minute)
"""
import json
import math
import os
import struct
import sys

import bpy
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = sys.argv[1] if len(sys.argv) > 1 else None
OUT_M = OUT or os.path.join(ROOT, 'assets', 'models'); OUT_T = OUT or os.path.join(ROOT, 'assets', 'textures')
TMP = os.path.join(ROOT, 'build'); os.makedirs(TMP, exist_ok=True)
FONT = os.environ.get('CJK_FONT', '/usr/share/fonts/opentype/noto/NotoSansCJK-Black.ttc')
A = 2048; LIGHT_SCALE = 2.0
rng = np.random.default_rng(5)

# ------------------------------------------------------------------------------------------------ atlas
R = {   # name: x, y, w, h in pixels
    'seats': (0, 0, 512, 240), 'concrete': (520, 0, 248, 240), 'stairs': (776, 0, 120, 240), 'pad': (904, 0, 240, 240), 'padlow': (1152, 0, 240, 240),
    'windows': (1400, 0, 640, 240), 'ribbon': (0, 250, 2048, 60), 'suite': (0, 320, 1024, 200), 'dugout': (1032, 320, 1008, 200),
    'score': (0, 530, 1024, 512), 'tunnel': (1032, 530, 240, 240), 'steel': (1280, 530, 240, 240), 'roof': (1528, 530, 240, 240), 'lamps': (1776, 530, 264, 240),
    'yellow': (1032, 780, 60, 60), 'white': (1100, 780, 60, 60), 'dark': (1168, 780, 60, 60), 'green': (1236, 780, 60, 60), 'trees': (1304, 780, 736, 256),
    'ads': (0, 1050, 2048, 990)}
ADS = [('SAFE or OUT', '#f4f1e8', '#8f1d24'), ('一壘審挑戰', '#14202b', '#f0b429'), ('CLOSE CALL', '#ffffff', '#17324f'), ('盯緊壘包', '#f4f1e8', '#1d1f24'),
       ('眼明手快', '#7a1a20', '#ece7da'), ('THE BAG NEVER LIES', '#ffffff', '#20573d'), ('聽聲辨位', '#ffffff', '#264a86'), ('FIRST BASE UMPIRE', '#17202a', '#d9dde0')]


def font(px): return ImageFont.truetype(FONT, px, index=3) if FONT.endswith('.ttc') else ImageFont.truetype(FONT, px)
def noise(w, h, amp, blur=0):
    n = Image.fromarray(rng.integers(0, 255, (h, w), np.uint8)); n = n.filter(ImageFilter.GaussianBlur(blur)) if blur else n
    a = np.asarray(n, float); a = (a - a.mean()) / (a.std() + 1e-6); return a * amp
def flat(w, h, col, amp=3, blur=0):
    c = np.array([int(col[i:i + 2], 16) for i in (1, 3, 5)], float); a = np.tile(c, (h, w, 1)); a += (noise(w, h, amp, blur) + noise(w, h, amp, 6))[..., None]
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
def fit_text(d, box, s, col, scale=0.8):
    x, y, w, h = box; px = int(h * 0.86)
    while px > 6 and d.textbbox((0, 0), s, font=font(px))[2] > w * scale: px -= 2
    f = font(px); b = d.textbbox((0, 0), s, font=f); d.text((x + (w - b[2] - b[0]) / 2, y + (h - b[3] - b[1]) / 2), s, font=f, fill=col)


def seat_tile():
    """Four folding seats seen from the front, rendered."""
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    def mat(n, c, r):
        m = bpy.data.materials.new(n); m.use_nodes = True; p = m.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value = (*c, 1); p.inputs['Roughness'].default_value = r; return m
    seat, iron, conc = mat('s', (0.012, 0.05, 0.035), 0.42), mat('i', (0.03, 0.032, 0.035), 0.5), mat('c', (0.16, 0.16, 0.155), 0.95)
    def box(c, s, m, rot=0, bev=0.02):
        bpy.ops.mesh.primitive_cube_add(size=1, location=c, rotation=(rot, 0, 0)); o = bpy.context.object; o.scale = s; bpy.ops.object.transform_apply(location=False, rotation=False)
        b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 3; o.data.materials.append(m)
    for i in range(-1, 6):
        x = (i + 0.5) * 0.45
        box((x, 0.02, 0.62), (0.40, 0.045, 0.42), seat, 0.16, 0.03); box((x, -0.09, 0.40), (0.38, 0.07, 0.30), seat, 0.42, 0.03); box((x + 0.225, -0.05, 0.36), (0.035, 0.30, 0.04), iron); box((x + 0.225, -0.02, 0.18), (0.035, 0.05, 0.36), iron)
    box((0.9, 0.25, 0.4), (6, 0.1, 1.4), conc); box((0.9, -0.5, -0.05), (6, 1.6, 0.1), conc)
    w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[1].default_value = 1.1; w.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); sc.world = w
    l = bpy.data.lights.new('l', 'SUN'); l.energy = 2.5; l.angle = 0.3; o = bpy.data.objects.new('l', l); o.rotation_euler = (0.8, 0, 0.3); sc.collection.objects.link(o)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 1.8; o = bpy.data.objects.new('c', c); o.location = (0.9, -5, 0.42 + 0.3); o.rotation_euler = (math.pi / 2 - 0.06, 0, 0); sc.collection.objects.link(o); sc.camera = o
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 32; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = 512, 240; sc.view_settings.view_transform = 'Standard'
    sc.render.filepath = os.path.join(TMP, 'seat.png'); bpy.ops.render.render(write_still=True); return Image.open(sc.render.filepath).convert('RGB')


def atlas():
    im = Image.new('RGB', (A, A), '#30343a'); d = ImageDraw.Draw(im)
    def put(n, tile):
        x, y, w, h = R[n]; tile = tile.resize((w, h)); im.paste(tile.resize((w + 8, h + 8)), (x - 4, y - 4)); im.paste(tile, (x, y))     # a rim, so mipmaps do not bleed
    put('seats', seat_tile()); put('concrete', flat(248, 240, '#85857f', 5, 1))
    s = flat(120, 240, '#8d8d87', 5, 1); q = ImageDraw.Draw(s)
    for k in range(8): q.rectangle((0, k * 30, 120, k * 30 + 13), fill='#5d5d59'); q.rectangle((0, k * 30 + 13, 120, k * 30 + 16), fill='#d8b23c')
    put('stairs', s)
    for n, c in (('pad', '#1c4a36'), ('padlow', '#1a4030')):
        t = flat(240, 240, c, 2, 1); a = np.asarray(t, float); g = np.abs(np.linspace(-1, 1, 120)); a *= np.tile(1.08 - 0.30 * g ** 6, 2)[None, :, None]; a *= (1.05 - 0.18 * np.linspace(0, 1, 240))[:, None, None]
        t = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)); q = ImageDraw.Draw(t); [q.line((x, 0, x, 240), fill='#0c2219', width=3) for x in (0, 120, 239)]; put(n, t)
    w = Image.new('RGB', (640, 240), '#141a24'); q = ImageDraw.Draw(w)                       # city windows
    for y in range(6, 236, 12):
        for x in range(4, 636, 9):
            if rng.random() < 0.38: q.rectangle((x, y, x + 5, y + 7), fill=['#e8c98a', '#f3dfb0', '#b9cbe0', '#8a6b3c', '#5b513c'][rng.integers(5)])
    put('windows', w)
    x, y, w_, h_ = R['ribbon']; d.rectangle((x, y - 4, x + w_, y + h_ + 4), fill='#0a1020')
    for k in range(4):
        fit_text(d, (x + k * 512, y, 512, h_), ['SAFE or OUT', '注意一壘', 'MAKE THE CALL', '一壘審挑戰'][k], ['#ffd35a', '#ffffff', '#ff6a5c', '#ffd35a'][k], 0.7)
        d.rectangle((x + k * 512 + 8, y + 6, x + k * 512 + 14, y + h_ - 6), fill='#ff4b3e')
    im.paste(im.crop((x, y, x + w_, y + h_)).filter(ImageFilter.GaussianBlur(0.6)), (x, y))
    s = Image.new('RGB', (1024, 200), '#20242b'); q = ImageDraw.Draw(s)                       # suites: glass fronts with warm rooms behind
    for k in range(8):
        x0 = k * 128; warm = 0.55 + 0.45 * rng.random(); g = np.linspace(1, 0.35, 150)[:, None, None] * np.array([232, 188, 122]) * warm; s.paste(Image.fromarray(np.tile(g, (1, 116, 1)).astype(np.uint8)), (x0 + 6, 26))
        for _ in range(4): hx = x0 + 14 + rng.integers(92); hh = 60 + rng.integers(20); q.ellipse((hx, 176 - hh, hx + 11, 176 - hh + 13), fill='#1c1512'); q.rectangle((hx - 4, 176 - hh + 13, hx + 15, 176), fill='#221a18')
        q.rectangle((x0 + 62, 26, x0 + 65, 176), fill='#15181d'); q.line((x0 + 6, 130, x0 + 122, 130), fill='#9fa8b0', width=2)
    put('suite', s)
    s = flat(1008, 200, '#2b3036', 3, 1); q = ImageDraw.Draw(s)                               # back wall of a dugout: bat racks, helmets, jackets
    q.rectangle((0, 150, 1008, 200), fill='#6a4a30'); q.rectangle((0, 150, 1008, 156), fill='#8b6642')
    for k in range(14):
        x0 = 20 + k * 71; q.rectangle((x0, 24, x0 + 60, 70), fill='#1b1e23'); q.ellipse((x0 + 14, 34, x0 + 46, 66), fill='#8f1d24' if k % 3 else '#24262b')
        for b in range(5): q.rectangle((x0 + 4 + b * 12, 84, x0 + 8 + b * 12, 148), fill=['#c79a5b', '#26221f', '#b3854a'][int(rng.integers(3))])
    put('dugout', s)
    s = Image.new('RGB', (1024, 512), '#070b12'); q = ImageDraw.Draw(s); q.rectangle((8, 8, 1015, 503), outline='#2b3a4a', width=4)
    fit_text(q, (0, 24, 1024, 90), 'SAFE or OUT', '#ffc94a', 0.8); q.line((40, 128, 984, 128), fill='#2b3a4a', width=3)
    for k in range(1, 10): fit_text(q, (300 + (k - 1) * 60, 140, 60, 48), str(k), '#7f93a3', 0.6)
    fit_text(q, (850, 140, 70, 48), 'R', '#ffc94a', 0.6); fit_text(q, (920, 140, 70, 48), 'H', '#7f93a3', 0.6)
    for r_, (nm, sc_, rr, hh) in enumerate((('客隊', '010020010', '4', '9'), ('主隊', '20010100', '4', '8'))):
        yy = 196 + r_ * 74; q.rectangle((40, yy, 984, yy + 64), fill='#0f1822'); fit_text(q, (50, yy, 220, 64), nm, '#ffffff', 0.7)
        for k, c in enumerate(sc_): fit_text(q, (300 + k * 60, yy + 6, 60, 52), c, '#ffffff', 0.7)
        fit_text(q, (850, yy + 6, 70, 52), rr, '#ffc94a', 0.8); fit_text(q, (920, yy + 6, 70, 52), hh, '#ffffff', 0.8)
    for k, (l, c, on) in enumerate((('B', '#39d98a', 2), ('S', '#ffc94a', 1), ('O', '#ff5a4d', 2))):
        fit_text(q, (70 + k * 310, 372, 60, 90), l, '#ffffff', 0.9)
        for j in range(3 if l == 'B' else 2): q.ellipse((140 + k * 310 + j * 56, 394, 184 + k * 310 + j * 56, 438), fill=c if j < on else '#1b2733')
    a = np.asarray(s, float); a[::4] *= 0.8; a[:, ::4] *= 0.8; put('score', Image.fromarray(a.astype(np.uint8)))      # LED grid
    s = Image.new('RGB', (240, 240), '#0c0d0f'); q = ImageDraw.Draw(s); q.rectangle((30, 20, 210, 240), fill='#d9c08a'); q.rectangle((44, 34, 196, 240), fill='#8f7a55'); put('tunnel', s)
    put('steel', flat(240, 240, '#7c858c', 3, 1)); s = flat(240, 240, '#2c3238', 2, 1); q = ImageDraw.Draw(s); [q.line((k, 0, k, 240), fill='#1f2429', width=3) for k in range(0, 240, 24)]; put('roof', s)
    s = Image.new('RGB', (264, 240), '#1a1d21'); q = ImageDraw.Draw(s); [q.ellipse((6 + i * 43, 6 + j * 47, 40 + i * 43, 40 + j * 47), fill='#fffaf0') for i in range(6) for j in range(5)]; put('lamps', s)
    for n, c in (('yellow', '#f0b92c'), ('white', '#e9e7e0'), ('dark', '#15181b'), ('green', '#12281e')): put(n, flat(60, 60, c, 1))
    s = flat(736, 256, '#14261a', 9, 2); put('trees', s)
    x, y, w_, h_ = R['ads']
    for k, (t, fg, bg) in enumerate(ADS):
        cx, cy = (k % 2) * 1024, y + (k // 2) * 246; s = flat(1016, 238, bg, 2, 1); q = ImageDraw.Draw(s); fit_text(q, (0, 10, 1016, 210), t, fg, 0.84); q.rectangle((0, 0, 1015, 237), outline='#101418', width=5); im.paste(s, (cx + 4, cy))
    return im


# ------------------------------------------------------------------------------------------------ geometry
class Mesh:
    def __init__(s): s.P, s.UV, s.G = [], [], []
    def quad(s, pts, uv, face, glow=0.0):
        """pts: 4 corners in order; uv: matching (u, v); face: the direction the surface looks at"""
        p = np.array(pts, float); n = np.cross(p[1] - p[0], p[2] - p[0]) + np.cross(p[2] - p[0], p[3] - p[0]); uv = list(uv)
        if n @ np.asarray(face, float) < 0: p = p[::-1]; uv = uv[::-1]
        s.P.append(p); s.UV.append(uv); s.G.append(glow)
    def box(s, c, size, ax, tex='steel', glow=0.0, skip=()):
        """ax: unit vector (x, z) of the box's length"""
        c = np.array(c, float); l, h, w = np.array(size) / 2; X = np.array([ax[0], 0, ax[1]]) * l; Z = np.array([-ax[1], 0, ax[0]]) * w; Y = np.array([0, h, 0])
        for a, b, n, k in ((X, Y, Z, 'f'), (X, Y, -Z, 'b'), (Z, Y, X, 'r'), (Z, Y, -X, 'l'), (X, Z, Y, 't'), (X, Z, -Y, 'u')):
            if k not in skip: s.quad([c + n - a - b, c + n + a - b, c + n + a + b, c + n - a + b], rect(tex), n, glow)


def rect(n, u0=0.0, u1=1.0, v0=0.0, v1=1.0):
    """atlas corners for a quad given as bottom-left, bottom-right, top-right, top-left (v up)"""
    x, y, w, h = R[n]; U = lambda u: (x + 0.5 + u * (w - 1)) / A; V = lambda v: 1 - (y + h - 0.5 - v * (h - 1)) / A
    return [(U(u0), V(v0)), (U(u1), V(v0)), (U(u1), V(v1)), (U(u0), V(v1))]
def ad(k, u0, u1):
    c = ((k % 2) * 1024 + 4, R['ads'][1] + (k // 2) * 246); U = lambda u: (c[0] + 1 + u * 1014) / A; V = lambda v: 1 - (c[1] + 237 - v * 236) / A
    return [(U(u0), V(0)), (U(u1), V(0)), (U(u1), V(1)), (U(u0), V(1))]


def outline(n=240):
    half = [(0, -18), (9, -16.6), (18.5, -8.5), (31.5, 6.0), (45.5, 26.5), (58.5, 47), (67, 61.5)] + [(r * math.sin(math.radians(a)), r * math.cos(math.radians(a))) for a, r in ((44, 99), (36, 107), (25, 115.5), (12, 120.5), (0, 122))]
    pts = np.array(half + [(-x, z) for x, z in half[-2:0:-1]]); m = len(pts); out = []
    for i in range(m):                                                                        # closed centripetal-ish Catmull-Rom
        a, b, c, e = pts[i - 1], pts[i], pts[(i + 1) % m], pts[(i + 2) % m]
        for t in np.linspace(0, 1, 60, endpoint=False): out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - e) * t * t + (-a + 3 * b - 3 * c + e) * t ** 3))
    q = np.array(out); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(np.r_[q, q[:1]], axis=0), axis=1))]; s = np.linspace(0, L[-1], n, endpoint=False)
    return np.stack([np.interp(s, L, np.r_[q[:, k], q[0, k]]) for k in (0, 1)], 1), L[-1] / n


N = 240; W, SEG = outline(N)
tan = np.roll(W, -1, 0) - np.roll(W, 1, 0); tan /= np.linalg.norm(tan, axis=1, keepdims=True); nor = np.stack([tan[:, 1], -tan[:, 0]], 1); nor *= np.sign((nor * (W - [0, 50])).sum(1))[:, None]
for _ in range(6): nor = (np.roll(nor, 1, 0) + 2 * nor + np.roll(nor, -1, 0)) / 4                 # round the corner at the poles
nor /= np.linalg.norm(nor, axis=1, keepdims=True)
fair = np.array([z > abs(x) - 0.5 for x, z in W])                                               # behind the outfield fence
cf = np.abs(W[:, 0]) < 11
def pt(k, d, h): k %= N; return (W[k, 0] + nor[k, 0] * d, h, W[k, 1] + nor[k, 1] * d)
def inward(k): k %= N; return np.array([-nor[k, 0], 0.0, -nor[k, 1]])
UP = (0, 1, 0)


def build():
    M, net, seats = Mesh(), Mesh(), []
    # --- fence. The outfield part carries the advertising, four segments each
    hw = np.where(fair, 2.7, 1.15); hw = np.convolve(np.r_[hw[-2:], hw, hw[:2]], np.ones(5) / 5, 'valid')
    dug = np.zeros(N, bool)                                                                     # dugouts: a stretch of the side wall
    for k in range(N):
        x, z = (W[k] + W[(k + 1) % N]) / 2; s = (abs(x) + z) / math.sqrt(2)
        if not fair[k] and 9 < s < 26 and z > -8: dug[k] = True
    of = [k for k in range(N) if fair[k] and fair[(k + 1) % N] and not (cf[k] or cf[(k + 1) % N])]
    for k in range(N):
        j = (k + 1) % N; f = inward(k)
        if dug[k]: continue
        M.quad([pt(k, 0, -0.05), pt(j, 0, -0.05), pt(j, 0, hw[j]), pt(k, 0, hw[k])], rect('pad' if fair[k] else 'padlow'), f)
        M.quad([pt(k, 0, hw[k]), pt(j, 0, hw[j]), pt(j, 0.22, hw[j]), pt(k, 0.22, hw[k])], rect('yellow' if fair[k] else 'green'), UP)
        if fair[k]: M.quad([pt(k, -0.01, hw[k] - 0.1), pt(j, -0.01, hw[j] - 0.1), pt(j, -0.01, hw[j]), pt(k, -0.01, hw[k])], rect('yellow'), f)
    runs = [];
    for k in of:
        if runs and runs[-1][-1] == k - 1: runs[-1].append(k)
        else: runs.append([k])
    c = 0
    for run in runs:
        for g in range(2, len(run) - 5, 6):
            for q in range(4):
                k = run[g + q]; j = (k + 1) % N; a, b = (pt(k, -0.03, 0.55), pt(j, -0.03, 0.55)); a2, b2 = (pt(j, -0.03, 2.35), pt(k, -0.03, 2.35)); u = ad(c % 8, q / 4, (q + 1) / 4)
                M.quad([a, b, a2, b2], u if READS_LTR else [ad(c % 8, 1 - q / 4, 1 - (q + 1) / 4)[i] for i in range(4)], inward(k))
            c += 1

    # --- decks: concrete slope + one strip of seats per row, people on the seats
    def aisle(k): return k % 8 == 0
    def deck(ks, rows, d0, h0, run, rise, curve, zone, fill, first=lambda k: 0):
        hh = [h0 + rise * i + curve * i * i for i in range(rows + 1)]
        for k in ks:
            j = (k + 1) % N; f = inward(k); f0 = first(k); st = aisle(k)
            for i in range(f0, rows, 2):
                e = min(i + 2, rows); M.quad([pt(k, d0 + i * run, hh[i]), pt(j, d0 + i * run, hh[i]), pt(j, d0 + e * run, hh[e]), pt(k, d0 + e * run, hh[e])], rect('stairs' if st else 'concrete'), f * 0.4 + np.array(UP))
            if st: continue
            for i in range(f0, rows):
                d = d0 + i * run + 0.55; h = hh[i]; M.quad([pt(k, d, h), pt(j, d, h), pt(j, d + 0.06, h + 0.86), pt(k, d + 0.06, h + 0.86)], rect('seats'), f)
                a, b = np.array(pt(k, d - 0.28, h)), np.array(pt(j, d - 0.28, h)); w = np.linalg.norm(b - a); n = int(w / 0.52)
                for q in range(n):
                    if rng.random() < fill: seats.append((*(a + (b - a) * (q + 0.5 + rng.uniform(-0.1, 0.1)) / n), k, zone))
        return hh
    infield = [k for k in range(N) if not fair[k] and not fair[(k + 1) % N]]
    lo = deck(infield, 25, 0.9, 1.35, 0.82, 0.30, 0.005, 0, 0.90, lambda k: 4 if dug[k] else 0)
    H0, H1 = 13.0, 17.0; D = 17.0
    up = deck(infield, 18, D + 0.6, H1, 0.80, 0.50, 0.003, 1, 0.80)
    out = deck([k for k in of], 17, 0.9, 2.9, 0.82, 0.36, 0.003, 2, 0.86)
    dl, du, do = 0.9 + 25 * 0.82, D + 0.6 + 18 * 0.8, 0.9 + 17 * 0.82
    for k in infield:
        j = (k + 1) % N; f = inward(k); i = infield.index(k)
        if not dug[k]: M.quad([pt(k, 0.22, hw[k]), pt(j, 0.22, hw[j]), pt(j, 0.9, lo[0]), pt(k, 0.9, lo[0])], rect('concrete'), UP)
        M.quad([pt(k, dl, lo[-1]), pt(j, dl, lo[-1]), pt(j, dl, H0), pt(k, dl, H0)], rect('tunnel') if k % 8 in (0, 4) else rect('concrete'), f, 0.8 if k % 8 in (0, 4) else 0)
        M.quad([pt(k, D, H0), pt(j, D, H0), pt(j, dl, H0), pt(k, dl, H0)], rect('roof'), (0, -1, 0))
        u0 = (k % 16) / 16; r = rect('ribbon', u0, u0 + 1 / 16); M.quad([pt(k, D - 0.1, H0 + 0.1), pt(j, D - 0.1, H0 + 0.1), pt(j, D - 0.1, H0 + 1.15), pt(k, D - 0.1, H0 + 1.15)], r if READS_LTR else rect('ribbon', 1 - u0, 1 - u0 - 1 / 16), f, 1)
        u0 = (k % 8) / 8; M.quad([pt(k, D, H0 + 1.2), pt(j, D, H0 + 1.2), pt(j, D, H1 - 0.2), pt(k, D, H1 - 0.2)], rect('suite', u0, u0 + 1 / 8), f, 0.75)
        M.quad([pt(k, D - 0.05, H1 - 0.2), pt(j, D - 0.05, H1 - 0.2), pt(j, D - 0.05, H1 + 0.95), pt(k, D - 0.05, H1 + 0.95)], rect('green'), f); M.quad([pt(k, D + 0.1, H1 + 0.95), pt(j, D + 0.1, H1 + 0.95), pt(j, D + 0.1, H1), pt(k, D + 0.1, H1)], rect('green'), -f)
        M.quad([pt(k, D - 0.05, H1 + 0.95), pt(j, D - 0.05, H1 + 0.95), pt(j, D + 0.1, H1 + 0.95), pt(k, D + 0.1, H1 + 0.95)], rect('steel'), UP)
        T = up[-1]; M.quad([pt(k, du, T), pt(j, du, T), pt(j, du, T + 4), pt(k, du, T + 4)], rect('concrete') if k % 6 else rect('tunnel'), f, 0 if k % 6 else 0.8)
        # the canopy, open to the field, a lighting gantry along its edge
        M.quad([pt(k, du - 13, T + 7), pt(j, du - 13, T + 7), pt(j, du + 1, T + 4), pt(k, du + 1, T + 4)], rect('roof'), (0, -1, 0)); M.quad([pt(k, du - 13, T + 7), pt(j, du - 13, T + 7), pt(j, du - 13, T + 8), pt(k, du - 13, T + 8)], rect('white'), f)
        if k % 6 == 0:
            a, b = np.array(pt(k, du, T + 3.7)), np.array(pt(k, du - 12.6, T + 6.6)); v = b - a; t = np.array([tan[k, 0], 0, tan[k, 1]]) * 0.14
            for s_ in (t, -t): M.quad([a - s_, b - s_, b - s_ + (0, 0.5, 0), a - s_ + (0, 0.5, 0)], rect('steel'), -s_)
            M.quad([a - t, b - t, b + t, a + t], rect('steel'), (0, -1, 0))
        if i % 9 in (3, 4, 5): M.quad([pt(k, du - 13.1, T + 7.9), pt(j, du - 13.1, T + 7.9), pt(j, du - 13.0, T + 10.4), pt(k, du - 13.0, T + 10.4)], rect('lamps'), f + np.array([0, -0.5, 0]), 1); LAMPS.append(pt(k, du - 13.6, T + 9))
    for k in of:
        j = (k + 1) % N; f = inward(k); M.quad([pt(k, do, out[-1]), pt(j, do, out[-1]), pt(j, do, out[-1] + 1.1), pt(k, do, out[-1] + 1.1)], rect('steel'), f)
        M.quad([pt(k, 0.22, hw[k]), pt(j, 0.22, hw[j]), pt(j, 0.9, out[0]), pt(k, 0.9, out[0])], rect('concrete'), UP)
    # ends of the decks
    for k, sg in ((infield[0], -1), (infield[-1] + 1, 1), (of[0], -1), (of[-1] + 1, 1)):
        t = np.array([tan[k % N, 0], 0, tan[k % N, 1]]) * sg; hs, n, d0, run = (lo, 25, 0.9, 0.82) if k in (infield[0], infield[-1] + 1) else (out, 17, 0.9, 0.82)
        for i in range(n): M.quad([pt(k, d0 + i * run, 0), pt(k, d0 + (i + 1) * run, 0), pt(k, d0 + (i + 1) * run, hs[i + 1] + 1), pt(k, d0 + i * run, hs[i] + 1)], rect('concrete'), t); M.quad([pt(k, d0 + i * run, 0), pt(k, d0 + (i + 1) * run, 0), pt(k, d0 + (i + 1) * run, hs[i + 1] + 1), pt(k, d0 + i * run, hs[i] + 1)], rect('concrete'), -t)

    # --- dugouts: sunk below the field, a padded rail in front, a bench with the squad
    dk = np.nonzero(dug)[0]
    for grp in np.split(dk, np.nonzero(np.diff(dk) > 1)[0] + 1):
        for q, k in enumerate(grp):
            j = k + 1; f = inward(k); B = 3.4; u0, u1 = q / len(grp), (q + 1) / len(grp)
            M.quad([pt(k, B, -0.8), pt(j, B, -0.8), pt(j, B, 1.7), pt(k, B, 1.7)], rect('dugout', u0, u1), f, 0.12); M.quad([pt(k, 0, -0.8), pt(j, 0, -0.8), pt(j, B, -0.8), pt(k, B, -0.8)], rect('concrete'), UP)
            M.quad([pt(k, 0, -0.8), pt(j, 0, -0.8), pt(j, 0, 0), pt(k, 0, 0)], rect('concrete'), -f)
            M.quad([pt(k, -0.15, 1.75), pt(j, -0.15, 1.75), pt(j, B, 1.75), pt(k, B, 1.75)], rect('dark'), (0, -1, 0)); M.quad([pt(k, -0.15, 2.02), pt(j, -0.15, 2.02), pt(j, B + 0.8, lo[4]), pt(k, B + 0.8, lo[4])], rect('green'), UP)
            M.quad([pt(k, -0.15, 1.75), pt(j, -0.15, 1.75), pt(j, -0.15, 2.02), pt(k, -0.15, 2.02)], rect('yellow'), f)
            M.quad([pt(k, 0, 0.62), pt(j, 0, 0.62), pt(j, 0, 0.98), pt(k, 0, 0.98)], rect('padlow'), f); M.quad([pt(k, 0, 0.98), pt(j, 0, 0.98), pt(j, 0.12, 0.98), pt(k, 0.12, 0.98)], rect('green'), UP)
            c_ = (np.array(pt(k, 2.8, -0.38)) + np.array(pt(j, 2.8, -0.38))) / 2; M.box(c_, (SEG, 0.07, 0.45), tan[k], 'tunnel')
            if q % 2 == 0: M.box(np.array(pt(k, 0.06, 0.87)), (0.09, 1.75, 0.09), tan[k], 'steel')
            for s_ in range(3):
                if rng.random() < 0.62: seats.append((*(np.array(pt(k, 2.55, -0.8)) * (1 - (s_ + 0.5) / 3) + np.array(pt(j, 2.55, -0.8)) * (s_ + 0.5) / 3), k, 3))
        for k, sg in ((grp[0], -1), (grp[-1] + 1, 1)): t = np.array([tan[k % N, 0], 0, tan[k % N, 1]]); [M.quad([pt(k, 0, -0.8), pt(k, 3.4, -0.8), pt(k, 3.4, 2.3), pt(k, 0, 2.0)], rect('padlow'), t * s_) for s_ in (1, -1)]

    # --- backstop net on thin poles, dugout to dugout
    nk = [k for k in range(N) if W[k, 1] < 16 and not fair[k]]
    for k in nk: net.quad([pt(k, 0.1, 1.1), pt(k + 1, 0.1, 1.1), pt(k + 1, 0.1, 9.5), pt(k, 0.1, 9.5)], [(0, 0), (SEG / 0.6, 0), (SEG / 0.6, 14), (0, 14)], inward(k)); (k % 7 == 0) and M.box(np.array(pt(k, 0.12, 4.8)), (0.11, 9.6, 0.11), tan[k], 'dark')
    # --- foul poles
    for s in (1, -1):
        i = min(range(N), key=lambda k: abs(W[k, 0] - s * W[k, 1]) + (0 if W[k, 0] * s > 0 and W[k, 1] > 0 else 999)); x, z = W[i]; M.box((x, 10, z), (0.2, 20, 0.2), (1, 0), 'yellow', 0.25); M.box((x - 0.45, 11.5, z + s * 0.45), (0.9, 16, 0.04), (0.7071, -0.7071 * s), 'yellow', 0.25)
    # --- batter's eye, scoreboard
    M.box((0, 6, 127.5), (24, 12, 0.6), (1, 0), 'green'); q = [k for k in range(N) if fair[k] and cf[k]]
    sx, sz, a = -34.0, 141.0, math.radians(14); ax = (math.cos(a), math.sin(a)); M.box((sx, 25, sz), (39, 21, 1.6), ax, 'dark'); n = np.array([math.sin(a), 0, -math.cos(a)]); L_ = np.array([ax[0], 0, ax[1]]); c_ = np.array([sx, 25, sz]) + n * 0.86
    M.quad([c_ - L_ * 18.4 - (0, 9.2, 0), c_ + L_ * 18.4 - (0, 9.2, 0), c_ + L_ * 18.4 + (0, 9.2, 0), c_ - L_ * 18.4 + (0, 9.2, 0)], rect('score'), n, 1)
    for e in (-13, 13): M.box(np.array([sx, 7.5, sz]) + L_ * e, (1.4, 15, 1.4), ax, 'steel')
    # --- light towers behind the outfield
    for x, z in ((78, 104), (46, 136), (-72, 112), (-88, 84), (92, 78)):
        v = np.array([-x, 0, 40 - z], float); v /= np.linalg.norm(v); t = np.array([v[2], 0, -v[0]]); M.box((x, 21, z), (1.1, 42, 1.1), (t[0], t[2]), 'steel'); M.box((x, 45, z), (11.5, 8, 0.6), (t[0], t[2]), 'dark'); c_ = np.array([x, 45, z]) + v * 0.4
        for a_ in (-1, 1): M.quad([c_ + t * (a_ * 2.8 - 2.7) - (0, 3.7, 0), c_ + t * (a_ * 2.8 + 2.7) - (0, 3.7, 0), c_ + t * (a_ * 2.8 + 2.7) + (0, 3.7, 0), c_ + t * (a_ * 2.8 - 2.7) + (0, 3.7, 0)], rect('lamps'), v, 1)
        LAMPS.append(tuple(c_ + v))
    # --- trees and the city beyond the outfield
    for i in range(46):
        a = math.radians(-62 + i * 124 / 45 + rng.uniform(-1, 1)); r = rng.uniform(150, 162); x, z = r * math.sin(a), r * math.cos(a); w = rng.uniform(9, 14); h = rng.uniform(9, 15); v = np.array([-math.sin(a), 0, -math.cos(a)]); t = np.array([v[2], 0, -v[0]]); c_ = np.array([x, 0, z]); T = 9
        for q in range(T): t0, t1 = -1 + 2 * q / T, -1 + 2 * (q + 1) / T; y0, y1 = h * (0.45 + 0.55 * math.sqrt(max(0, 1 - t0 * t0))), h * (0.45 + 0.55 * math.sqrt(max(0, 1 - t1 * t1))); M.quad([c_ + t * t0 * w / 2, c_ + t * t1 * w / 2, c_ + t * t1 * w / 2 + (0, y1, 0), c_ + t * t0 * w / 2 + (0, y0, 0)], rect('trees', q / T, (q + 1) / T), v, 0.10)
    for i in range(64):
        a = math.radians(rng.uniform(-78, 78)); r = rng.uniform(210, 300); w = rng.uniform(14, 30); h = rng.uniform(22, 62) * (1.25 if abs(a) < 0.7 else 0.8); x, z = r * math.sin(a), r * math.cos(a); v = np.array([-math.sin(a), 0, -math.cos(a)]); t = np.array([v[2], 0, -v[0]]); c_ = np.array([x, 0, z]); u0, v0 = rng.uniform(0, 0.6), rng.uniform(0, 0.15)
        M.quad([c_ - t * w / 2, c_ + t * w / 2, c_ + t * w / 2 + (0, h, 0), c_ - t * w / 2 + (0, h, 0)], rect('windows', u0, u0 + w / 80, v0, min(1, v0 + h / 75)), v, 0.55)
    return M, net, seats


READS_LTR = None; LAMPS = []


def light(M):
    """Bake the floodlights (with bounces) into one colour per corner."""
    bpy.ops.wm.read_factory_settings(use_empty=True); P = np.concatenate(M.P); n = len(P) // 4
    me = bpy.data.meshes.new('m'); me.from_pydata([(p[0], p[2], p[1]) for p in P], [], [(4 * i + 3, 4 * i + 2, 4 * i + 1, 4 * i) for i in range(n)]); me.update()   # swapping y and z mirrors: reverse the winding
    ob = bpy.data.objects.new('m', me); sc = bpy.context.scene; sc.collection.objects.link(ob)
    m = bpy.data.materials.new('m'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.3, 0.3, 0.3, 1); me.materials.append(m)
    bpy.ops.mesh.primitive_plane_add(size=300, location=(0, 50, -0.9)); g = bpy.context.object; gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.08, 0.14, 0.04, 1); g.data.materials.append(gm)
    at = me.color_attributes.new('light', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = at
    for x, y, z in LAMPS[::2]:
        l = bpy.data.lights.new('l', 'AREA'); l.shape = 'DISK'; l.size = 5; l.energy = 590000 / len(LAMPS); l.color = (1, 0.97, 0.92); o = bpy.data.objects.new('l', l); o.location = (x, z, y)
        import mathutils; o.rotation_euler = (mathutils.Vector((x * -0.6, 42 - z, -y)) if z < 60 else mathutils.Vector((-x, 25 - z, -y))).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o)
    w = bpy.data.worlds.new('w'); w.use_nodes = True; b = w.node_tree.nodes['Background']; b.inputs[0].default_value = (0.30, 0.42, 0.75, 1); b.inputs[1].default_value = 0.30; sc.world = w
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 96; sc.cycles.max_bounces = 3; bpy.context.view_layer.objects.active = ob; [o.select_set(o is ob) for o in bpy.data.objects]
    sc.render.bake.target = 'VERTEX_COLORS'; bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    c = np.empty(4 * len(me.loops), np.float32); at.data.foreach_get('color', c); vi = np.empty(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', vi); C = np.empty((len(P), 3)); C[vi] = c.reshape(-1, 4)[:, :3]
    print('light percentiles', np.percentile(C.mean(1), [5, 25, 50, 75, 95]).round(2)); return C


def glb(path, meshes):
    """meshes: name, P, UV, C (or None), T; game space (left-handed) -> glTF (x mirrored, winding reversed)"""
    js = dict(extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], asset=dict(version='2.0', generator='build_stadium.py'), scene=0, scenes=[dict(nodes=list(range(len(meshes))))], nodes=[], meshes=[], accessors=[], bufferViews=[], materials=[]); buf = b''
    def add(a, target, ct, ty, norm=False, stride=None):
        nonlocal buf; b = a.tobytes(); buf += b'\0' * (-len(buf) % 4); js['bufferViews'].append(dict(buffer=0, byteOffset=len(buf), byteLength=len(b), target=target)); buf += b
        acc = dict(bufferView=len(js['bufferViews']) - 1, componentType=ct, count=a.size if ty == 'SCALAR' else len(a), type=ty)
        if norm: acc['normalized'] = True
        if stride: js['bufferViews'][-1]['byteStride'] = stride
        js['accessors'].append(acc); return len(js['accessors']) - 1
    for i, (n, P, UV, C, T) in enumerate(meshes):
        p = np.asarray(P, float) * [-1, 1, 1]; k = float(np.abs(p).max()); q = np.zeros((len(p), 4), np.int16); q[:, :3] = np.round(p / k * 32767); uv = np.stack([np.asarray(UV)[:, 0], 1 - np.asarray(UV)[:, 1]], 1); unit = 0 <= uv.min() and uv.max() <= 1
        at = dict(POSITION=add(q, 34962, 5122, 'VEC3', norm=True, stride=8), TEXCOORD_0=add(np.round(uv * 65535).astype(np.uint16) if unit else uv.astype(np.float32), 34962, 5123 if unit else 5126, 'VEC2', norm=bool(unit)))
        js['accessors'][at['POSITION']].update(min=q[:, :3].min(0).tolist(), max=q[:, :3].max(0).tolist()); small = len(p) < 65536
        if C is not None: at['COLOR_0'] = add(C, 34962, 5121, 'VEC4', norm=True)
        js['meshes'].append(dict(name=n, primitives=[dict(attributes=at, indices=add(np.asarray(T, np.uint16 if small else np.uint32)[:, ::-1].copy().ravel(), 34963, 5123 if small else 5125, 'SCALAR'), material=i)])); js['nodes'].append(dict(name=n, mesh=i, scale=[k] * 3)); js['materials'].append(dict(name=n, doubleSided=True))
    js['buffers'] = [dict(byteLength=len(buf))]; j = json.dumps(js, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); buf += b'\0' * (-len(buf) % 4)
    with open(path, 'wb') as f: f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(buf)) + struct.pack('<I4s', len(j), b'JSON') + j + struct.pack('<I4s', len(buf), b'BIN\0') + buf)
    print('wrote', path, os.path.getsize(path) // 1024, 'KB')


def main():
    global READS_LTR
    # walking along +k, does the wall run left to right for someone standing on the field?
    k = N // 2; f = inward(k); right = np.array([-f[2], 0, f[0]]) * -1       # left-handed: right = up x forward, forward = -f
    right = np.cross((0, 1, 0), -f); READS_LTR = bool(right @ np.array([tan[k, 0], 0, tan[k, 1]]) > 0); print('reads left to right:', READS_LTR)
    if not os.environ.get('NOTEX'): atlas().save(os.path.join(OUT_T, 'ballpark.webp'), quality=88, method=6)
    M, net, seats = build(); P = np.concatenate(M.P); UV = np.concatenate([np.array(u) for u in M.UV]); G = np.repeat(M.G, 4); C = light(M)
    c8 = np.concatenate([np.clip(np.sqrt(np.clip(C / LIGHT_SCALE, 0, 1)), 0, 1), np.clip(G, 0, 1)[:, None]], 1); c8 = (c8 * 255 + 0.5).astype(np.uint8)         # square root: finer steps in the dark
    I = np.arange(len(P)).reshape(-1, 4); T = np.concatenate([I[:, [0, 1, 2]], I[:, [0, 2, 3]]]); Pn = np.concatenate(net.P); In = np.arange(len(Pn)).reshape(-1, 4)
    gp = np.array([pt(k, -d, 0) for d in (0, 6) for k in range(N)] + [(0, 0, 45)], float); gd = np.r_[np.zeros(N), np.full(N, 6), 40.0]; gt = []
    for a in range(N): b = (a + 1) % N; gt += [(a, b, N + b), (a, N + b, N + a), (N + a, N + b, 2 * N)]
    gt = np.array(gt); nn = np.cross(gp[gt[0][1]] - gp[gt[0][0]], gp[gt[0][2]] - gp[gt[0][0]]); gt = gt if nn[1] > 0 else gt[:, ::-1]
    glb(os.path.join(OUT_M, 'ballpark.glb'), [('ballpark', P, UV, c8, T), ('net', Pn, np.concatenate([np.array(u) for u in net.UV]), None, np.concatenate([In[:, [0, 1, 2]], In[:, [0, 2, 3]]])), ('ground', gp, np.stack([gd, gd], 1), None, gt)])
    # people: light from the nearest baked corners of the deck
    from scipy.spatial import cKDTree
    S = np.array([s[:3] for s in seats]); L = np.median(np.asarray(C.mean(1))[cKDTree(P).query(S + [0, 0.5, 0], k=8)[1]], 1); rec = b''; home = np.array([1, 5, 8, 12])
    for (x, y, z, k, zone), l in zip(seats, L):
        face = math.degrees(math.atan2(19.4 * 0.6 - x, 25 - z)); person = int(rng.choice(home)) if zone == 3 else int(rng.integers(16)); rec += struct.pack('<hhhBBhBB', round(x * 100), round(y * 100), round(z * 100), person, int(np.clip(math.sqrt(max(l, 0.02) / LIGHT_SCALE), 0, 1) * 255), round(face), zone, int(rng.integers(256)))
    for x, y, z in LAMPS: rec += struct.pack('<hhhBBhBB', round(x * 100), round(y * 100), round(z * 100), 0, 255, 0, 9, 0)
    open(os.path.join(OUT_M, 'seats.bytes'), 'wb').write(rec); print(len(seats), 'people,', len(P) // 4, 'quads, atlas', A)


main()
