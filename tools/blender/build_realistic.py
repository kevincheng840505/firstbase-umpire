"""Photo-textured baseball players for SAFE or OUT, assembled in Blender from CC0 MakeHuman assets.

  1. morph the MakeHuman base mesh into an athletic young man (macro sliders)
  2. fit the worn items to it (.mhclo): tucked T-shirt (-> jersey), trousers (-> baseball pants),
     sneakers (-> cleats), short cropped hair, eyebrows, eyelashes, eyes
  3. re-pose with MakeHuman's own rig weights: arms and legs hanging straight, fingers relaxed
  4. collapse the 55 MakeHuman bones onto the game's 13 joints (+ markers)
  5. paint the uniform masks in UV space from 3D position: placket piping and buttons, collar and
     sleeve trim, pant side stripe; cut chest and back decal patches (the game draws team name and number)
  6. cap, batting helmet, belt, first baseman's mitt, bat and ball fitted to this body
  7. export assets/models/players.glb + assets/blender/players.blend

Skins: MakeHuman's CC0 photographic skin textures (asian, caucasian, african young male) all fit the
same body; the game picks one per player.
"""
import math
import os

import numpy as np
import bpy  # noqa: F401
import bmesh
from PIL import Image, ImageDraw, ImageFilter

import mh_assets
from build_models import B, OUT_B, OUT_M, ROOT, ellipse, ellipsoid, export, lathe, loft, mat, new_obj, reset_scene, tube, _mats

HEIGHT = 1.86
BODY = {'gender': 1.0, 'age': 0.5, 'muscle': 0.8, 'weight': 0.6, 'race': {'african': 0.33, 'asian': 0.34, 'caucasian': 0.33}}
ITEMS = ['toigo_basic_tucked_t-shirt', 'toigo_wool_pants', 'shoes05', 'short04', 'eyebrow001', 'eyelashes01', 'low-poly']
SLOT = {'toigo_basic_tucked_t-shirt': 'jersey', 'toigo_wool_pants': 'pants', 'shoes05': 'shoe', 'short04': 'hair',
        'eyebrow001': 'brow', 'eyelashes01': 'lash', 'low-poly': 'eyes'}
SKINS = {'asian': 'skin_young_asian_male.jpg', 'caucasian': 'skin_young_caucasian_male.jpg', 'african': 'skin_young_african_male.jpg'}
TEX = os.path.join(mh_assets.A, 'textures')
TMP = os.path.join(ROOT, 'build', 'tex')   # scratch images (packed into the .blend)

GAME = ['pelvis', 'torso', 'head', 'sh_L', 'el_L', 'hand_L', 'sh_R', 'el_R', 'hand_R', 'hip_L', 'kn_L', 'hip_R', 'kn_R']


def collapse(name):
    """MakeHuman bone -> list of (game bone, share)"""
    if name in ('Root', 'pelvis'):
        return [('pelvis', 1.0)]
    if name == 'spine_01':
        return [('pelvis', 0.55), ('torso', 0.45)]
    if name in ('spine_02', 'spine_03') or name.startswith('clavicle'):
        return [('torso', 1.0)]
    if name in ('neck_01', 'head') or name.startswith('eye_'):
        return [('head', 1.0)]
    S = name[-1].upper()
    if name.startswith('upperarm'):
        return [('sh_' + S, 1.0)]
    if name.startswith('lowerarm'):
        return [('el_' + S, 1.0)]
    if name.startswith('thigh'):
        return [('hip_' + S, 1.0)]
    if name.startswith(('calf', 'foot', 'ball')):
        return [('kn_' + S, 1.0)]
    return [('hand_' + S, 1.0)]  # hand + fingers


def rot_between(u, v):
    u = u / np.linalg.norm(u); v = v / np.linalg.norm(v)
    c = np.cross(u, v); s = np.linalg.norm(c); d = float(u @ v)
    if s < 1e-9:
        return np.eye(3)
    return axis_angle(c / s, math.atan2(s, d))


def axis_angle(k, a):
    k = k / np.linalg.norm(k)
    K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]])
    return np.eye(3) + math.sin(a) * K + (1 - math.cos(a)) * K @ K


def lbs(P, W, R, H, NH):
    out = np.zeros_like(P)
    for b in range(W.shape[1]):
        m = W[:, b] > 1e-6
        if m.any():
            out[m] += W[m, b:b + 1] * ((P[m] - H[b]) @ R[b].T + NH[b])
    return out


def vnormals(P, T):
    n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    N = np.zeros_like(P)
    for i in range(3):
        np.add.at(N, T[:, i], n)
    return N / (np.linalg.norm(N, axis=1, keepdims=True) + 1e-12)


def raster(uv, P, N, T, S):
    """per-texel 3D position / normal / coverage of a mesh laid out in UV space (glTF v: 0 = top row)"""
    pos = np.zeros((S, S, 3)); nor = np.zeros((S, S, 3)); cov = np.zeros((S, S), bool)
    X = uv * S
    for t in T:
        p = X[t]
        x0, y0 = np.floor(p.min(0)).astype(int); x1, y1 = np.ceil(p.max(0)).astype(int)
        x0, y0 = max(x0, 0), max(y0, 0); x1, y1 = min(x1, S - 1), min(y1, S - 1)
        if x1 < x0 or y1 < y0:
            continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        v0, v1 = p[1] - p[0], p[2] - p[0]
        den = v0[0] * v1[1] - v1[0] * v0[1]
        if abs(den) < 1e-12:
            continue
        dx, dy = gx - p[0][0], gy - p[0][1]
        b1 = (dx * v1[1] - v1[0] * dy) / den
        b2 = (v0[0] * dy - dx * v0[1]) / den
        b0 = 1 - b1 - b2
        e = -1.0 / S
        m = (b0 >= e) & (b1 >= e) & (b2 >= e)
        if not m.any():
            continue
        ys, xs = np.nonzero(m)
        ys += y0; xs += x0
        w = np.stack([b0[m], b1[m], b2[m]], 1)
        pos[ys, xs] = w @ P[t]; nor[ys, xs] = w @ N[t]; cov[ys, xs] = True
    return pos, nor, cov


def boundary_loops(T):
    E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1)
    u, c = np.unique(E, axis=0, return_counts=True)
    return u[c == 1]


def lum_texture(name, S=1024, lo=0.8, cov=None):
    """the garment's own fabric detail as a near-white greyscale (weave, folds, seams); outside the
    UV islands filled with the mean so mipmaps don't bleed dark seams"""
    im = Image.open(os.path.join(TEX, name)).convert('L').resize((S, S), Image.LANCZOS)
    a = np.asarray(im, np.float64)
    ref = a[cov] if cov is not None else a
    q1, q9 = np.percentile(ref, [3, 97])
    a = np.clip((a - q1) / max(q9 - q1, 1), 0, 1)
    a = lo + (1 - lo) * a
    if cov is not None:
        grown = np.asarray(Image.fromarray(cov.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9)), bool)
        inside = cov & ~np.asarray(Image.fromarray(~cov * np.uint8(255)).filter(ImageFilter.MaxFilter(5)), bool)
        a[~inside] = np.median(a[inside])
        a[~grown] = np.median(a[inside])
    return a


def save_img(arr, name, mode='L', quality=88):
    os.makedirs(TMP, exist_ok=True)
    path = os.path.join(TMP, name)
    a = np.clip(arr * 255 + 0.5, 0, 255).astype(np.uint8)
    im = Image.fromarray(a, mode)
    if name.endswith('.jpg'):
        im.save(path, quality=quality, optimize=True)
    else:
        im.save(path, optimize=True)
    return path


def tex_material(name, path, rough=0.7, alpha=False, color='#ffffff'):
    m = mat(name, color, rough)
    nt = m.node_tree
    img = bpy.data.images.load(path)
    img.name = os.path.basename(path)
    node = nt.nodes.new('ShaderNodeTexImage'); node.image = img
    p = nt.nodes.get('Principled BSDF')
    nt.links.new(node.outputs['Color'], p.inputs['Base Color'])
    if alpha:
        nt.links.new(node.outputs['Alpha'], p.inputs['Alpha'])
    return m


def mesh_object(name, P, uv, T, material, Wg=None, rig=None, smooth=True):
    me = bpy.data.meshes.new(name)
    verts = [B(*p) for p in P]
    me.from_pydata(verts, [], [tuple(int(i) for i in t) for t in T])
    me.update()
    if uv is not None:
        layer = me.uv_layers.new(name='UVMap')
        loops = np.array([l.vertex_index for l in me.loops])
        u = uv[loops]
        layer.data.foreach_set('uv', np.stack([u[:, 0], 1 - u[:, 1]], 1).ravel())
    for poly in me.polygons:
        poly.use_smooth = smooth
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if Wg is not None:
        for i, n in enumerate(GAME):
            vg = ob.vertex_groups.new(name=n)
            for v in np.nonzero(Wg[:, i] > 1e-4)[0]:
                vg.add([int(v)], float(Wg[v, i]), 'REPLACE')
        ob.parent = rig
        md = ob.modifiers.new('rig', 'ARMATURE'); md.object = rig
    return ob


def build():
    reset_scene()
    _mats.clear()
    base = mh_assets.Base()
    P0 = base.morph(BODY)
    W0 = base.dense_weights()
    bones = base.rig['bones']
    names = base.bones
    H = np.array([base.point(P0, b['head']) for b in bones])
    TL = np.array([base.point(P0, b['tail']) for b in bones])
    bi = {n: i for i, n in enumerate(names)}

    # ------------------------------------------------------------------ re-pose (FK on the MakeHuman rig)
    down = np.array([0, -1.0, 0])
    Lr = [np.eye(3) for _ in bones]
    R = [None] * len(bones); NH = [None] * len(bones)

    def solve():
        for i, b in enumerate(bones):
            p = b['parent']
            if p < 0:
                R[i] = Lr[i]; NH[i] = H[i]
            else:
                R[i] = R[p] @ Lr[i]; NH[i] = NH[p] + R[p] @ (H[i] - H[p])

    for s in 'lr':
        ua, la, hd = bi['upperarm_' + s], bi['lowerarm_' + s], bi['hand_' + s]
        Lr[ua] = rot_between(H[la] - H[ua], down)
        solve()
        Lr[la] = rot_between(R[ua] @ (H[hd] - H[la]), down)
        th, ca, ft = bi['thigh_' + s], bi['calf_' + s], bi['foot_' + s]
        Lr[th] = rot_between(H[ca] - H[th], down)
        solve()
        Lr[ca] = rot_between(R[th] @ (H[ft] - H[ca]), down)
        solve()
        Lr[ft] = (R[th] @ Lr[ca]).T          # keep the soles flat on the ground
    solve()
    # relaxed fingers: curl toward the palm (palm faces the thigh once the arm hangs)
    for s in 'lr':
        hd = bi['hand_' + s]
        side = 1.0 if s == 'l' else -1.0
        for f, amt in (('index', 1.0), ('middle', 1.05), ('ring', 1.1), ('pinky', 1.15), ('thumb', 0.45)):
            for k, a in ((1, 0.45), (2, 0.85), (3, 0.6)):
                i = bi[f'{f}_0{k}_{s}']
                fd = R[bones[i]['parent']] @ (TL[i] - H[i])
                fd /= np.linalg.norm(fd)
                n = np.array([-side, 0, 0.0]); n -= fd * (n @ fd); n /= np.linalg.norm(n)
                axis = np.cross(fd, n)
                Lr[i] = axis_angle(axis, a * amt)
                solve()
    solve()
    R = np.array(R); NH = np.array(NH)

    P = lbs(P0, W0, R, H, NH)
    J = NH.copy()

    # ------------------------------------------------------------------ meshes (base render mesh + items)
    items = [mh_assets.Item(i) for i in ITEMS]
    hidden = np.zeros(base.N, bool)
    for it in items:
        hidden[it.hides] = True
    T = base.indices
    T = T[~hidden[base.source[T]].any(1)]
    used = np.unique(T)
    remap = -np.ones(len(base.source), np.int64); remap[used] = np.arange(len(used))
    parts = {'body': dict(P=P[base.source[used]], uv=base.uv[used], T=remap[T], W=W0[base.source[used]])}
    for it in items:
        Pi = it.fit(P0)
        Wi = it.skin(W0)
        Qi = lbs(Pi, Wi, R, H, NH)
        parts[SLOT[it.id]] = dict(P=Qi[it.source], uv=it.uv, T=it.indices, W=Wi[it.source], tex=it.texture, src=it.source)

    # metres, feet on the ground, 1.86 m tall
    ground = parts['shoe']['P'][:, 1].min()
    top = max(parts['body']['P'][:, 1].max(), parts['hair']['P'][:, 1].max())
    k = HEIGHT / (top - ground)
    tf = lambda p: (p - np.array([0, ground, 0])) * k
    for pt in parts.values():
        pt['P'] = tf(pt['P'])
    J = tf(J); TLp = tf(NH + np.einsum('bij,bj->bi', R, TL - H))
    for pt in parts.values():
        G = np.zeros((len(pt['P']), len(GAME)))
        for b, n in enumerate(names):
            for g, share in collapse(n):
                G[:, GAME.index(g)] += pt['W'][:, b] * share
        pt['G'] = G / np.maximum(G.sum(1, keepdims=True), 1e-9)
        pt['N'] = vnormals(pt['P'], pt['T'])

    # the trousers and cleats cover the legs completely: drop the skin under them, or it pokes through
    # the cloth wherever the knee bends (dark patches on the back of the calves)
    bd = parts['body']
    leg = bd['G'][:, [GAME.index(g) for g in ('hip_L', 'kn_L', 'hip_R', 'kn_R')]].sum(1) > 0.9
    keep = ~leg[bd['T']].all(1)
    Tk = bd['T'][keep]; used = np.unique(Tk)
    re = -np.ones(len(bd['P']), np.int64); re[used] = np.arange(len(used))
    for key in ('P', 'uv', 'W', 'G', 'N'):
        bd[key] = bd[key][used]
    bd['T'] = re[Tk]

    # these cleats are high-tops whose collar reaches mid-calf and pokes through the trousers when the
    # knee bends: keep only what shows below the cuff
    sh_ = parts['shoe']
    hem = parts['pants']['P'][:, 1].min()
    keep = ~(sh_['P'][sh_['T']][..., 1] > hem + 0.05).all(1)
    print('shoe: cuff at %.3f m, top %.3f m, dropping %d of %d faces' % (hem, sh_['P'][:, 1].max(), (~keep).sum(), len(keep)))
    sh_['T'] = sh_['T'][keep]

    # pull the trousers' cuffs into the cleats a touch and lift any vertex below the ground
    for pt in parts.values():
        pt['P'][:, 1] = np.maximum(pt['P'][:, 1], 0.0)

    # ------------------------------------------------------------------ uniform masks (painted in UV space)
    S = 1024
    jer = parts['jersey']
    pos, nor, cov = raster(jer['uv'], jer['P'], jer['N'], jer['T'], S)
    neck = J[bi['neck_01']]; sh = J[bi['upperarm_l']]
    x, y, z = pos[..., 0], pos[..., 1], pos[..., 2]
    zc = J[bi['spine_03']][2]
    front = cov & (nor[..., 2] > 0.25) & (z > zc)
    # boundary loops: neck opening (highest), sleeves (|x| largest), waist hem (lowest)
    Eb = boundary_loops(jer['src'][jer['T']])          # welded: UV seams are not openings
    first = np.zeros(jer['src'].max() + 1, np.int64); first[jer['src'][::-1]] = np.arange(len(jer['src']))[::-1]
    Eb = first[Eb]
    tt_ = np.linspace(0, 1, 8)[:, None, None]
    BP = (jer['P'][Eb[:, 0]][None] * (1 - tt_) + jer['P'][Eb[:, 1]][None] * tt_).reshape(-1, 3)
    neck_v = BP[BP[:, 1] > sh[1] - 0.02]
    neck_v = neck_v[np.abs(neck_v[:, 0]) < 0.12]
    slv_v = BP[(np.abs(BP[:, 0]) > np.abs(sh[0]) + 0.02) & (BP[:, 1] > sh[1] - 0.35)]
    flat = pos[cov]

    from scipy.spatial import cKDTree

    def near(pts, r):
        return cKDTree(pts).query(flat)[0] if len(pts) else np.full(len(flat), np.inf)
    trim = np.zeros((S, S)); btn = np.zeros((S, S))
    tr = np.zeros(len(flat))
    dn = near(neck_v, 0); tr = np.maximum(tr, np.clip((0.016 - dn) / 0.004, 0, 1))
    ds = near(slv_v, 0); tr = np.maximum(tr, np.clip((0.026 - ds) / 0.004, 0, 1) * np.clip((ds - 0.008) / 0.003, 0, 1))
    trim[cov] = tr
    # placket: two piping lines down the front, buttons between them
    vneck_y = neck_v[:, 1].min() if len(neck_v) else neck[1] - 0.08
    hem_y = jer['P'][:, 1].min()
    onp = front & (y < vneck_y + 0.005) & (y > hem_y + 0.01)
    ax = np.abs(x)
    trim[onp] = np.maximum(trim[onp], np.clip(1 - np.abs(ax[onp] - 0.021) / 0.0035, 0, 1))
    for i in range(7):
        by = vneck_y - 0.03 - i * 0.085
        if by < hem_y + 0.03:
            break
        d = np.hypot(x - 0.0, y - by)
        btn[front] = np.maximum(btn[front], np.clip((0.0065 - d[front]) / 0.0015, 0, 1))
    lum = lum_texture(jer['tex'], S, cov=cov)
    # buttons sit on the fabric: soften the weave under them
    mask = np.stack([trim, btn, np.zeros_like(trim)], -1)
    mask = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6)), np.float64) / 255
    jer_lum = save_img(lum, 'jersey_fabric.jpg')
    jer_mask = save_img(mask, 'jersey_mask.png', 'RGB')

    pan = parts['pants']
    pos, nor, cov = raster(pan['uv'], pan['P'], pan['N'], pan['T'], S)
    nl = nor / (np.linalg.norm(nor, axis=-1, keepdims=True) + 1e-9)
    lat = cov & (pos[..., 0] * nl[..., 0] > 0) & (np.abs(nl[..., 0]) > 0.985) & (pos[..., 1] < J[bi['pelvis']][1] + 0.08)
    stripe = np.zeros((S, S)); stripe[lat] = 1.0
    stripe = np.asarray(Image.fromarray((stripe * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0)), np.float64) / 255
    pan_lum = save_img(lum_texture(pan['tex'], S, cov=cov), 'pants_fabric.jpg')
    pan_mask = save_img(np.stack([stripe, np.zeros_like(stripe), np.zeros_like(stripe)], -1), 'pants_mask.png', 'RGB')

    # ------------------------------------------------------------------ Blender: armature
    def jp(name):
        return J[bi[name]]
    crown = np.array([0, parts['hair']['P'][:, 1].max(), jp('head')[2]])
    GJ = {'pelvis': (jp('pelvis'), jp('spine_02')), 'torso': (jp('spine_02'), jp('neck_01')), 'head': (jp('neck_01'), crown)}
    for s, S_ in (('l', 'L'), ('r', 'R')):
        GJ['sh_' + S_] = (jp('upperarm_' + s), jp('lowerarm_' + s))
        GJ['el_' + S_] = (jp('lowerarm_' + s), jp('hand_' + s))
        GJ['hand_' + S_] = (jp('hand_' + s), TLp[bi['middle_03_' + s]])
        GJ['hip_' + S_] = (jp('thigh_' + s), jp('calf_' + s))
        GJ['kn_' + S_] = (jp('calf_' + s), jp('foot_' + s))
    parent = {'pelvis': None, 'torso': 'pelvis', 'head': 'torso', 'sh_L': 'torso', 'el_L': 'sh_L', 'hand_L': 'el_L',
              'sh_R': 'torso', 'el_R': 'sh_R', 'hand_R': 'el_R', 'hip_L': 'pelvis', 'kn_L': 'hip_L', 'hip_R': 'pelvis', 'kn_R': 'hip_R'}
    arm = bpy.data.armatures.new('rig')
    rig = bpy.data.objects.new('rig', arm)
    bpy.context.scene.collection.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    eb = {}
    for n in GAME:
        b = arm.edit_bones.new(n)
        b.head = B(*GJ[n][0]); b.tail = B(*GJ[n][1])
        if parent[n]:
            b.parent = eb[parent[n]]
        eb[n] = b
    shoe = parts['shoe']['P']
    for S_, sg in (('L', 1), ('R', -1)):
        side = shoe[shoe[:, 0] * sg > 0]
        tip = side[np.argmax(side[:, 2])].copy(); tip[1] = 0.0
        b = arm.edit_bones.new('toe_' + S_)
        b.head = B(*tip); b.tail = B(tip[0], 0.05, tip[2]); b.parent = eb['kn_' + S_]
    bpy.ops.object.mode_set(mode='OBJECT')

    # ------------------------------------------------------------------ materials + skinned meshes
    def tex(f, size=1024):
        im = Image.open(os.path.join(TEX, f))
        im = im.convert('RGBA' if im.mode == 'RGBA' else 'RGB')
        if im.width > size:
            im = im.resize((size, size), Image.LANCZOS)
        os.makedirs(TMP, exist_ok=True)
        name = os.path.splitext(f)[0] + ('.png' if im.mode == 'RGBA' else '.jpg')
        path = os.path.join(TMP, name)
        im.save(path, quality=86, optimize=True) if name.endswith('.jpg') else im.save(path, optimize=True)
        return path
    skin_m = {k: tex_material('skin_' + k, tex(f), 0.55) for k, f in SKINS.items()}
    M = {'body': skin_m['caucasian'],
         'jersey': tex_material('jersey', jer_lum, 0.85), 'pants': tex_material('pants', pan_lum, 0.85),
         'shoe': tex_material('shoe', tex('shoes05.jpg'), 0.5), 'hair': tex_material('hair', tex('short04.webp', 512), 0.8, alpha=True),
         'brow': tex_material('brow', tex('eyebrow001.webp', 256), 0.8, alpha=True), 'lash': tex_material('lash', tex('eyelashes01.webp', 256), 0.8, alpha=True),
         'eyes': tex_material('eyes', tex('low-poly.jpg', 256), 0.15)}
    for n, pt in parts.items():
        mesh_object('athlete_' + n, pt['P'], pt['uv'], pt['T'], M[n], pt['G'], rig)
    # extra textures the game swaps in: the other skins and the uniform masks (on hidden 1-triangle carriers)
    for k in ('asian', 'african'):
        mesh_object('tex_skin_' + k, np.eye(3) * 0.001, np.zeros((3, 2)), np.array([[0, 1, 2]]), skin_m[k])
    mesh_object('tex_jersey_mask', np.eye(3) * 0.001, np.zeros((3, 2)), np.array([[0, 1, 2]]), tex_material('jersey_mask', jer_mask))
    mesh_object('tex_pants_mask', np.eye(3) * 0.001, np.zeros((3, 2)), np.array([[0, 1, 2]]), tex_material('pants_mask', pan_mask))

    # decal patches on the jersey: chest (team name) and back (name + number), planar UVs
    def decal(name, sel, x0, x1, y0, y1, flip):
        Tj = jer['T']
        C = jer['P'][Tj].mean(1)
        Nf = jer['N'][Tj].mean(1)
        m = sel(C, Nf)
        Tt = Tj[m]
        u_ = np.unique(Tt)
        rm = -np.ones(len(jer['P']), np.int64); rm[u_] = np.arange(len(u_))
        Pd = jer['P'][u_] + jer['N'][u_] * 0.0025
        uvd = np.stack([(Pd[:, 0] - x0) / (x1 - x0), 1 - (Pd[:, 1] - y0) / (y1 - y0)], 1)
        if flip:
            uvd[:, 0] = 1 - uvd[:, 0]
        mesh_object(name, Pd, uvd, rm[Tt], mat(name, '#ffffff', 0.8), jer['G'][u_], rig)
    cy = jp('spine_03')[1] + 0.02
    decal('decal_chest', lambda C, Nf: (Nf[:, 2] > 0.2) & (C[:, 2] > zc) & (np.abs(C[:, 0]) < 0.16) & (np.abs(C[:, 1] - cy) < 0.07),
          -0.16, 0.16, cy - 0.07, cy + 0.07, False)
    by = jp('spine_03')[1] - 0.04
    decal('decal_back', lambda C, Nf: (Nf[:, 2] < -0.2) & (C[:, 2] < zc) & (np.abs(C[:, 0]) < 0.15) & (C[:, 1] > by - 0.13) & (C[:, 1] < by + 0.17),
          0.15, -0.15, by - 0.13, by + 0.17, False)

    # belt: a band on the trouser waist
    Pp = pan['P']
    top_y = Pp[:, 1].max()
    ring = Pp[Pp[:, 1] > top_y - 0.02]
    cxz = ring[:, [0, 2]].mean(0)
    nseg = 40
    bm = bmesh.new()
    rows = []
    for hh in (top_y - 0.042, top_y - 0.004):
        row = []
        band = Pp[np.abs(Pp[:, 1] - hh) < 0.02]
        for i in range(nseg):
            a = 2 * math.pi * i / nseg
            d = np.array([math.sin(a), math.cos(a)])
            rel = band[:, [0, 2]] - cxz
            proj = rel @ d
            ang_ok = (rel @ d) > 0.7 * np.linalg.norm(rel, axis=1)
            r = proj[ang_ok].max() if ang_ok.any() else 0.15
            row.append(bm.verts.new(B(cxz[0] + d[0] * (r + 0.006), hh, cxz[1] + d[1] * (r + 0.006))))
        rows.append(row)
    for i in range(nseg):
        j = (i + 1) % nseg
        bm.faces.new((rows[0][i], rows[0][j], rows[1][j], rows[1][i]))
    ob = new_obj('belt', bm, mat('belt', '#141414', 0.45), solidify=0.003)
    ob.parent = rig
    vg = ob.vertex_groups.new(name='pelvis')
    vg.add(list(range(len(ob.data.vertices))), 1.0, 'REPLACE')
    md = ob.modifiers.new('rig', 'ARMATURE'); md.object = rig

    # ------------------------------------------------------------------ cap + helmet (origin = neck joint)
    neck = jp('neck_01')
    hair = parts['hair']['P']
    hv = np.concatenate([hair * 0 + hair.mean(0) + (hair - hair.mean(0)) * 0.97, parts['body']['P'][parts['body']['G'][:, GAME.index('head')] > 0.9]]) - neck
    eyes = parts['eyes']['P']
    ey = eyes[:, 1].mean() - neck[1]; ez = eyes[:, 2].max() - neck[2]
    up = hv[hv[:, 1] > ey + 0.03]
    topy = hv[:, 1].max()
    fr = up[:, 2].max(); bk = up[:, 2].min(); cz = (fr + bk) / 2
    rz = (fr - bk) / 2 + 0.006; rx = np.abs(up[:, 0]).max() + 0.006
    b0 = ey + 0.03
    hh = topy - b0
    CAP = mat('cap', '#b3262b', 0.75)
    rings = []
    skull = parts['body']['P'][parts['body']['G'][:, GAME.index('head')] > 0.9] - neck
    stop = skull[:, 1].max() + 0.012
    for t in (0.0, 0.25, 0.45, 0.6, 0.72, 0.82, 0.9, 0.96):
        h_ = b0 + t * (stop - b0)
        band = skull[np.abs(skull[:, 1] - h_) < 0.008] * np.array([1, 1, 1]) + np.array([0, 0, 0])
        band = np.concatenate([band, hv[(np.abs(hv[:, 1] - h_) < 0.008)][:0]])
        if len(band) < 6:
            continue
        rx_ = np.abs(band[:, 0]).max() + 0.014
        z0, z1 = band[:, 2].min() - 0.014, band[:, 2].max() + 0.012
        rings.append(ellipse(h_, rx_, (z1 - z0) / 2, (z0 + z1) / 2, n=36, power=2.0))
    rings.append(ellipse(stop + 0.004, 0.012, 0.012, cz - 0.01, n=36))
    # a cap sits low at the back of the head: tilt the lower rings down behind
    for ri, amt in ((0, 1.0), (1, 0.55), (2, 0.2)):
        rr = np.array(rings[ri]); czr = (rr[:, 2].max() + rr[:, 2].min()) / 2; rzr = (rr[:, 2].max() - rr[:, 2].min()) / 2
        rings[ri] = [(px, py - amt * 0.032 * max(0.0, (czr - pz) / rzr) ** 1.5, pz) for px, py, pz in rings[ri]]
    r0 = np.array(rings[0])
    rx = np.abs(r0[:, 0]).max(); rz = (r0[:, 2].max() - r0[:, 2].min()) / 2; cz = (r0[:, 2].max() + r0[:, 2].min()) / 2
    ob = loft('cap', rings, CAP, closed_bottom=False, subdiv=1, solidify=0.004)
    lathe('button', [(stop + 0.001, 0.009), (stop + 0.007, 0.007), (stop + 0.01, 0.001)], CAP, n=12)
    bm = bmesh.new(); rows = []
    for i in range(15):
        a = -0.88 + 1.76 * i / 14
        row = []
        for tt in (0.0, 0.33, 0.66, 1.0):
            ext = tt * 0.075 * max(0.0, math.cos(a * 1.62)) ** 1.2
            xr, zr = (rx + ext) * math.sin(a), cz + (rz + ext) * math.cos(a)
            curve = -0.016 * (a / 0.88) ** 2 * tt
            row.append(bm.verts.new(B(xr, b0 + 0.002 - 0.012 * tt + curve, zr)))
        rows.append(row)
    for r0, r1 in zip(rows, rows[1:]):
        for j in range(3):
            bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1]))
    new_obj('brim', bm, CAP, solidify=0.006, subdiv=1)
    HM = mat('helmet', '#213a78', 0.15)
    hb = ey - 0.005
    rings = [ellipse(hb - 0.035 + t * (topy + 0.03 - hb + 0.035), (rx + 0.018) * sx, (rz + 0.022) * sz, cz - 0.01, n=32, power=2.1)
             for t, sx, sz in ((0.0, 1.0, 1.0), (0.35, 1.04, 1.03), (0.65, 0.97, 0.97), (0.86, 0.75, 0.77), (0.97, 0.42, 0.44), (1.0, 0.08, 0.08))]
    loft('helmet', rings, HM, closed_bottom=False, subdiv=1, solidify=0.008)
    ellipsoid('earflap', (-(rx + 0.02), ey - 0.035, cz - 0.012), (0.03, 0.06, 0.06), HM, n=16, subdiv=1)
    bm = bmesh.new(); rows = []
    for i in range(11):
        a = -0.8 + 1.6 * i / 10
        rows.append([bm.verts.new(B((rx + 0.022 + tt * 0.05) * math.sin(a), hb + 0.02 - 0.012 * tt, cz - 0.01 + (rz + 0.026 + tt * 0.05) * math.cos(a)))
                     for tt in (0, 1)])
    for r0, r1 in zip(rows, rows[1:]):
        bm.faces.new((r0[0], r1[0], r1[1], r0[1]))
    new_obj('helmetbrim', bm, HM, solidify=0.008, subdiv=1)

    # ------------------------------------------------------------------ mitt on the left hand (origin = wrist)
    wrist = jp('hand_l'); tipL = TLp[bi['middle_03_l']]
    G = mat('glove', '#7b4a24', 0.5); LC = mat('lace', '#3a2412', 0.7)
    L = np.linalg.norm(tipL - wrist)
    rings = [ellipse(h * L / 0.2, d, w, 0.006 + off, cx=-0.006, n=20, power=2.6) for h, d, w, off in
             [(0.03, 0.03, 0.05, 0.0), (-0.02, 0.044, 0.082, 0.004), (-0.09, 0.052, 0.104, 0.008), (-0.16, 0.048, 0.1, 0.01),
              (-0.22, 0.036, 0.078, 0.008), (-0.255, 0.016, 0.034, 0.004)]]
    loft('glove', rings, G, subdiv=1)
    tube('gloveLace', [(-0.006, (-0.12 + 0.13 * math.sin(a)) * L / 0.2, 0.006 + 0.1 * math.cos(a)) for a in [math.pi * (0.1 + 0.8 * i / 12) for i in range(13)]],
         0.005, LC, n=6)
    ellipsoid('gloveWeb', (-0.024, -0.06 * L / 0.2, 0.086), (0.01, 0.06, 0.03), LC, n=10)
    pocket = bpy.data.objects.new('pocket', None); bpy.context.scene.collection.objects.link(pocket)
    pocket.location = B(-0.056, -0.11 * L / 0.2, 0.024)

    # ------------------------------------------------------------------ bat + ball
    BAT = mat('bat', '#d9b77e', 0.4)
    lathe('bat', [(-0.01, 0.0), (0.0, 0.022), (0.012, 0.022), (0.02, 0.012), (0.3, 0.0135), (0.45, 0.022), (0.6, 0.031),
                  (0.8, 0.033), (0.845, 0.031), (0.855, 0.0)], BAT, n=24, subdiv=1)
    Rb = 0.0365
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=Rb)
    new_obj('ball', bm, mat('ball', '#f5f3ec', 0.55))
    al = 0.44; pts = []
    for i in range(96):
        t = 2 * math.pi * i / 96
        x_ = (1 - al) * math.cos(t) + al * math.cos(3 * t); y_ = (1 - al) * math.sin(t) - al * math.sin(3 * t)
        z_ = 2 * math.sqrt(al * (1 - al)) * math.sin(2 * t)
        kk = Rb * 1.01 / math.sqrt(x_ * x_ + y_ * y_ + z_ * z_)
        pts.append((x_ * kk, z_ * kk, y_ * kk))
    tube('seam', pts, 0.0022, mat('seam', '#c4232b', 0.6), n=5, closed=True)

    # write images as JPEG/PNG next to the .blend, then export
    out = os.path.join(OUT_M, 'players.glb')
    bpy.ops.file.pack_all()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_B, 'players.blend'))
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', export_apply=True, export_yup=True,
                              export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False,
                              export_image_format='AUTO', export_jpeg_quality=85)
    print('exported', out, os.path.getsize(out) // 1024, 'KB')


if __name__ == '__main__':
    build()
