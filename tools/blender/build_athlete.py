"""Realistic baseball player for SAFE or OUT, built in Blender from the CC0 MakeHuman base mesh.

Steps
  1. read the MakeHuman hm08 base mesh + a few macro targets (male, athletic, ideal proportions)
  2. find the joints from MakeHuman's joint helper groups, scale to a 1.86 m athlete
  3. skin weights by distance to the bone segments, then re-pose A-pose -> arms and legs hanging straight
  4. paint the uniform onto the body (jersey, belt, pants, socks, cleats, skin, hair), loosen the cloth
     (smooth + inflate) so it reads as fabric
  5. build the cap, batting helmet, first-baseman's mitt, bat and ball sized to this head and hand
  6. export assets/models/players.glb (skinned mesh + armature + accessories) and assets/blender/players.blend

Bone names are the game's joint names; the game rebuilds its own bones at the exported rest positions.
"""
import math
import os

import numpy as np
import bpy  # noqa: F401
import bmesh

from build_models import (B, OUT_B, OUT_M, ROOT, ellipse, export, lathe, loft, mat, new_obj, reset_scene,
                          stack, tube, _mats)

MH = os.path.join(ROOT, 'assets', 'makehuman')
HEIGHT = 1.86

TARGETS = {  # MakeHuman macro targets and weights
    'macrodetails/caucasian-male-young': 0.34,
    'macrodetails/asian-male-young': 0.33,
    'macrodetails/african-male-young': 0.33,
    'macrodetails/universal-male-young-maxmuscle-averageweight': 0.55,
    'macrodetails/universal-male-young-averagemuscle-minweight': 0.2,
    'macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions': 0.7,
}

BONES = [  # name, parent, head joint, tail joint
    ('pelvis', None, 'pelvis', 'waist'),
    ('torso', 'pelvis', 'waist', 'neck'),
    ('head', 'torso', 'neck', 'crown'),
    ('sh_L', 'torso', 'l-shoulder', 'l-elbow'), ('el_L', 'sh_L', 'l-elbow', 'l-hand'), ('hand_L', 'el_L', 'l-hand', 'l-fingertip'),
    ('sh_R', 'torso', 'r-shoulder', 'r-elbow'), ('el_R', 'sh_R', 'r-elbow', 'r-hand'), ('hand_R', 'el_R', 'r-hand', 'r-fingertip'),
    ('hip_L', 'pelvis', 'l-upper-leg', 'l-knee'), ('kn_L', 'hip_L', 'l-knee', 'l-ankle'),
    ('hip_R', 'pelvis', 'r-upper-leg', 'r-knee'), ('kn_R', 'hip_R', 'r-knee', 'r-ankle'),
]
FOOT = {'L': ('l-ankle', 'l-toe'), 'R': ('r-ankle', 'r-toe')}


# ----------------------------------------------------------------------------- mesh + joints
def read_obj():
    V, groups = [], {}
    cur = None
    with open(os.path.join(MH, 'base.obj')) as f:
        for line in f:
            if line.startswith('v '):
                V.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('g '):
                cur = line.split()[1]
            elif line.startswith('f '):
                groups.setdefault(cur, []).append([int(t.split('/')[0]) - 1 for t in line.split()[1:]])
    return np.array(V), groups


def apply_targets(V):
    z = np.load(os.path.join(MH, 'targets_subset.npz'))
    for k, w in TARGETS.items():
        idx = z[k + '.index'].astype(np.int64)
        V[idx] += w * z[k + '.vector'].astype(np.float64) / 1000.0
    return V


def joint(V, groups, name):
    ids = np.unique(np.concatenate([np.array(f) for f in groups['joint-' + name]]))
    return V[ids].mean(0)


def seg_dist(P, a, b):
    ab = b - a
    t = np.clip(((P - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(P - (a + t[:, None] * ab), axis=1), t


def rot_between(u, v):
    u = u / np.linalg.norm(u); v = v / np.linalg.norm(v)
    c = np.cross(u, v); s = np.linalg.norm(c); d = float(u @ v)
    if s < 1e-9:
        return np.eye(3)
    k = c / s
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    ang = math.atan2(s, d)
    return np.eye(3) + math.sin(ang) * K + (1 - math.cos(ang)) * K @ K


def vertex_normals(P, F):
    N = np.zeros_like(P)
    for q in (F[:, [0, 1, 2]], F[:, [0, 2, 3]]):
        n = np.cross(P[q[:, 1]] - P[q[:, 0]], P[q[:, 2]] - P[q[:, 0]])
        for i in range(3):
            np.add.at(N, q[:, i], n)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)


def neighbours(n, F):
    E = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 3]], F[:, [3, 0]]])
    E = np.concatenate([E, E[:, ::-1]])
    return E


def laplacian(P, E, mask, iters=3, lam=0.5):
    P = P.copy()
    for _ in range(iters):
        S = np.zeros_like(P); C = np.zeros(len(P))
        np.add.at(S, E[:, 0], P[E[:, 1]]); np.add.at(C, E[:, 0], 1)
        avg = S / np.maximum(C, 1)[:, None]
        P[mask] += lam * (avg[mask] - P[mask])
    return P


def build():
    reset_scene()
    _mats.clear()
    V, groups = read_obj()
    V = apply_targets(V)
    J = {n: joint(V, groups, n) for n in ['pelvis', 'spine-3', 'neck', 'head', 'l-eye', 'r-eye', 'ground',
                                          'l-shoulder', 'l-elbow', 'l-hand', 'r-shoulder', 'r-elbow', 'r-hand',
                                          'l-upper-leg', 'l-knee', 'l-ankle', 'r-upper-leg', 'r-knee', 'r-ankle',
                                          'l-finger-3-4', 'r-finger-3-4', 'l-toe-1-3', 'r-toe-1-3']}
    F = np.array(groups['body'])
    used = np.unique(F)
    remap = -np.ones(len(V), dtype=np.int64); remap[used] = np.arange(len(used))
    F = remap[F]
    P = V[used].copy()
    ground = J['ground'][1]
    scale = HEIGHT / (P[:, 1].max() - ground)
    tf = lambda p: (p - np.array([0, ground, 0])) * scale
    P = tf(P)
    J = {k: tf(v) for k, v in J.items()}
    J['waist'] = J['spine-3']
    J['crown'] = np.array([0, P[:, 1].max(), J['head'][2]])
    for s in 'lr':
        J[s + '-fingertip'] = J[s + '-finger-3-4']
        J[s + '-toe'] = J[s + '-toe-1-3']

    # --- skin weights (distance to bone segments, smooth falloff, 3 influences)
    names = [b[0] for b in BONES] + ['foot_L', 'foot_R']
    segs = [(J[b[2]], J[b[3]]) for b in BONES] + [(J[FOOT['L'][0]], J[FOOT['L'][1]]), (J[FOOT['R'][0]], J[FOOT['R'][1]])]
    D = np.stack([seg_dist(P, a, b)[0] for a, b in segs], 1)
    dmin = D.min(1, keepdims=True)
    W = np.where(D < dmin + 0.045, (1.0 / (D + 0.012)) ** 5, 0.0)
    top = np.argsort(-W, 1)[:, 3:]
    np.put_along_axis(W, top, 0.0, 1)
    W /= W.sum(1, keepdims=True)
    label = np.argmax(W, 1)

    # --- re-pose: arms and legs hanging straight down (the game's rest pose)
    R = {n: np.eye(3) for n in names}
    newJ = dict(J)
    for s in 'lr':
        S = s.upper()
        r1 = rot_between(J[s + '-elbow'] - J[s + '-shoulder'], np.array([0, -1, 0.0]))
        newJ[s + '-elbow'] = J[s + '-shoulder'] + r1 @ (J[s + '-elbow'] - J[s + '-shoulder'])
        fore = r1 @ (J[s + '-hand'] - J[s + '-elbow'])
        r2 = rot_between(fore, np.array([0, -1, 0.0])) @ r1
        newJ[s + '-hand'] = newJ[s + '-elbow'] + r2 @ (J[s + '-hand'] - J[s + '-elbow'])
        newJ[s + '-fingertip'] = newJ[s + '-hand'] + r2 @ (J[s + '-fingertip'] - J[s + '-hand'])
        R['sh_' + S] = r1; R['el_' + S] = r2; R['hand_' + S] = r2
        k = J[s + '-knee'] - J[s + '-upper-leg']
        r3 = rot_between(k, np.array([0, -1, 0.0]))
        newJ[s + '-knee'] = J[s + '-upper-leg'] + r3 @ k
        sh = r3 @ (J[s + '-ankle'] - J[s + '-knee'])
        r4 = rot_between(sh, np.array([0, -1, 0.0])) @ r3
        newJ[s + '-ankle'] = newJ[s + '-knee'] + r4 @ (J[s + '-ankle'] - J[s + '-knee'])
        newJ[s + '-toe'] = newJ[s + '-ankle'] + r4 @ (J[s + '-toe'] - J[s + '-ankle'])
        R['hip_' + S] = r3; R['kn_' + S] = r4; R['foot_' + S] = r4
    pivot = {n: J[h] for n, _, h, _ in BONES}
    pivot['foot_L'] = J['l-ankle']; pivot['foot_R'] = J['r-ankle']
    newpivot = {n: newJ[h] for n, _, h, _ in BONES}
    newpivot['foot_L'] = newJ['l-ankle']; newpivot['foot_R'] = newJ['r-ankle']
    Q = np.zeros_like(P)
    for i, n in enumerate(names):
        Q += W[:, i:i + 1] * ((P - pivot[n]) @ R[n].T + newpivot[n])
    # the straightened legs moved the feet: put the soles back on the ground
    Q[:, 1] -= Q[:, 1].min()
    J = newJ

    # --- relax the open MakeHuman hands into a loose grip
    lbl = np.array(names)[label]
    for S, sg in (('L', -1.0), ('R', 1.0)):
        s = S.lower()
        m = lbl == 'hand_' + S
        _, t = seg_dist(Q[m], J[s + '-hand'], J[s + '-fingertip'])
        knuck = J[s + '-hand'] + 0.42 * (J[s + '-fingertip'] - J[s + '-hand'])
        a = sg * 1.35 * np.clip((t - 0.42) / 0.35, 0, 1)
        d = Q[m] - knuck
        c, sn = np.cos(a), np.sin(a)
        Q[m] = knuck + np.stack([d[:, 0] * c - d[:, 1] * sn, d[:, 0] * sn + d[:, 1] * c, d[:, 2]], 1) * np.where(t > 0.42, 1, 0)[:, None] \
            + d * np.where(t > 0.42, 0, 1)[:, None]

    # --- uniform: classify faces by their centre so hems, collar and belt are clean lines
    order = ['skin', 'jersey', 'pants', 'belt', 'sock', 'shoe', 'hair']
    belt_y = J['waist'][1] - 0.03
    neck_y = J['neck'][1]
    eye = (J['l-eye'] + J['r-eye']) / 2
    lab_code = np.array([names.index(n) for n in lbl])
    flab = np.array(names)[np.array([np.bincount(r, minlength=len(names)).argmax() for r in lab_code[F]])]
    C = Q[F].mean(1)
    cx, cy, cz = C[:, 0], C[:, 1], C[:, 2]
    freg = np.full(len(F), 'skin', dtype=object)
    core = np.isin(flab, ['pelvis', 'torso'])
    freg[core & (cy >= belt_y)] = 'jersey'
    freg[core & (cy < belt_y)] = 'pants'
    freg[(core | np.isin(flab, ['hip_L', 'hip_R'])) & (np.abs(cy - belt_y) < 0.024)] = 'belt'
    front = cz > J['neck'][2] - 0.01
    collar = np.where(front, neck_y - 0.085 + 0.9 * np.abs(cx), neck_y - 0.03 + 0.5 * np.abs(cx))
    freg[np.isin(flab, ['torso', 'head']) & (cy > collar) & (np.abs(cx) < 0.11)] = 'skin'
    freg[(flab == 'head') & (cy < neck_y - 0.05)] = 'jersey'
    for S in 'LR':
        s = S.lower()
        fm = flab == 'sh_' + S
        _, t = seg_dist(C, J[s + '-shoulder'], J[s + '-elbow'])
        freg[fm & (t < 0.5)] = 'jersey'
        freg[flab == 'hip_' + S] = 'pants'
        _, t = seg_dist(C, J[s + '-knee'], J[s + '-ankle'])
        fm = flab == 'kn_' + S
        freg[fm & (t < 0.3)] = 'pants'
        freg[fm & (t >= 0.3)] = 'sock'
        freg[(fm | (flab == 'foot_' + S)) & (cy < J[s + '-ankle'][1] + 0.04)] = 'shoe'
        freg[flab == 'foot_' + S] = 'shoe'
    head = flab == 'head'
    hair = head & (((cy > eye[1] + 0.045) & (cz < eye[2] - 0.035)) | (cy > eye[1] + 0.085) |
                   ((cz < eye[2] - 0.11) & (cy > eye[1] - 0.02)))
    freg[hair] = 'hair'
    brow = head & (np.abs(cy - (eye[1] + 0.03)) < 0.007) & (cz > eye[2] - 0.012) & (np.abs(cx) > 0.012) & (np.abs(cx) < 0.062)
    freg[brow] = 'hair'
    fmat = np.array([order.index(r) for r in freg])

    # straighten the zig-zag hems: vertices on a border between two regions snap onto the hem line
    vreg = [set() for _ in range(len(Q))]
    for fi, f in enumerate(F):
        for v in f:
            vreg[v].add(freg[fi])
    for v, rs in enumerate(vreg):
        if {'belt', 'jersey'} <= rs:
            Q[v, 1] = belt_y + 0.024
        elif {'belt', 'pants'} <= rs:
            Q[v, 1] = belt_y - 0.024
        elif {'skin', 'jersey'} <= rs and lbl[v] in ('torso', 'head') and abs(Q[v, 0]) < 0.11:
            fr_ = Q[v, 2] > J['neck'][2] - 0.01
            Q[v, 1] = (neck_y - 0.085 + 0.9 * abs(Q[v, 0])) if fr_ else (neck_y - 0.03 + 0.5 * abs(Q[v, 0]))
        elif {'pants', 'sock'} <= rs or ({'skin', 'jersey'} <= rs and lbl[v].startswith('sh_')):
            S = lbl[v][-1]; s_ = S.lower()
            a, b = (J[s_ + '-knee'], J[s_ + '-ankle']) if 'sock' in rs else (J[s_ + '-shoulder'], J[s_ + '-elbow'])
            tt = 0.3 if 'sock' in rs else 0.5
            if lbl[v][:2] in ('kn', 'sh'):
                Q[v, 1] = (a + tt * (b - a))[1]

    # per-vertex cloth amount = average over the faces around it (smooth hem transitions)
    def per_vertex(vals):
        acc = np.zeros(len(Q)); cnt = np.zeros(len(Q))
        for i in range(4):
            np.add.at(acc, F[:, i], vals); np.add.at(cnt, F[:, i], 1)
        return acc / np.maximum(cnt, 1)
    is_ = lambda *k: np.isin(freg, k).astype(float)

    # --- cloth: smooth anatomy away, then loosen
    E = neighbours(len(Q), F)
    Q = laplacian(Q, E, per_vertex(is_('jersey', 'belt')) > 0.99, iters=8, lam=0.5)
    Q = laplacian(Q, E, per_vertex(is_('pants')) > 0.99, iters=10, lam=0.5)
    Q = laplacian(Q, E, per_vertex(is_('shoe')) > 0.99, iters=4, lam=0.5)
    N = vertex_normals(Q, F)
    infl = {'jersey': 0.012, 'belt': 0.019, 'pants': 0.02, 'sock': 0.004, 'shoe': 0.012, 'hair': 0.003, 'skin': 0.0}
    amt = per_vertex(np.array([infl[r] for r in freg]))
    Q += N * amt[:, None]
    Q[:, 1] -= min(0.0, Q[:, 1].min())
    shoe_v = per_vertex(is_('shoe')) > 0.5
    Q[shoe_v & (Q[:, 1] < 0.008), 1] = 0.0
    reg = freg

    # ---------------------------------------------------------------- Blender objects
    M = {k: mat(k, c, r) for k, c, r in [('skin', '#c9946c', 0.6), ('jersey', '#f1ece0', 0.85), ('pants', '#f1ece0', 0.85),
                                           ('belt', '#1c1c1c', 0.5), ('sock', '#b3262b', 0.8), ('shoe', '#16181c', 0.4),
                                           ('hair', '#1a1410', 0.9)]}
    # armature
    arm = bpy.data.armatures.new('rig')
    rig = bpy.data.objects.new('rig', arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for n, par, h, t in BONES:
        b = arm.edit_bones.new(n)
        b.head = B(*J[h]); b.tail = B(*J[t])
        if par:
            b.parent = eb[par]
        eb[n] = b
    for S in 'LR':
        s = S.lower()
        b = arm.edit_bones.new('toe_' + S)          # marker: front of the cleat sole
        tip = J[s + '-toe'].copy(); tip[1] = 0.0; tip[2] += 0.035
        b.head = B(*tip); b.tail = B(tip[0], tip[1] + 0.05, tip[2]); b.parent = eb['kn_' + S]
    nb = arm.edit_bones.new('num')                   # marker: jersey number on the back
    back = Q[F[reg == 'jersey'].ravel()]
    back = back[(np.abs(back[:, 0]) < 0.04) & (np.abs(back[:, 1] - (J['neck'][1] - 0.2)) < 0.03)]
    nz = back[:, 2].min() - 0.004 if len(back) else J['waist'][2] - 0.13
    nb.head = B(0, J['neck'][1] - 0.2, nz); nb.tail = B(0, J['neck'][1] - 0.15, nz); nb.parent = eb['torso']
    bpy.ops.object.mode_set(mode='OBJECT')

    bm = bmesh.new()
    vs = [bm.verts.new(B(*p)) for p in Q]
    for f, m in zip(F, fmat):
        face = bm.faces.new([vs[i] for i in f])
        face.material_index = int(m)
        face.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('athlete')
    bm.to_mesh(me); bm.free()
    for k in order:
        me.materials.append(M[k])
    body = bpy.data.objects.new('athlete', me)
    bpy.context.scene.collection.objects.link(body)
    # foot weights belong to the shin bone in the game rig
    Wg = W.copy()
    Wg[:, names.index('kn_L')] += Wg[:, names.index('foot_L')]
    Wg[:, names.index('kn_R')] += Wg[:, names.index('foot_R')]
    for i, n in enumerate(names[:len(BONES)]):
        vg = body.vertex_groups.new(name=n)
        nz_ = np.nonzero(Wg[:, i] > 1e-4)[0]
        for v in nz_:
            vg.add([int(v)], float(Wg[v, i]), 'REPLACE')
    body.parent = rig
    md = body.modifiers.new('rig', 'ARMATURE'); md.object = rig

    # ---------------------------------------------------------------- accessories (origins at joints)
    neck = J['neck']
    hv = Q[(lbl == 'head') & (Q[:, 1] > eye[1] - 0.01)] - neck
    crown = Q[(lbl == 'head') & (Q[:, 1] > eye[1] + 0.045)] - neck
    top = hv[:, 1].max()
    fr = hv[:, 2].max(); bk = hv[:, 2].min(); hw = np.abs(hv[:, 0]).max()
    ey = eye[1] - neck[1]; ez = eye[2] - neck[2]
    A = mat('accent', '#b3262b', 0.5); HM = mat('helmet', '#213a78', 0.2)
    cz = (fr + bk) / 2 - 0.004; rz = (fr - bk) / 2 + 0.012; rx = np.abs(crown[:, 0]).max() + 0.008
    b0 = ey + 0.035
    h_ = top - b0
    stack('cap', [(b0, rx, rz, cz), (b0 + 0.35 * h_, rx * 0.98, rz * 0.98, cz - 0.003), (b0 + 0.65 * h_, rx * 0.88, rz * 0.9, cz - 0.006),
                  (b0 + 0.88 * h_, rx * 0.62, rz * 0.66, cz - 0.009), (top + 0.004, rx * 0.2, rz * 0.2, cz - 0.01), (top + 0.006, 0.004, 0.004, cz - 0.01)],
          A, n=28, subdiv=1, closed_bottom=False, solidify=0.005)
    bm = bmesh.new(); rows = []
    for i in range(11):
        a = -1.25 + 2.5 * i / 10
        row = []
        for tt in (0.0, 0.5, 1.0):
            ext = tt * 0.075 * max(0.0, math.cos(a)) ** 1.3
            xr, zr = (rx + ext) * math.sin(a), cz + (rz + ext) * math.cos(a)
            row.append(bm.verts.new(B(xr, b0 + 0.004 - 0.02 * tt - 0.01 * (a / 1.25) ** 2 * tt, zr)))
        rows.append(row)
    for r0, r1 in zip(rows, rows[1:]):
        for j in range(2):
            bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
    new_obj('brim', bm, A, solidify=0.008, subdiv=1)
    lathe('button', [(top + 0.002, 0.01), (top + 0.01, 0.008), (top + 0.014, 0.001)], A, n=10)
    hb = ey - 0.01
    stack('helmet', [(hb - 0.03, rx + 0.016, rz + 0.02, cz - 0.012), (hb + 0.03, rx + 0.022, rz + 0.024, cz - 0.006),
                     (hb + 0.09, rx + 0.012, rz + 0.016, cz - 0.004), (top + 0.005, rx * 0.72, rz * 0.72, cz - 0.008),
                     (top + 0.02, 0.006, 0.006, cz - 0.01)], HM, n=28, subdiv=1, closed_bottom=False, solidify=0.01)
    from build_models import ellipsoid
    ellipsoid('earflap', (-(rx + 0.012), ey - 0.035, cz - 0.01), (0.03, 0.065, 0.065), HM, n=14, subdiv=1)
    bm = bmesh.new(); rows = []
    for i in range(9):
        a = -0.85 + 1.7 * i / 8
        rows.append([bm.verts.new(B((rx + 0.02 + tt * 0.055) * math.sin(a), hb + 0.03 - 0.012 * tt, cz + (rz + 0.022 + tt * 0.055) * math.cos(a)))
                     for tt in (0, 1)])
    for r0, r1 in zip(rows, rows[1:]):
        bm.faces.new((r0[0], r1[0], r1[1], r0[1]))
    new_obj('helmetbrim', bm, HM, solidify=0.01, subdiv=1)
    # eyes
    EW = mat('eyewhite', '#efeae2', 0.3); IR = mat('iris', '#2a1a10', 0.2)
    for S, e in (('L', J['l-eye']), ('R', J['r-eye'])):
        c = e - neck
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=14, v_segments=10, radius=0.0122)
        o = new_obj('eye' + S, bm, EW); o.location = B(c[0], c[1], c[2] + 0.0028)
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=8, radius=0.0052)
        o = new_obj('iris' + S, bm, IR); o.location = B(c[0], c[1], c[2] + 0.0102)

    # first-baseman's mitt on the left hand (hanging hand: fingers -Y, palm faces the body = -X)
    hand = J['l-hand']; tip = J['l-fingertip']
    G = mat('glove', '#7b4a24', 0.55); LC = mat('lace', '#3a2412', 0.7)
    L = (tip - hand)[1]  # negative
    rings = [ellipse(h, d, w, 0.012 + off, cx=-0.012, n=18, power=2.6) for h, d, w, off in
             [(0.03, 0.026, 0.05, 0.0), (-0.02, 0.04, 0.08, 0.004), (-0.09, 0.048, 0.1, 0.008), (-0.16, 0.044, 0.098, 0.01),
              (-0.22, 0.034, 0.075, 0.008), (-0.25, 0.016, 0.032, 0.004)]]
    loft('glove', rings, G, subdiv=1)
    tube('gloveLace', [(-0.012, -0.12 + 0.13 * math.sin(a), 0.012 + 0.1 * math.cos(a)) for a in [math.pi * (0.1 + 0.8 * i / 12) for i in range(13)]],
         0.005, LC, n=6)
    from build_models import ellipsoid as ell
    ell('gloveWeb', (-0.03, -0.06, 0.085), (0.01, 0.06, 0.03), LC, n=10)
    pocket = bpy.data.objects.new('pocket', None); bpy.context.scene.collection.objects.link(pocket)
    pocket.location = B(-0.06, -0.11, 0.02)

    # bat (origin = knob) and baseball (unchanged from the first model set)
    BAT = mat('bat', '#d9b77e', 0.45)
    lathe('bat', [(-0.01, 0.0), (0.0, 0.022), (0.012, 0.022), (0.02, 0.012), (0.3, 0.0135), (0.45, 0.022), (0.6, 0.031),
                  (0.8, 0.033), (0.845, 0.031), (0.855, 0.0)], BAT, n=20, subdiv=1)
    Rb = 0.045
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=Rb)
    new_obj('ball', bm, mat('ball', '#f5f3ec', 0.55))
    al = 0.44; pts = []
    for i in range(96):
        t = 2 * math.pi * i / 96
        x = (1 - al) * math.cos(t) + al * math.cos(3 * t); yy = (1 - al) * math.sin(t) - al * math.sin(3 * t)
        zz = 2 * math.sqrt(al * (1 - al)) * math.sin(2 * t)
        k = Rb * 1.01 / math.sqrt(x * x + yy * yy + zz * zz)
        pts.append((x * k, zz * k, yy * k))
    tube('seam', pts, 0.0028, mat('seam', '#c4232b', 0.6), n=5, closed=True)

    export(os.path.join(OUT_M, 'players.glb'), os.path.join(OUT_B, 'players.blend'))


if __name__ == '__main__':
    build()
