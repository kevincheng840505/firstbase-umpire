"""The spectators: an atlas of people rendered from the CC0 MakeHuman assets in assets/mh_web.

16 people (columns) x 4 poses (rows, top to bottom: sitting, sitting forward, clapping, standing and cheering), RGBA, straight alpha.
The game draws them as one billboard per seat (see crowd in src/game.js); a cell is 1.1 m wide and 2.2 m high, feet at the bottom edge.

    python tools/blender/build_crowd.py [out.webp]      (pip install bpy numpy pillow scipy)
"""
import math
import os
import sys

import bpy
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh_assets  # noqa: E402
from build_realistic import axis_angle, lbs, rot_between, vnormals  # noqa: E402

COLS, CELL_W, CELL_H, PX = 16, 1.1, 2.2, 128
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'textures', 'crowd.webp')
TEX = os.path.join(mh_assets.A, 'textures')
X, Y, Z = np.eye(3)

SHIRTS = ['#a3232b', '#e9e6df', '#1f2f57', '#b12a30', '#24262b', '#d9d6cf', '#8f1f27', '#6d7f92',
          '#e4e0d6', '#a8262d', '#31517d', '#c9a24a', '#efece6', '#3c5a48', '#9d2229', '#55595f']
PANTS = ['#2a3346', '#1c1e23', '#55503f', '#2f3d58', '#77705f', '#23262d']
HAIR = ['#120e0c', '#1b1411', '#2b1d15', '#0f0d0d', '#3a281b']


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1)


def material(name, color, rough=0.85, tex=None, mix=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value = lin(color); p.inputs['Roughness'].default_value = rough
    if tex:
        n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(tex, check_existing=True)
        m.node_tree.links.new(n.outputs['Color'], p.inputs['Base Color'])
    return m


def mesh(name, P, T, mat, uv=None, at=0.0):
    """P: metres, y up, facing +Z -> Blender z up, facing -Y"""
    me = bpy.data.meshes.new(name); me.from_pydata([(p[0] + at, -p[2], p[1]) for p in P], [], T.tolist())
    if uv is not None:
        lay = me.uv_layers.new(name='UVMap'); vi = np.empty(len(me.loops), np.int64); me.loops.foreach_get('vertex_index', vi)
        u = uv[vi]; lay.data.foreach_set('uv', np.stack([u[:, 0], 1 - u[:, 1]], 1).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool)); me.materials.append(mat)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob


class Person:
    def __init__(self, base, i):
        r = np.random.default_rng(40 + i); self.i = i; self.base = base; self.r = r
        self.female = i % 5 in (1, 3); race = ['asian', 'asian', 'asian', 'caucasian', 'asian', 'african'][i % 6]
        others = {k: 0.0 for k in ('african', 'asian', 'caucasian')}; others[race] = 1.0
        body = {'gender': 0.0 if self.female else 1.0, 'age': float(r.uniform(0.45, 0.72)), 'muscle': 0.5, 'weight': float(r.uniform(0.42, 0.8)), 'race': others}
        self.P0 = base.morph(body); self.W0 = base.dense_weights(); self.race = race
        self.items = {k: mh_assets.Item(k) for k in ('toigo_basic_tucked_t-shirt', 'toigo_wool_pants', 'shoes05', 'short04')}
        self.H = np.array([base.point(self.P0, b['head']) for b in base.rig['bones']]); self.bi = {n: k for k, n in enumerate(base.bones)}
        self.cap = r.random() < 0.45

    def pose(self, kind):
        bones = self.base.rig['bones']; bi, H, r = self.bi, self.H, self.r; n = len(bones)
        want = {}                                   # bone -> world direction of the limb
        lean = {0: 0.02, 1: 0.42, 2: 0.10, 3: -0.05}[kind] + r.uniform(-0.05, 0.05)
        sit = kind != 3
        for s, sg in (('l', 1), ('r', -1)):
            def d(x, y, z): v = np.array([x * sg, y, z], float) + r.normal(0, 0.05, 3); return v / np.linalg.norm(v)
            if sit:
                want['thigh_' + s] = d(0.22, -0.05, 1); want['calf_' + s] = d(0.03, -1, -0.05 if kind != 1 else -0.25)
            else:
                want['thigh_' + s] = d(0.1, -1, 0.02); want['calf_' + s] = d(0.03, -1, -0.03)
            up, lo = {0: (d(0.22, -1, 0.25), d(-0.35, -0.35, 1)), 1: (d(0.25, -0.75, 0.7), d(-0.35, -0.1, 0.9)),
                      2: (d(0.3, -0.7, 0.75), d(-0.75, 0.75, 0.6)), 3: (d(0.45, 1, 0.12), d(0.05, 1, 0.1))}[kind]
            if kind == 3 and s == 'l' and self.i % 3 == 0: up, lo = d(0.35, -0.8, 0.4), d(-0.3, 0.7, 0.8)
            want['upperarm_' + s], want['lowerarm_' + s] = up, lo
        kids = {'thigh_': 'calf_', 'calf_': 'foot_', 'upperarm_': 'lowerarm_', 'lowerarm_': 'hand_'}
        R, N = [None] * n, [None] * n
        for k, b in enumerate(bones):
            p, nm = b['parent'], b['name']
            if p < 0: R[k], N[k] = np.eye(3), H[k]; continue
            N[k] = N[p] + R[p] @ (H[k] - H[p]); loc = R[p]
            if nm in ('spine_01', 'spine_02', 'spine_03'): loc = axis_angle(X, lean / 3) @ R[p]
            if nm == 'neck_01': loc = axis_angle(X, -lean * 0.8 + r.uniform(-0.12, 0.1)) @ axis_angle(Y, r.uniform(-0.45, 0.45)) @ R[p]
            if nm in want:
                c = H[bi[kids[nm[:-1]] + nm[-1]]] - H[k]; loc = rot_between(loc @ c, want[nm]) @ loc
            if nm.startswith('foot_'): loc = np.eye(3)
            R[k] = loc; N[k] = N[p] + R[p] @ (H[k] - H[p])
        return np.array(R), np.array(N)

    def build(self, kind, at):
        base = self.base; R, N = self.pose(kind); r = np.random.default_rng(900 + self.i)
        yaw = axis_angle(Y, r.uniform(-0.35, 0.35)); parts = []; hidden = np.zeros(base.N, bool)
        for it in self.items.values(): hidden[it.hides] = True
        T = base.indices[~hidden[base.source[base.indices]].any(1)]; Pb = lbs(self.P0, self.W0, R, self.H, N)
        parts.append(['skin', Pb[base.source], T, base.uv])
        for nm, it in self.items.items():
            q = lbs(it.fit(self.P0), it.skin(self.W0), R, self.H, N); parts.append([nm, q[it.source], it.indices, it.uv])
        k = (1.62 if self.female else 1.73) / (self.P0[:, 1].max() - self.P0[:, 1].min())
        floor = min(p[1][p[2]][..., 1].min() for p in parts); mid = N[self.bi['pelvis']] * np.array([1, 0, 0])
        tf = lambda p: ((p - mid) * k - np.array([0, floor * k, 0])) @ yaw.T
        i = self.i; hd = self.bi['head']
        mats = {'skin': material('skin', '#c08a68', 0.55, os.path.join(TEX, f'skin_young_{self.race}_male.jpg')), 'toigo_basic_tucked_t-shirt': material('shirt', SHIRTS[i]),
                'toigo_wool_pants': material('pants', PANTS[i % 6]), 'shoes05': material('shoe', '#d8d6d0' if i % 2 else '#1a1a1c'), 'short04': material('hair', HAIR[i % 5], 0.6)}
        for nm, P, T, uv in parts: mesh(nm, tf(P), T, mats[nm], uv if nm == 'skin' else None, at)
        # long hair and caps are shells grown from the head itself
        head = self.W0[:, hd] > 0.9; top = self.P0[head][:, 1].max(); size = top - self.H[hd][1]; c = self.H[hd] + np.array([0, size * 0.55, 0])
        def shell(sel, grow, mat):
            keep = np.zeros(base.N, bool); keep[np.nonzero(sel)[0]] = True; T = base.indices[keep[base.source[base.indices]].all(1)]
            if len(T): q = self.P0 + (self.P0 - c) * grow; mesh('shell', tf(lbs(q, self.W0, R, self.H, N)[base.source]), T, mat, None, at)
        d = self.P0 - c
        if self.female: shell((self.W0[:, hd] + self.W0[:, self.bi['neck_01']] > 0.8) & ((d[:, 2] < -0.05 * size) | (d[:, 1] > 0.45 * size)), 0.16, mats['short04'])
        if self.cap:
            cm = material('cap', ['#a3232b', '#1f2f57', '#17181b'][i % 3], 0.8); shell(head & (d[:, 1] > 0.22 * size), 0.2, cm)
            a = np.linspace(-1.15, 1.15, 12); ring = np.stack([np.sin(a) * 0.62, np.full(12, 0.30), np.cos(a) * 0.72], 1) * size; out = ring + np.stack([np.sin(a) * 0.12, np.full(12, -0.10), np.cos(a) * 0.62], 1) * size
            q = np.concatenate([ring, out]) + c; F = np.array([(j, j + 1, j + 13) for j in range(11)] + [(j, j + 13, j + 12) for j in range(11)])
            W = np.zeros((24, self.W0.shape[1])); W[:, hd] = 1; mesh('brim', tf(lbs(q, W, R, self.H, N)), F, cm, None, at)


def main():
    base = mh_assets.Base(); rows = []; people = [Person(base, i) for i in range(COLS)]; tmp = os.path.join(ROOT, 'build'); os.makedirs(tmp, exist_ok=True)
    for kind in range(4):
        for o in list(bpy.data.objects): bpy.data.objects.remove(o)
        for p in people: p.build(kind, (p.i + 0.5 - COLS / 2) * CELL_W)
        sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24; sc.cycles.use_denoising = True; sc.render.film_transparent = True
        sc.render.resolution_x, sc.render.resolution_y = COLS * PX, int(PX * CELL_H / CELL_W); sc.view_settings.view_transform = 'Standard'
        w = bpy.data.worlds.new('w'); w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.75, 0.85, 1, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.55; sc.world = w
        for rot, e in (((0.75, 0, 0.5), 2.2), ((0.85, 0, -0.75), 1.3)):       # the floodlights: high, from both sides of the field
            l = bpy.data.lights.new('l', 'SUN'); l.energy = e; l.angle = 0.2; o = bpy.data.objects.new('l', l); o.rotation_euler = rot; sc.collection.objects.link(o)
        cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = COLS * CELL_W; o = bpy.data.objects.new('c', cam); el = math.radians(8); o.location = (0, -20 * math.cos(el), CELL_H / 2 - 20 * math.sin(el)); o.rotation_euler = (math.pi / 2 + el, 0, 0); sc.collection.objects.link(o); sc.camera = o
        sc.render.filepath = os.path.join(tmp, f'crowd{kind}.png'); bpy.ops.render.render(write_still=True); rows.append(np.array(Image.open(sc.render.filepath).convert('RGBA')))
    A = np.concatenate(rows, 0)
    # bleed the colours into the transparent texels so mipmaps have no dark fringe
    from scipy.ndimage import distance_transform_edt
    ij = distance_transform_edt(A[..., 3] < 200, return_distances=False, return_indices=True); A[..., :3] = A[ij[0], ij[1], :3]
    Image.fromarray(A).save(OUT, quality=86, method=6); print('saved', OUT, A.shape)


main()
