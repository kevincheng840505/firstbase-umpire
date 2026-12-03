"""Reader for the CC0 MakeHuman assets in assets/mh_web (numpy only, no Blender).

UVs are returned in glTF convention (v = 0 at the top row of the image).

The files are the web export of MakeHuman's CC0 system and community assets made by the MIT-licensed
VRM Avatar Maker (github.com/ffunch/vrm-avatar-maker): the hm08 base mesh, macro targets, the default
rig's skin weights, and worn items (.mhclo fitting data + render mesh + UVs). This module ports the
few lines of their loader that we need: unpack the binary layouts, morph the body from the macro
sliders, fit items to the morphed body.

Units are MakeHuman's decimetres, y up, +x = the character's left, +z = forward.
"""
import gzip
import json
import os

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
A = os.path.join(ROOT, 'assets', 'mh_web')
TYPED = {'f': np.float32, 'I': np.uint32, 'h': np.int16, 'H': np.uint16}


def _json(p):
    with open(os.path.join(A, p)) as f:
        return json.load(f)


def _bin(p):
    with gzip.open(os.path.join(A, p + '.gz')) as f:
        return bytearray(f.read())


def _unplane(buf, layout):
    for off, count, _kind, *flag in layout.values():
        if not flag or flag[0] not in ('planes', 'xyz'):
            continue
        u8 = np.frombuffer(buf, np.uint8, count * 2, off)
        copy = u8.copy()
        lo, hi = copy[:count], copy[count:]
        out = np.empty(count * 2, np.uint8)
        if flag[0] == 'planes':
            out[0::2], out[1::2] = lo, hi
        else:  # all x, all y, all z -> x,y,z per vertex
            n = count // 3
            order = np.arange(count).reshape(3, n).T.ravel()  # vertex-major index into plane order
            out[0::2], out[1::2] = lo[order], hi[order]
        buf[off:off + count * 2] = out.tobytes()
    return buf


def _view(buf, spec):
    off, count, kind = spec[:3]
    return np.frombuffer(buf, TYPED[kind], count, off)


def _sparse(buf, layout, name):
    gaps = _view(buf, layout[name + ':g']).astype(np.int64)
    idx = np.cumsum(gaps) - 1
    return idx, _view(buf, layout[name + ':d']).reshape(-1, 3).astype(np.float64)


class Base:
    def __init__(self):
        info = _json('base.json')
        b = _unplane(_bin('base.bin'), info['layout'])
        L = info['layout']
        self.N = info['vertexCount']
        self.rest = _view(b, L['positions']).reshape(-1, 3).astype(np.float64)
        self.source = _view(b, L['source']).astype(np.int64)        # render vertex -> base vertex
        self.uv = _view(b, L['uv']).reshape(-1, 2).astype(np.float64)
        self.uv[:, 1] = 1 - self.uv[:, 1]   # OBJ convention (v up) -> glTF (v down)
        self.indices = _view(b, L['indices']).reshape(-1, 3).astype(np.int64)
        m = _json('macros.json')
        mb = _unplane(_bin('macros.bin'), m['layout'])
        self.quant = m['quant']
        self.macro = m['macro']
        self.targets = {n: _sparse(mb, m['layout'], n) for n in m['targets'] if n + ':g' in m['layout']}
        self.rig = _json('rig.json')
        sb = _unplane(_bin('skin.bin'), self.rig['layout'])
        self.joints = _view(sb, self.rig['layout']['joints']).reshape(-1, 4).astype(np.int64)
        self.weights = _view(sb, self.rig['layout']['weights']).reshape(-1, 4).astype(np.float64)
        self.bones = [b_['name'] for b_ in self.rig['bones']]

    # MakeHuman macro sliders (port of MPFB's target stack)
    def _components(self, name, value):
        out = []
        for p in self.macro['macrotargets'][name]['parts']:
            if p['lowest'] < value < p['highest']:
                pct = (value - p['lowest']) / (p['highest'] - p['lowest'])
                if p.get('low'):
                    out.append((p['low'], 1 - pct))
                if p.get('high'):
                    out.append((p['high'], pct))
        return out

    def morph(self, body):
        c = {k: self._components(k, body[k]) for k in ('gender', 'age', 'muscle', 'weight')}
        race = body['race']; s = sum(race.values()) or 1
        stack = []
        for r, rw in race.items():
            for a, aw in c['age']:
                for g, gw in c['gender']:
                    stack.append((f'{r}-{g}-{a}', rw / s * gw * aw))
        for g, gw in c['gender']:
            for a, aw in c['age']:
                for mu, mw in c['muscle']:
                    for we, ww in c['weight']:
                        stack.append((f'universal-{g}-{a}-{mu}-{we}', gw * aw * mw * ww))
        P = self.rest.copy()
        for name, w in stack:
            if w > 0.01 and name in self.targets:
                idx, d = self.targets[name]
                P[idx] += d * w * self.quant
        return P

    def dense_weights(self):
        W = np.zeros((self.N, len(self.bones)))
        np.add.at(W, (np.repeat(np.arange(self.N), 4), self.joints.ravel()), self.weights.ravel())
        return W / np.maximum(W.sum(1, keepdims=True), 1e-9)

    def point(self, P, spec):
        if 'cube' in spec:
            return P[self.rig['cubes'][spec['cube']]].mean(0)
        return P[spec['mean']].mean(0)


class Item:
    def __init__(self, item_id):
        self.info = _json(f'items/{item_id}.json')
        b = _unplane(_bin(f'items/{item_id}.bin'), self.info['layout'])
        L = self.info['layout']
        self.id = item_id
        self.source = _view(b, L['source']).astype(np.int64)     # render vertex -> proxy vertex
        self.uv = _view(b, L['uv']).reshape(-1, 2).astype(np.float64)
        self.uv[:, 1] = 1 - self.uv[:, 1]
        self.indices = _view(b, L['indices']).reshape(-1, 3).astype(np.int64)
        self.refs = _view(b, L['refs']).reshape(-1, 3).astype(np.int64)
        self.w = _view(b, L['weights']).reshape(-1, 3).astype(np.float64)
        self.off = _view(b, L['offsets']).reshape(-1, 3).astype(np.float64)
        self.hides = _view(b, L['delete']).astype(np.int64)
        self.texture = self.info['texture']

    def fit(self, P):
        """.mhclo fitting: weighted sum of 3 base vertices + offset scaled by the body's size."""
        sc = self.info['scale']
        s = np.ones(3)
        for k, axis in enumerate('xyz'):
            if sc.get(axis):
                a, b, ref = sc[axis]
                s[k] = abs(P[a, k] - P[b, k]) / ref
        return (self.w[:, :, None] * P[self.refs]).sum(1) + self.off * s

    def skin(self, Wbase):
        # .mhclo weights can be negative (extrapolation): clip, or skinning stretches spikes out of the mesh
        W = np.maximum((self.w[:, :, None] * Wbase[self.refs]).sum(1), 0)
        return W / np.maximum(W.sum(1, keepdims=True), 1e-9)
