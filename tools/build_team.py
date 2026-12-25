#!/usr/bin/env python3
"""The players as the browser game loads them: assets/models/team.glb + assets/textures/team/*.webp.

In:  players_rb.glb (Rocketbox bodies, MIT; helmet by Microsoft, CC BY 4.0), players.glb (bat, ball, the pose rig's joints),
     glove_scan.glb + its two textures ("Baseball Glove" by Lead Black Tech, CC BY 4.0), from assets/glove.
Does what the raw models lack:
  - jersey tucked into a plain waistband, so no gap opens at the waist when a player bends
  - long hair drawn in to the skull, so that caps and helmets cover it; a six-panel cap fitted to each head
  - uniforms repainted in UV space: even cloth, sleeve, collar and trouser trim, no torn patches on the arms (no numbers, names or belts)

    python tools/build_team.py [folder with glove_scan.glb, glove_scan.jpg, glove_scan_n.png]      (pip install numpy pillow scipy)
"""
import io
import json
import math
import os
import struct
import sys
from collections import Counter

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as nd

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); MODELS = os.path.join(ROOT, 'assets', 'models'); OUT_T = os.path.join(ROOT, 'assets', 'textures', 'team'); os.makedirs(OUT_T, exist_ok=True)
SCAN = os.path.join(ROOT, 'assets', 'glove')
def scan_file(n): return os.path.join(SCAN, n)
CT = {5121: np.uint8, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}; TN = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


class Glb:
    def __init__(s, path):
        d = open(path, 'rb').read(); L = struct.unpack('<I', d[12:16])[0]; s.j, s.b = json.loads(d[20:20 + L]), d[28 + L:]
    def acc(s, i):
        a = s.j['accessors'][i]; v = s.j['bufferViews'][a['bufferView']]; n = TN[a['type']]
        return np.frombuffer(s.b, CT[a['componentType']], a['count'] * n, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(-1, n).copy()
    def image(s, name):
        v = s.j['bufferViews'][next(i for i in s.j['images'] if i['name'] == name)['bufferView']]; return Image.open(io.BytesIO(s.b[v['byteOffset']:v['byteOffset'] + v['byteLength']])).convert('RGB')
    def prims(s, node):
        m = s.j['meshes'][next(n for n in s.j['nodes'] if n.get('name') == node)['mesh']]
        for p in m['primitives']:
            r = {k: s.acc(i) for k, i in p['attributes'].items()}; r['I'] = s.acc(p['indices']).reshape(-1, 3).astype(np.int64); r['mat'] = s.j['materials'][p['material']]['name'] if 'material' in p else node; yield r


def weld(P): return np.unique(np.round(P, 5), axis=0, return_inverse=True)[1].ravel()
def loops(P, I):
    """boundary loops as lists of welded vertex groups"""
    k = weld(P); T = k[I]; e = Counter(tuple(sorted((t[a], t[b]))) for t in T for a, b in ((0, 1), (1, 2), (2, 0))); adj = {}
    for (x, y), n in e.items():
        if n == 1: adj.setdefault(x, set()).add(y); adj.setdefault(y, set()).add(x)
    out, seen = [], set()
    for s0 in adj:
        st, c = [s0], []
        while st:
            x = st.pop()
            if x in seen: continue
            seen.add(x); c.append(x); st += adj[x]
        if c: out.append(np.isin(k, c))
    return out
def normals(P, I):
    k = weld(P); fn = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]]); n = np.zeros((k.max() + 1, 3))
    for a in range(3): np.add.at(n, k[I[:, a]], fn)
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12; return n[k].astype(np.float32)


# ------------------------------------------------------------------------------------------------ waist
def ring(P, c):
    """radius of a waist loop as a smooth function of the angle"""
    a = np.arctan2(P[:, 0] - c[0], P[:, 2] - c[1]); r = np.hypot(P[:, 0] - c[0], P[:, 2] - c[1]); K = [np.ones_like(a)] + [f(k * a) for k in (1, 2, 3) for f in (np.cos, np.sin)]
    w = np.linalg.lstsq(np.stack(K, 1), r, rcond=None)[0]
    return lambda t: sum(wi * f for wi, f in zip(w, [np.ones_like(t)] + [f(k * t) for k in (1, 2, 3) for f in (np.cos, np.sin)]))
def waist(lower, uppers):
    P = lower['POSITION']; lp = max(loops(P, lower['I']), key=lambda m: P[m, 0].std() if abs(P[m, 0].mean()) < 0.02 else 0)
    c = np.array([0.0, (P[lp, 2].min() + P[lp, 2].max()) / 2]); R = ring(P[lp], c); TOP, H = 0.985, 0.036
    ang = lambda Q: np.arctan2(Q[:, 0] - c[0], Q[:, 2] - c[1])
    # the trousers' uneven top edge becomes a level one, a finger's width outside the old
    near = (P[:, 1] > 0.86) & (np.hypot(P[:, 0], P[:, 2] - c[1]) < 0.3); t = ang(P)
    P[lp, 1] = TOP; r = R(t[lp]) + 0.006; P[lp, 0] = c[0] + np.sin(t[lp]) * r; P[lp, 2] = c[1] + np.cos(t[lp]) * r
    # waistband: a plain folded strip of the same cloth (weights: those of the loop)
    J = lower['JOINTS_0'][lp]; W = lower['WEIGHTS_0'][lp]; tl = t[lp]; n = 48; A = np.linspace(-math.pi, math.pi, n + 1); prof = [(0.006, -0.004), (0.0095, 0.002), (0.0095, H - 0.004), (0.006, H), (-0.004, H), (-0.012, H - 0.03)]
    bp, bj, bw, bu = [], [], [], []
    for a in A:
        i = np.argmin(np.abs(np.angle(np.exp(1j * (tl - a)))))
        for k, (dr, dy) in enumerate(prof): rr = float(R(np.array([a]))[0]) + dr; bp.append((c[0] + math.sin(a) * rr, TOP + dy, c[1] + math.cos(a) * rr)); bj.append(J[i]); bw.append(W[i]); bu.append((6 / 1024, 6 / 1024))
    m = len(prof); F = [q for s in range(n) for k in range(m - 1) for q in ((s * m + k, (s + 1) * m + k, (s + 1) * m + k + 1), (s * m + k, (s + 1) * m + k + 1, s * m + k + 1))]
    band = dict(POSITION=np.array(bp, np.float32), JOINTS_0=np.array(bj, lower['JOINTS_0'].dtype), WEIGHTS_0=np.array(bw, np.float32), TEXCOORD_0=np.array(bu, np.float32), I=np.array(F), mat='band'); band['NORMAL'] = normals(band['POSITION'], band['I'])
    if (band['NORMAL'][2] * [band['POSITION'][2][0], 0, band['POSITION'][2][2] - c[1]]).sum() < 0: band['I'] = band['I'][:, ::-1]; band['NORMAL'] *= -1
    for u in uppers:
        Q = u['POSITION']; hem = max(loops(Q, u['I']), key=lambda m: Q[m, 0].std() if abs(Q[m, 0].mean()) < 0.02 and Q[m, 1].mean() < 1.1 else 0); body = (np.abs(Q[:, 0]) < 0.27) & (Q[:, 1] < 1.16)
        t = ang(Q); r = np.hypot(Q[:, 0] - c[0], Q[:, 2] - c[1]); base = R(t); y = Q[:, 1]; hi = TOP + H
        out = np.maximum(r, base + 0.013 + 0.012 * np.exp(-((y - hi - 0.05) / 0.04) ** 2)); k = np.clip((y - hi + 0.012) / 0.02, 0, 1); rn = np.where(y < 1.12, base - 0.010 + (out - base + 0.010) * k, r)
        s = np.where(body, rn / np.maximum(r, 1e-6), 1); Q[:, 0] = c[0] + (Q[:, 0] - c[0]) * s; Q[:, 2] = c[1] + (Q[:, 2] - c[1]) * s
        # below the band the shirt moves with the hips; a skirt of cloth reaches down inside the trousers
        idx = np.where(body & (y < hi + 0.01))[0]
        for i in idx: q = np.argmin(np.abs(np.angle(np.exp(1j * (tl - t[i]))))); u['JOINTS_0'][i] = J[q]; u['WEIGHTS_0'][i] = W[q]
        print('waist: hem at', y[hem].min().round(3), y[hem].max().round(3), len(idx), 'shirt vertices follow the hips, rows', np.unique(y[body & (y < 1.12)].round(2)))
        u['NORMAL'] = np.where(body[:, None], normals(Q, u['I']), u['NORMAL'])
    lower['NORMAL'] = np.where(near[:, None], normals(P, lower['I']), lower['NORMAL']); return band


# ------------------------------------------------------------------------------------------------ hair and caps
def tuck(head, helmet, img):
    Q = head['POSITION']; lo, hi = helmet.min(0), helmet.max(0); rx = (hi[0] - lo[0]) / 2 * 0.79; c = np.array([(lo[0] + hi[0]) / 2, hi[1] - rx * 1.2, lo[2] + rx * 1.25]); px = np.asarray(img, float)
    uv = head['TEXCOORD_0'] % 1; g = px[(uv[:, 1] * (px.shape[0] - 1)).astype(int), (uv[:, 0] * (px.shape[1] - 1)).astype(int)] @ [0.3, 0.59, 0.11] / 255
    face = (Q[:, 2] > c[2] + rx * 0.75) & (Q[:, 1] < c[1] + rx * 0.1); d = Q - c; n = d / [rx, rx * 1.1, rx * 1.12]; n[d[:, 1] < 0] *= 1.12; L = np.linalg.norm(n, axis=1); mv = (g < 0.25) & ~face & (L > 1)
    Q[mv] = c + d[mv] / L[mv, None]; head['NORMAL'] = normals(Q, head['I']); print('hair tucked:', mv.sum(), 'of', len(Q))
def cap(head):
    """Six-panel cap fitted over the skull: a high front, a band that dips at the back and a curved bill."""
    Q = head['POSITION']; top = Q[:, 1].max(); by = lambda a: 0.0; skull = Q[Q[:, 1] > top - 0.085]; c = np.array([0, top - 0.090, (skull[:, 2].min() + skull[:, 2].max()) / 2]); rx = np.abs(skull[:, 0]).max() + 0.008; rz = (skull[:, 2].max() - skull[:, 2].min()) / 2 + 0.009
    band = lambda a: c[1] + 0.004 + 0.012 * math.cos(a)                   # front higher than the nape
    n, m = 72, 14; P, UV, I = [], [], []
    for i in range(n + 1):
        a = -math.pi + 2 * math.pi * i / n; f = max(0, math.cos(a)); y0 = band(a); h = top + 0.020 - y0
        for k in range(m + 1):
            v = k / m; e = v * math.pi / 2; pw = 0.86 - 0.20 * f ** 2                             # the front panels stand up straighter
            rr = math.cos(e) ** pw; yy = math.sin(e) ** (1 / (1 + 0.10 * f)); seam = 0.0011 * math.exp(-(((a / (math.pi / 3)) % 1 - 0.5) / 0.02) ** 2) if 0 < v < 0.97 else 0
            r = rr - seam * 6 * rr; P.append((c[0] + math.sin(a) * rx * r, y0 + h * yy, c[2] + math.cos(a) * rz * r * (1 + 0.03 * f * (1 - v)))); UV.append((i / n * 0.999, 0.5 * v * 0.98))
    S = m + 1
    for i in range(n):
        for k in range(m): a, b = i * S + k, (i + 1) * S + k; I += [(a, b, b + 1), (a, b + 1, a + 1)]
    # bill: springs from the front of the band, curves down at the sides, 3 mm thick
    nb, mb, amax = 28, 8, math.radians(66); base = len(P)
    for side in (0, 1):
        for i in range(nb + 1):
            s = -1 + 2 * i / nb; a = s * amax; bx, bz = math.sin(a) * rx * 1.004, math.cos(a) * rz * 1.034; y0 = band(a) + 0.004; reach = 0.074 * (1 - abs(s) ** 3.2) ** 0.62
            for k in range(mb + 1):
                v = k / mb; x = bx * (1 + 0.04 * v); z = bz + reach * v; y = y0 - 0.026 * s * s * (0.35 + 0.65 * v) - 0.016 * v ** 1.4 - side * 0.003 * (1 if 0 < k else 1) + 0.004 * (1 - s * s) * math.sin(v * math.pi / 2) * 0
                P.append((c[0] + x, y, c[2] + z)); UV.append((i / nb * 0.999, 0.51 + 0.24 * v + 0.245 * side))
    B = mb + 1
    for side in (0, 1):
        for i in range(nb):
            for k in range(mb):
                a = base + side * (nb + 1) * B + i * B + k; b = a + B; I += ([(a, b + 1, b), (a, a + 1, b + 1)] if side == 0 else [(a, b, b + 1), (a, b + 1, a + 1)])
    for i in range(nb): a = base + i * B + mb; b = a + B; a2, b2 = a + (nb + 1) * B, b + (nb + 1) * B; I += [(a, b2, b), (a, a2, b2)]
    br = len(P)                                                                                    # button
    for k in range(4):
        for i in range(12): e = k / 3 * math.pi / 2; q = i / 12 * 2 * math.pi; P.append((c[0] + math.sin(q) * 0.007 * math.cos(e), top + 0.0195 + 0.004 * math.sin(e), c[2] + math.cos(q) * 0.007 * math.cos(e))); UV.append((0.01, 0.30))
    for k in range(3):
        for i in range(12): a, b = br + k * 12 + i, br + k * 12 + (i + 1) % 12; I += [(a, b, b + 12), (a, b + 12, a + 12)]
    P = np.array(P, np.float32); I = np.array(I); N = normals(P, I); f = np.cross(P[I[:, 1]] - P[I[:, 0]], P[I[:, 2]] - P[I[:, 0]])
    crown = I[:n * m * 2]; out = (f[:n * m * 2] * (P[crown].mean(1) - c)).sum(1).mean(); print('cap', rx.round(3), rz.round(3), 'faces outward', out > 0)
    return dict(POSITION=P, NORMAL=N, TEXCOORD_0=np.array(UV, np.float32), I=I, mat='cap')
def cap_texture():
    """grey, multiplied by the team colour: seams, double stitching, eyelets, rows of stitches on the bill"""
    N = 1024; im = Image.new('L', (N, N), 214); d = ImageDraw.Draw(im)
    for s in range(7):
        x = (s + 0.5) / 6 * N - N / 12 + 0; x = ((s + 0.5) / 6) * N
        d.line([(x, 0), (x, N * 0.49)], 140, 3)
        for o in (-9, 9):
            for y in range(0, int(N * 0.49), 12): d.line([(x + o, y), (x + o, y + 7)], 240, 2)
    for s in range(6): x = (s + 0.0) / 6 * N + N / 12 * 0; x = s / 6 * N + 0.5; d.ellipse([x - 9, N * 0.33 - 6, x + 9, N * 0.33 + 6], 225); d.ellipse([x - 4, N * 0.33 - 3, x + 4, N * 0.33 + 3], 40)
    d.line([(0, 20), (N, 20)], 170, 2)
    for k in range(7):
        for part in (0, 1):
            y = N * (0.51 + 0.245 * part + 0.24 * (0.12 + k * 0.125))
            for x in range(0, N, 14): d.line([(x, y), (x + 9, y)], 238, 2)
    a = np.asarray(im, float); rng = np.random.default_rng(1); tw = np.add.outer(np.arange(N), np.arange(N)) % 6 < 3; a = a * (0.97 + 0.05 * tw) + rng.normal(0, 4, (N, N)); return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).resize((512, 512), Image.LANCZOS)


# ------------------------------------------------------------------------------------------------ uniforms
def positions(prs, N):
    """where on the body each texel lies (bind pose)"""
    M = np.zeros((N, N, 3), np.float32); cov = np.zeros((N, N), bool)
    for p in prs:
        uv = p['TEXCOORD_0'] % 1.0 * N; X = p['POSITION']
        for t in p['I']:
            a, b, c = uv[t]; x0, y0 = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1; x1, y1 = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
            if x1 - x0 > N * 0.6 or y1 - y0 > N * 0.6: continue
            x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, N), min(y1, N); gx, gy = np.meshgrid(np.arange(x0, x1) + 0.5, np.arange(y0, y1) + 0.5); de = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
            if abs(de) < 1e-9 or gx.size == 0: continue
            u = ((b[1] - c[1]) * (gx - c[0]) + (c[0] - b[0]) * (gy - c[1])) / de; v = ((c[1] - a[1]) * (gx - c[0]) + (a[0] - c[0]) * (gy - c[1])) / de; w = 1 - u - v; ok = (u > -0.04) & (v > -0.04) & (w > -0.04)
            M[y0:y1, x0:x1][ok] = (u[..., None] * X[t[0]] + v[..., None] * X[t[1]] + w[..., None] * X[t[2]])[ok]; cov[y0:y1, x0:x1] |= ok
    return M, cov
KITS = {'home': ((244, 244, 241), (242, 242, 239), (26, 36, 82)), 'away': ((132, 138, 147), (130, 136, 145), (142, 30, 38)), 'ump': ((30, 34, 43), (84, 88, 95), (58, 64, 78))}


def spread(a, ok):
    """colours of the painted texels carried out past the edges of the islands (no dark seams from filtering)"""
    i = nd.distance_transform_edt(~ok, return_distances=False, return_indices=True); return a[tuple(i)]
def paint_upper(src, prs, kit, var):
    a = np.asarray(src, float); N = a.shape[0]; M, cov = positions(prs, N); col, _, trim = KITS[kit]; row, cl = np.mgrid[0:N, 0:N] / N; limb = (cl < 0.31) | (cl > 0.69); fleshy = nd.uniform_filter(((a[..., 0] > a[..., 2] * 1.18) & (a[..., 0] > 70)).astype(float), 25) > 0.45; arm = cov & limb & ((row > 0.64) | ((row > 0.572) & fleshy)); cloth = cov & ~arm; lum = a.mean(-1)
    med = np.median(lum[cloth & (row < 0.8) & (cl > 0.38) & (cl < 0.62)]); q = (lum - med) / med; q[np.abs(q) > (0.5 if kit != 'ump' else 0.8)] = 0; w = nd.gaussian_filter(cloth.astype(float), 1.5) + 1e-6; q = nd.gaussian_filter(np.where(cloth, q, 0), 1.5) / w
    out = np.asarray(col, float) * (1 + np.clip(q, -0.4, 0.4)[..., None] * 0.38)
    # trim: a band round each sleeve just above the hem, and the collar
    X = np.abs(M[..., 0]); s = X * 0.62 - M[..., 1] * 0.78; sl = cloth & (X > 0.22); hem = np.percentile(s[sl], 98.5) if sl.any() else 0; b = np.zeros((N, N)); d = hem - s; b[sl & (((d > 0.007) & (d < 0.012)) | ((d > 0.019) & (d < 0.024)))] = 1
    hole = nd.label(~cov)[0]; h = hole == hole[int(N * 0.48), N // 2]; dn = nd.distance_transform_edt(~h); near = cloth & (np.abs(cl - 0.5) < 0.09); b[near & ((dn < N * 0.006) | ((dn > N * 0.015) & (dn < N * 0.0195)))] = 1
    b = nd.gaussian_filter(b, 0.8)[..., None]; out = out * (1 - b) + np.asarray(trim, float) * b * (1 + np.clip(q, -0.4, 0.4)[..., None] * 0.4)
    # a button front: the placket with its stitched edge and buttons, piping down both sides of it (no numbers, no names)
    x, y, z = M[..., 0], M[..., 1], M[..., 2]; body = cloth & (X < 0.2) & (z > 0.03); shade = (1 + np.clip(q, -0.4, 0.4) * 0.4)[..., None]; H = np.zeros((N, N))
    plk = body & (X < 0.019); pipe = body & (X > 0.0245) & (X < 0.0285) & ~(near & (dn < N * 0.0195)); edge = body & (np.abs(x - 0.0185) < 0.0016); by = np.arange(1.445, 0.96, -0.092); r = np.min([np.hypot(x, y - c) for c in by], 0); r[~body] = 9
    btn = r < 0.0058; rim = btn & (r > 0.0044); holes = (np.min([np.hypot(np.abs(x) - 0.0022, y - c) for c in by], 0) < 0.0013) & body
    soft = lambda m, s=0.7: nd.gaussian_filter(m.astype(float), s)[..., None]
    out = out * (1 + 0.035 * soft(plk)); out = out * (1 - 0.3 * soft(edge))
    if kit != 'ump': out = out * (1 - soft(pipe)) + np.asarray(trim, float) * soft(pipe) * shade
    bc = np.asarray(col, float) * (0.98 if kit != 'ump' else 1.5); out = out * (1 - soft(btn)) + bc * soft(btn); out = out * (1 - 0.3 * soft(rim | holes, 0.5))
    # an undershirt in the team colour comes out of the short sleeve and ends below the elbow
    under = arm & (X < 0.5) if kit != 'ump' else np.zeros((N, N), bool); cuff = under & (X > 0.488)
    H += 1.0 * plk + 0.7 * pipe + 2.2 * btn - 1.0 * (rim | holes) + 0.8 * (b[..., 0] > 0.5) + 0.5 * under + 0.5 * cuff
    # arms: patches of shirt colour on the skin are filled from the skin around them
    sat = (a.max(-1) - a.min(-1)) / (a.max(-1) + 1e-6); warm = (a[..., 0] > a[..., 2] * 1.18) & (sat > 0.2); good = arm & nd.binary_erosion(warm | ~arm, iterations=3) & warm; bad = arm & ~good; f = good.astype(float); fill = np.stack([nd.gaussian_filter(a[..., k] * f, 9) / (nd.gaussian_filter(f, 9) + 1e-4) for k in range(3)], -1); skin = np.where((bad & (row < 0.80))[..., None], fill, a)
    sk = skin.mean(-1); sm = nd.gaussian_filter(np.where(arm, sk, 0), 6) / (nd.gaussian_filter(arm.astype(float), 6) + 1e-4); fold = np.clip((sk - sm) / (sm + 1), -0.3, 0.3)
    und = np.asarray(trim, float) * (0.92 + 1.1 * fold - 0.25 * cuff)[..., None]
    out = np.where(arm[..., None], np.where(under[..., None], und, skin), out); return Image.fromarray(np.clip(spread(out, cov), 0, 255).astype(np.uint8)), H
def paint_lower(src, prs, kit):
    a = np.asarray(src, float); N = a.shape[0]; M, cov = positions(prs, N); _, col, trim = KITS[kit]; lum = a.mean(-1); y = M[..., 1]; X = np.abs(M[..., 0]); hands = cov & (X > 0.45); shoe = cov & ~hands & ((y < 0.085) | ((y < 0.16) & (lum < 60))); cloth = cov & ~shoe & ~hands
    med = np.median(lum[cloth]); q = np.clip((lum - med) / med, -0.5, 0.5); q[~cloth | (lum < 40)] = 0; q = nd.gaussian_filter(q, 3) / (nd.gaussian_filter(cloth.astype(float), 3) + 1e-6)
    grain = np.random.default_rng(2).normal(0, 0.012, (N, N)); out = np.asarray(col, float) * (1 + q * 0.16 + grain)[..., None]
    # piping down the outer seam
    leg = cloth & (y > 0.1) & (y < 0.98); zc = np.zeros((N, N)); xm = np.zeros((N, N)); yb = np.clip((y * 50).astype(int), 0, 60)
    for k in range(61):
        s = leg & (yb == k)
        if s.sum() > 20: zc[s] = (M[..., 2][s].min() + M[..., 2][s].max()) / 2; xm[s] = np.percentile(X[s], 60)
    b = nd.gaussian_filter((leg & (np.abs(M[..., 2] - zc) < 0.0035) & (X > xm)).astype(float), 0.8)[..., None] if kit != 'ump' else 0; out = out * (1 - b) + np.asarray(trim, float) * b
    x, z = M[..., 0], M[..., 2]; front = z > zc; H = np.zeros((N, N)); soft = lambda m, s=0.7: nd.gaussian_filter(m.astype(float), s)[..., None]
    # trousers: the fly's seam, two welted back pockets, a stitched hem at the shoe
    seam = cloth & (X < 0.0035) & (y > 0.74); welt = cloth & ~front & (np.abs(y - 0.875) < 0.004) & (X > 0.045) & (X < 0.15); hemline = cloth & (np.abs(y - 0.105) < 0.004)
    out = out * (1 - 0.28 * soft(seam | welt | hemline)); H -= 1.0 * (seam | welt | hemline)
    # cleats: black uppers with a white flash and heel tab, white laces over a tongue, a pale midsole, metal studs under the sole
    fx = np.zeros((N, N)); fz = np.clip(((z + 0.1) * 100).astype(int), 0, 39)
    for s_ in (-1, 1):
        for k in range(40):
            m = shoe & (np.sign(x) == s_) & (fz == k)
            if m.sum() > 5: fx[m] = np.median(X[m])
    dx = X - fx; lum_s = np.clip(lum / 40, 0.5, 1.6)[..., None]; boot = np.asarray((24, 24, 27), float) * lum_s; white = np.asarray((228, 226, 220), float)
    top = shoe & (y > 0.045) & (np.abs(dx) < 0.017) & (z > 0.035) & (z < 0.115); lace = top & ((z % 0.02) < 0.007); eyelet = shoe & (y > 0.04) & (np.abs(np.abs(dx) - 0.02) < 0.0035) & (z > 0.035) & (z < 0.115) & ((z % 0.02) < 0.007)
    side = shoe & (np.abs(dx) > 0.022) & (y > 0.022) & (y < 0.075); flash = side & (np.abs((z - 0.0) - (y - 0.022) * 1.5) < 0.011) & (z > -0.03); tab = shoe & (z < -0.066) & (y > 0.035) & (y < 0.075) & (np.abs(dx) < 0.018)
    mid = shoe & (y > 0.009) & (y < 0.021); outsole = shoe & (y <= 0.009); under_ = shoe & (y < 0.004)
    studs = np.zeros((N, N), bool)
    for sz, sx in ((0.165, 0.0), (0.125, 0.03), (0.125, -0.03), (0.075, 0.032), (0.075, -0.032), (-0.04, 0.024), (-0.04, -0.024), (-0.075, 0.0)): studs |= under_ & (np.hypot(z - sz, dx - sx) < 0.011)
    sh = np.where(top[..., None], boot * 1.5, boot); sh = sh * (1 - 0.75 * soft(lace | eyelet)) + np.asarray((70, 70, 74), float) * 0.75 * soft(lace | eyelet)
    sh = np.where(mid[..., None], white * 0.94, sh); sh = np.where(outsole[..., None], np.asarray((38, 36, 36), float), sh); sh = np.where(studs[..., None], np.asarray((176, 178, 184), float), sh)
    H += 1.5 * lace + 0.8 * eyelet + 0.5 * mid + 2.0 * studs 
    out[:24, :24] = col                                                                              # the waistband's flat colour
    out = np.where(shoe[..., None], sh, np.where(hands[..., None], a, out)); ok = cov.copy(); ok[:24, :24] = True; return Image.fromarray(np.clip(spread(out, ok), 0, 255).astype(np.uint8)), H


def bump(im, H, k=2.2):
    """raise the painted details in a normal map (height H, in the map's own texels)"""
    n = np.asarray(im.convert('RGB'), float) / 127.5 - 1; s = n.shape[0] / H.shape[0]; h = nd.zoom(nd.gaussian_filter(H, 1.0 / max(s, 0.25)), s, order=1) if s != 1 else nd.gaussian_filter(H, 1.0)
    n[..., 0] -= k * nd.sobel(h, 1) / 8; n[..., 1] -= k * nd.sobel(h, 0) / 8; n /= np.linalg.norm(n, axis=-1, keepdims=True); return Image.fromarray(np.clip((n + 1) * 127.5, 0, 255).astype(np.uint8))


# ------------------------------------------------------------------------------------------------ writing
def write(path, src, items, extras):
    """items: (node name, [primitives], skinned?, node transform or None, parent name or None). Bones and the skin come from src."""
    keep = [i for i, n in enumerate(src.j['nodes']) if 'mesh' not in n]; nm = {o: k for k, o in enumerate(keep)}; nodes = []
    for i in keep: n = dict(src.j['nodes'][i]); n['children'] = [nm[c] for c in n.get('children', []) if c in nm]; n = {k: v for k, v in n.items() if v != []}; nodes.append(n)
    js = dict(asset=dict(version='2.0', generator='build_team.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, nodes=nodes, meshes=[], materials=[], accessors=[], bufferViews=[]); buf = b''
    def add(a, ty, target=None, norm=False, mm=False, stride=None):
        nonlocal buf; ct = {np.dtype(v): k for k, v in CT.items()} | {np.dtype(np.int8): 5120}; buf += b'\0' * (-len(buf) % 4); bv = dict(buffer=0, byteOffset=len(buf), byteLength=a.nbytes); buf += a.tobytes()
        if target: bv['target'] = target
        if stride: bv['byteStride'] = stride
        js['bufferViews'].append(bv); q = dict(bufferView=len(js['bufferViews']) - 1, componentType=ct[a.dtype], count=a.size if ty == 'SCALAR' else len(a), type=ty)
        if norm: q['normalized'] = True
        if mm: q['min'], q['max'] = a.min(0).tolist(), a.max(0).tolist()
        js['accessors'].append(q); return len(js['accessors']) - 1
    sk = src.j['skins'][0]; js['skins'] = [dict(joints=[nm[i] for i in sk['joints']], inverseBindMatrices=add(src.acc(sk['inverseBindMatrices']), 'MAT4'))]
    if 'skeleton' in sk: js['skins'][0]['skeleton'] = nm[sk['skeleton']]
    roots = [nm[i] for i in src.j['scenes'][0]['nodes'] if i in nm]
    for name, prs, skinned, xf, parent in items:
        out = []
        for p in prs:
            nn = np.zeros((len(p['NORMAL']), 4), np.int8); nn[:, :3] = np.round(np.clip(p['NORMAL'], -1, 1) * 127); at = dict(POSITION=add(p['POSITION'].astype(np.float32), 'VEC3', 34962, mm=True), NORMAL=add(nn, 'VEC3', 34962, True, stride=4))
            if 'TEXCOORD_0' in p: at['TEXCOORD_0'] = add(p['TEXCOORD_0'].astype(np.float32), 'VEC2', 34962)
            if skinned:
                w = p['WEIGHTS_0'].astype(float); w = np.round(w / w.sum(1, keepdims=True) * 255).astype(int); w[np.arange(len(w)), w.argmax(1)] += 255 - w.sum(1); at['JOINTS_0'] = add(p['JOINTS_0'].astype(np.uint8), 'VEC4', 34962); at['WEIGHTS_0'] = add(w.astype(np.uint8), 'VEC4', 34962, True)
            if p['mat'] not in [m['name'] for m in js['materials']]: js['materials'].append(dict(name=p['mat']))
            out.append(dict(attributes=at, indices=add(p['I'].astype(np.uint16).ravel(), 'SCALAR', 34963), material=[m['name'] for m in js['materials']].index(p['mat'])))
        js['meshes'].append(dict(name=name, primitives=out)); n = dict(name=name, mesh=len(js['meshes']) - 1, **(xf or {}))
        if skinned: n['skin'] = 0
        js['nodes'].append(n); i = len(js['nodes']) - 1
        if parent: next(q for q in js['nodes'] if q.get('name') == parent).setdefault('children', []).append(i)
        else: roots.append(i)
    js['scenes'] = [dict(nodes=roots, extras=extras)]; js['buffers'] = [dict(byteLength=len(buf))]; h = json.dumps(js, separators=(',', ':')).encode(); h += b' ' * (-len(h) % 4); buf += b'\0' * (-len(buf) % 4)
    open(path, 'wb').write(struct.pack('<4sII', b'glTF', 2, 28 + len(h) + len(buf)) + struct.pack('<I4s', len(h), b'JSON') + h + struct.pack('<I4s', len(buf), b'BIN\0') + buf); print('wrote', path, os.path.getsize(path) // 1024, 'KB')


def main():
    rb, props, scan = Glb(os.path.join(MODELS, 'players_rb.glb')), Glb(os.path.join(MODELS, 'players.glb')), Glb(scan_file('glove_scan.glb'))
    body = {n: list(rb.prims(n)) for n in ('rb_lower', 'rb_upperA', 'rb_upperB')}; pick = lambda n, m: next(p for p in body[n] if p['mat'] == m); lower = body['rb_lower'][0]
    raw = {v: [dict(p, POSITION=p['POSITION'].copy()) for p in body['rb_upper' + v] if p['mat'] == 'rb_upper' + v] for v in 'AB'}; rawl = [dict(lower, POSITION=lower['POSITION'].copy())]
    body['rb_lower'].append(waist(lower, [pick('rb_upperA', 'rb_upperA'), pick('rb_upperB', 'rb_upperB')]))
    helm = list(rb.prims('rb_helmet')); hn = next(n for n in rb.j['nodes'] if n.get('name') == 'rb_helmet'); hw = np.array([[-0.11, 1.62, -0.10], [0.11, 1.84, 0.21]])
    # helmet in bind space, through its chain of nodes
    par = {c: i for i, n in enumerate(rb.j['nodes']) for c in n.get('children', [])}; i = rb.j['nodes'].index(hn); X = np.eye(4)
    while i is not None:
        n = rb.j['nodes'][i]; x, y, z, w = n.get('rotation', [0, 0, 0, 1]); m = np.eye(4); m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * n.get('scale', [1, 1, 1]); m[:3, 3] = n.get('translation', [0, 0, 0]); X = m @ X; i = par.get(i)
    hw = np.concatenate([p['POSITION'] for p in helm]) @ X[:3, :3].T + X[:3, 3]; print('helmet', hw.min(0).round(3), hw.max(0).round(3))
    for v in 'AB': tuck(pick('rb_upper' + v, 'rb_head' + v), hw, rb.image('head' + v))
    items = [(n, p, True, None, None) for n, p in body.items()] + [('rb_helmet', helm, False, {k: hn[k] for k in ('translation', 'rotation', 'scale') if k in hn}, 'Bip01 Head')]
    items += [('cap' + v, [cap(pick('rb_upper' + v, 'rb_head' + v))], False, None, None) for v in 'AB']
    items += [(n, list(props.prims(n)), False, None, None) for n in ('bat', 'ball', 'seam')] + [('glove', [dict(p, mat='glove') for p in scan.prims('glove_scan')], False, None, None)]
    # joints of the simple pose rig, in rest position; the glove's pocket
    rest, nodes = {}, props.j['nodes']; pp = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}
    for i, n in enumerate(nodes):
        if n['name'] in ('pelvis', 'torso', 'head') or n['name'][:-2] in ('sh', 'el', 'hand', 'hip', 'kn', 'toe'):
            chain = []; k = i
            while k is not None: chain.append(nodes[k]); k = pp.get(k)
            v = np.zeros(3)
            for q in chain:
                x, y, z, w = q.get('rotation', [0, 0, 0, 1]); u = np.array([x, y, z]); v = v + 2 * np.cross(u, np.cross(u, v) + w * v) + np.array(q.get('translation', [0, 0, 0]))
            rest[n['name']] = v.round(5).tolist()
    pocket = next(n for n in scan.j['nodes'] if n['name'] == 'pocket_scan')['translation']; write(os.path.join(MODELS, 'team.glb'), rb, items, dict(rest=rest, pocket=pocket)); print(rest)
    save = lambda im, n, q=84, s=None: (im.resize((s, s), Image.LANCZOS) if s else im).save(os.path.join(OUT_T, n + '.webp'), quality=q, method=6)
    HT = {}
    for kit in KITS:
        for v in 'AB':
            if (kit, v) in (('away', 'A'), ('ump', 'B')): continue                               # nobody wears these
            im, h = paint_upper(rb.image(f'upper{v}_{kit}'), raw[v], kit, v); save(im, f'upper{v}_{kit}'); HT.setdefault(f'upper{v}_n', h)
        im, h = paint_lower(rb.image('lower_' + kit), rawl, kit); save(im, 'lower_' + kit); HT.setdefault('lower_n', h)
    for v in 'AB': save(rb.image('head' + v), 'head' + v, 88)
    for n in ('lower_n', 'upperA_n', 'upperB_n', 'headA_n', 'headB_n'): save(bump(rb.image(n), HT[n]) if n in HT else rb.image(n), n, 80)
    save(cap_texture().convert('RGB'), 'cap', 80); # the scan's atlas is thousands of tiny islands on black: carry their colours outward, or the glove turns dark from a few metres away
    _, cov = positions(scan.prims('glove_scan'), 2048)
    for f, n, q in (('glove_scan.jpg', 'glove', 86), ('glove_scan_n.png', 'glove_n', 80)): save(Image.fromarray(spread(np.asarray(Image.open(scan_file(f)).convert('RGB')), nd.binary_erosion(cov))), n, q, 1024)
    print(sum(os.path.getsize(os.path.join(OUT_T, f)) for f in os.listdir(OUT_T)) // 1024, 'KB of textures')


main()
