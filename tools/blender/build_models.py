"""Procedurally model every 3D asset of SAFE or OUT in Blender, then export GLB + .blend.

Run with Blender (or the `bpy` Python module):
    blender -b -P tools/blender/build_models.py
    # or: python tools/blender/build_models.py   (with `pip install bpy`)

Output:
    assets/models/players.glb   realistic skinned athlete + cap, helmet, mitt, bat, ball (see build_realistic.py)
    assets/models/stadium.glb   bases, mound, wall, stands, dugouts, poles, lights, net, scoreboard
    assets/blender/*.blend      editable Blender sources

Coordinate note: parts are authored in the game's Y-up frame (three.js: +Y up, +Z forward)
and converted with B() to Blender's Z-up frame (+Z up, -Y forward); the glTF exporter
converts back, so the game receives exactly the numbers written here.
"""
import math
import os
import bpy  # noqa: F401  (must be imported before bmesh)
import bmesh

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT_M = os.path.join(ROOT, 'assets', 'models')
OUT_B = os.path.join(ROOT, 'assets', 'blender')
os.makedirs(OUT_M, exist_ok=True)
os.makedirs(OUT_B, exist_ok=True)

TAU = math.pi * 2


def B(x, y, z):
    """game (x, y up, z forward) -> Blender (x, -z, y)"""
    return (x, -z, y)


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return (*lin, 1.0)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


_mats = {}


def mat(name, color='#ffffff', rough=0.8, metal=0.0, emit=None, alpha=1.0):
    if name in _mats:
        return _mats[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = srgb(color)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    if emit:
        p.inputs['Emission Color'].default_value = srgb(emit)
        p.inputs['Emission Strength'].default_value = 3.0
    if alpha < 1:
        p.inputs['Alpha'].default_value = alpha
        m.surface_render_method = 'BLENDED'
    _mats[name] = m
    return m


def new_obj(name, bm, material, smooth=True, subdiv=0, solidify=0.0, bevel=0.0, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = smooth
    me.materials.append(material)
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if solidify:
        md = ob.modifiers.new('solid', 'SOLIDIFY'); md.thickness = solidify; md.offset = 0
    if bevel:
        md = ob.modifiers.new('bevel', 'BEVEL'); md.width = bevel; md.segments = 3; md.limit_method = 'ANGLE'
    if subdiv:
        md = ob.modifiers.new('subd', 'SUBSURF'); md.levels = subdiv; md.render_levels = subdiv
    if parent:
        ob.parent = parent
    return ob


def loft(name, rings, material, closed_bottom=True, closed_top=True, **kw):
    """rings: list of lists of game-space points (same count each). Builds a tube with optional caps."""
    bm = bmesh.new()
    vr = [[bm.verts.new(B(*p)) for p in ring] for ring in rings]
    n = len(rings[0])
    for a, b in zip(vr, vr[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    for ring, flip, on in ((vr[0], True, closed_bottom), (vr[-1], False, closed_top)):
        if not on:
            continue
        cx = sum(v.co.x for v in ring) / n; cy = sum(v.co.y for v in ring) / n; cz = sum(v.co.z for v in ring) / n
        c = bm.verts.new((cx, cy, cz))
        for k in range(n):
            f = (ring[(k + 1) % n], ring[k], c) if flip else (ring[k], ring[(k + 1) % n], c)
            bm.faces.new(f)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, material, **kw)


def ellipse(h, rx, rz, cz=0.0, cx=0.0, n=20, power=2.0, axis='y'):
    """ring of points. axis='y': horizontal ring at height h; axis='z': ring in an x-y plane at depth h."""
    pts = []
    for k in range(n):
        a = TAU * k / n
        c, s = math.cos(a), math.sin(a)
        ex = math.copysign(abs(c) ** (2 / power), c)
        ez = math.copysign(abs(s) ** (2 / power), s)
        if axis == 'y':
            pts.append((cx + rx * ex, h, cz + rz * ez))
        else:  # ring around the forward axis: rx = half width, rz = half height, cz = centre height
            pts.append((cx + rx * ex, cz + rz * ez, h))
    return pts


def stack(name, secs, material, n=20, **kw):
    """secs: (height, rx, rz[, cz[, cx]]) horizontal ellipses stacked upward."""
    rings = [ellipse(s[0], s[1], s[2], s[3] if len(s) > 3 else 0, s[4] if len(s) > 4 else 0, n=n) for s in secs]
    return loft(name, rings, material, **kw)


def lathe(name, profile, material, n=24, **kw):
    """profile: (height, radius) along +Y."""
    return stack(name, [(h, r, r) for h, r in profile], material, n=n, **kw)


def ellipsoid(name, c, r, material, n=16, **kw):
    secs = []
    for i in range(1, 10):
        t = -math.pi / 2 + math.pi * i / 10
        secs.append((c[1] + r[1] * math.sin(t), r[0] * math.cos(t), r[2] * math.cos(t), c[2], c[0]))
    return stack(name, secs, material, n=n, **kw)


def tube(name, pts, r, material, n=8, closed=False, **kw):
    """tube along a polyline of game-space points"""
    import mathutils
    P = [mathutils.Vector(B(*p)) for p in pts]
    bm = bmesh.new()
    rings = []
    for i, p in enumerate(P):
        a = P[i - 1] if (i > 0 or closed) else P[i]
        b = P[(i + 1) % len(P)] if (i < len(P) - 1 or closed) else P[i]
        t = (b - a).normalized()
        up = mathutils.Vector((0, 0, 1)) if abs(t.z) < 0.9 else mathutils.Vector((1, 0, 0))
        u = t.cross(up).normalized(); v = t.cross(u).normalized()
        rings.append([bm.verts.new(p + r * (math.cos(TAU * k / n) * u + math.sin(TAU * k / n) * v)) for k in range(n)])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_obj(name, bm, material, **kw)


def box(name, c, size, material, bevel=0.0, subdiv=0, rot_y=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        x, y, z = v.co.x * size[0], v.co.z * size[1], -v.co.y * size[2]  # local game coords
        cr, sr = math.cos(rot_y), math.sin(rot_y)
        x, z = x * cr + z * sr, -x * sr + z * cr
        v.co = B(c[0] + x, c[1] + y, c[2] + z)
    return new_obj(name, bm, material, smooth=False, bevel=bevel, subdiv=subdiv)


def export(path, blend):
    bpy.ops.wm.save_as_mainfile(filepath=blend)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True,
                              export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
    print('exported', path, os.path.getsize(path) // 1024, 'KB')


# =====================================================================================
#  PLAYERS — every part is its own object, origin at the joint it hangs from
# =====================================================================================
def build_players_simple():
    """first-generation stylised players (kept for reference; build_realistic.py replaces them)"""
    reset_scene()
    _mats.clear()
    J = mat('jersey', '#f1ece0'); P = mat('pants', '#f1ece0'); A = mat('accent', '#b3262b', 0.5)
    S = mat('skin', '#d3a07c', 0.65); K = mat('sock', '#b3262b'); SH = mat('shoe', '#16181c', 0.45)
    G = mat('glove', '#7b4a24', 0.55); L = mat('lace', '#3a2412', 0.7); BAT = mat('bat', '#d9b77e', 0.45)
    E = mat('eye', '#141414', 0.3); BALL = mat('ball', '#f5f3ec', 0.55); SEAM = mat('seam', '#c4232b', 0.6)
    H = mat('helmet', '#213a78', 0.2); BELT = mat('belt', '#1c1c1c', 0.5)

    # pelvis (origin = pelvis pivot)
    stack('pelvis', [(-0.14, 0.13, 0.1), (-0.06, 0.165, 0.118), (0.03, 0.17, 0.12, -0.005), (0.1, 0.158, 0.112)], P, subdiv=1)
    stack('belt', [(0.07, 0.162, 0.116), (0.115, 0.16, 0.114)], BELT, subdiv=1)
    # torso (origin = waist pivot, 0.10 above pelvis)
    stack('torso', [
        (-0.02, 0.152, 0.108), (0.08, 0.148, 0.104), (0.2, 0.158, 0.112, 0.004), (0.32, 0.178, 0.12, 0.008),
        (0.42, 0.195, 0.118, 0.004), (0.5, 0.2, 0.1), (0.55, 0.16, 0.085), (0.6, 0.075, 0.06),
    ], J, subdiv=1)
    # placket / piping down the jersey front
    box('placket', (0, 0.3, 0.118), (0.025, 0.5, 0.008), A)
    # neck + head (origin = head pivot, 0.62 above waist)
    lathe('neck', [(-0.07, 0.055), (0.0, 0.052), (0.04, 0.05)], S, n=14, subdiv=1)
    stack('head', [
        (-0.01, 0.045, 0.045, 0.02), (0.01, 0.075, 0.08, 0.02), (0.04, 0.092, 0.1, 0.012), (0.08, 0.1, 0.112, 0.005),
        (0.13, 0.104, 0.116), (0.18, 0.095, 0.106), (0.215, 0.07, 0.08), (0.235, 0.03, 0.035),
    ], S, n=22, subdiv=1)
    loft('nose', [ellipse(0.075, 0.012, 0.01, 0.105, n=10), ellipse(0.05, 0.02, 0.02, 0.112, n=10)], S, subdiv=1)
    for s in (1, -1):
        ellipsoid('ear' + ('L' if s > 0 else 'R'), (s * 0.1, 0.09, -0.005), (0.016, 0.03, 0.022), S, n=10, subdiv=1)
        ellipsoid('eye' + ('L' if s > 0 else 'R'), (s * 0.036, 0.1, 0.098), (0.011, 0.009, 0.006), E, n=10)
    # ball cap (attached to head pivot)
    stack('cap', [(0.11, 0.11, 0.12), (0.17, 0.103, 0.113), (0.21, 0.083, 0.092), (0.235, 0.045, 0.05), (0.245, 0.006, 0.006)],
          A, n=24, subdiv=1, closed_bottom=False, solidify=0.006)
    bm = bmesh.new(); rows = []
    for i in range(9):
        a = -1.2 + 2.4 * i / 8
        row = []
        for j, t in enumerate((0.0, 0.5, 1.0)):
            r = 0.11 + t * (0.02 + 0.06 * math.cos(a) ** 0.8)
            y = 0.12 - 0.022 * t - 0.012 * (a / 1.2) ** 2 * t
            row.append(bm.verts.new(B(r * math.sin(a), y, 0.005 + r * math.cos(a))))
        rows.append(row)
    for a_, b_ in zip(rows, rows[1:]):
        for j in range(2):
            bm.faces.new((a_[j], b_[j], b_[j + 1], a_[j + 1]))
    new_obj('brim', bm, A, solidify=0.01, subdiv=1)
    lathe('button', [(0.243, 0.012), (0.252, 0.009), (0.256, 0.001)], A, n=10)
    # batting helmet (attached to head pivot)
    stack('helmet', [(0.05, 0.126, 0.138, -0.01), (0.1, 0.132, 0.142, -0.005), (0.17, 0.122, 0.13), (0.22, 0.095, 0.1),
                     (0.25, 0.05, 0.055), (0.262, 0.006, 0.006)], H, n=26, subdiv=1, closed_bottom=False, solidify=0.01)
    ellipsoid('earflap', (0.11, 0.06, 0.0), (0.035, 0.07, 0.07), H, n=14, subdiv=1)
    bm = bmesh.new(); rows = []
    for i in range(7):
        a = -0.9 + 1.8 * i / 6
        rows.append([bm.verts.new(B((0.125 + t * 0.06) * math.sin(a), 0.115 - 0.015 * t, (0.125 + t * 0.06) * math.cos(a))) for t in (0, 1)])
    for a_, b_ in zip(rows, rows[1:]):
        bm.faces.new((a_[0], b_[0], b_[1], a_[1]))
    new_obj('helmetbrim', bm, H, solidify=0.01, subdiv=1)
    # arms (origin = shoulder / elbow / wrist)
    stack('sleeve', [(0.05, 0.05, 0.05), (0.02, 0.072, 0.07), (-0.08, 0.066, 0.064), (-0.17, 0.06, 0.058)], J, n=16, subdiv=1, closed_top=False)
    stack('upperarm', [(-0.13, 0.05, 0.05), (-0.22, 0.047, 0.047), (-0.3, 0.043, 0.043)], S, n=14, subdiv=1)
    stack('forearm', [(0.02, 0.043, 0.043), (-0.07, 0.048, 0.045), (-0.18, 0.038, 0.034), (-0.25, 0.031, 0.026)], S, n=14, subdiv=1)
    stack('hand', [(0.0, 0.03, 0.02), (-0.04, 0.04, 0.022), (-0.08, 0.037, 0.018), (-0.1, 0.022, 0.012)], S, n=12, subdiv=1)
    ellipsoid('thumb', (0.035, -0.04, 0.015), (0.012, 0.03, 0.012), S, n=8)
    # fielder's mitt (attached to left wrist)
    rings = [ellipse(h, w, d, 0.045 + off, n=18, power=2.6) for h, w, d, off in
             [(0.02, 0.05, 0.03, 0), (-0.03, 0.08, 0.045, 0.005), (-0.1, 0.1, 0.05, 0.01), (-0.17, 0.095, 0.045, 0.012),
              (-0.22, 0.07, 0.035, 0.008), (-0.245, 0.03, 0.02, 0.005)]]
    loft('glove', rings, G, subdiv=1)
    tube('gloveLace', [(0.1 * math.cos(a) * 0.95, -0.12 + 0.12 * math.sin(a), 0.098) for a in [math.pi * (0.1 + 0.8 * i / 12) for i in range(13)]],
         0.006, L, n=6)
    ellipsoid('gloveWeb', (0.075, -0.06, 0.06), (0.03, 0.06, 0.012), L, n=10)
    # legs (origin = hip / knee)
    stack('thigh', [(0.04, 0.092, 0.098), (-0.08, 0.09, 0.096, 0.005), (-0.25, 0.078, 0.084, 0.006), (-0.4, 0.066, 0.072), (-0.46, 0.064, 0.07)],
          P, n=16, subdiv=1)
    stack('kneecuff', [(0.04, 0.068, 0.074), (-0.06, 0.066, 0.072), (-0.13, 0.058, 0.064)], P, n=16, subdiv=1)
    stack('shin', [(-0.11, 0.05, 0.055), (-0.17, 0.053, 0.062, -0.012), (-0.27, 0.045, 0.05, -0.008), (-0.38, 0.035, 0.038), (-0.43, 0.034, 0.036)],
          K, n=16, subdiv=1)
    shoe = [(-0.085, 0.032, 0.03), (-0.07, 0.042, 0.034), (-0.02, 0.046, 0.036), (0.05, 0.048, 0.028), (0.12, 0.045, 0.022),
            (0.165, 0.032, 0.018), (0.185, 0.012, 0.012)]
    rings = []
    for z, w, hh in shoe:
        top = -0.475 + 2 * hh + (0.025 if z < 0.02 else 0.0)
        rings.append(ellipse(z, w, (top + 0.475) / 2, (top - 0.475) / 2, n=16, power=3.5, axis='z'))
    loft('shoe', rings, SH, subdiv=1)
    box('sole', (0, -0.47, 0.05), (0.09, 0.012, 0.27), BELT, bevel=0.004)
    # bat (origin = knob, extends up +Y)
    lathe('bat', [(-0.01, 0.0), (0.0, 0.022), (0.012, 0.022), (0.02, 0.012), (0.3, 0.0135), (0.45, 0.022), (0.6, 0.031),
                  (0.8, 0.033), (0.845, 0.031), (0.855, 0.0)], BAT, n=20, subdiv=1)
    # baseball with stitched seams (origin = centre)
    R = 0.045
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=16, radius=R)
    new_obj('ball', bm, BALL, subdiv=0)
    al = 0.44; pts = []
    for i in range(96):
        t = TAU * i / 96
        x = (1 - al) * math.cos(t) + al * math.cos(3 * t)
        y = (1 - al) * math.sin(t) - al * math.sin(3 * t)
        z = 2 * math.sqrt(al * (1 - al)) * math.sin(2 * t)
        k = R * 1.01 / math.sqrt(x * x + y * y + z * z)
        pts.append((x * k, z * k, y * k))
    tube('seam', pts, 0.0028, SEAM, n=5, closed=True)

    # hide nothing; the game picks parts by name
    export(os.path.join(OUT_M, 'players.glb'), os.path.join(OUT_B, 'players.blend'))


# =====================================================================================
#  STADIUM — authored in world space (home plate at the origin, 2B at +Z)
# =====================================================================================
def build_stadium():
    reset_scene()
    _mats.clear()
    WHITE = mat('base', '#ffffff', 0.55); DIRT = mat('dirt', '#b5734a', 1.0); TRACK = mat('track', '#9c6644', 1.0)
    WALL = mat('wall', '#1f4a37', 0.85); YEL = mat('yellow', '#f2c440', 0.5); CROWD = mat('crowd', '#3a414c', 1.0)
    FAC = mat('facade', '#1d2a45', 0.7); ROOF = mat('roof', '#1b2026', 0.8); STEEL = mat('steel', '#9aa3ab', 0.4, 0.8)
    LAMP = mat('lamp', '#ffffff', 0.3, emit='#fff6dc'); DUG = mat('dugout', '#1c3a2d', 0.8); BENCH = mat('bench', '#6b4b2e', 0.7)
    NET = mat('net', '#2a2a2a', 0.9, alpha=0.25); BOARD = mat('board', '#0e1216', 0.6); SCREEN = mat('screen', '#20384d', 0.4, emit='#3a6a8f')
    RUB = mat('rubber', '#f4f2ea', 0.6)

    HOME = (0, 0); B1 = (19.4, 19.4); B2 = (0, 38.8); B3 = (-19.4, 19.4); MOUND = (0, 18.4)

    def norm(v):
        l = math.hypot(*v); return (v[0] / l, v[1] / l)
    uH = norm((HOME[0] - B1[0], HOME[1] - B1[1])); u2 = norm((B2[0] - B1[0], B2[1] - B1[1]))
    bag1 = (B1[0] + (uH[0] + u2[0]) * 0.19, B1[1] + (uH[1] + u2[1]) * 0.19)
    u3h = norm((HOME[0] - B3[0], HOME[1] - B3[1])); u32 = norm((B2[0] - B3[0], B2[1] - B3[1]))
    bag3 = (B3[0] + (u3h[0] + u32[0]) * 0.19, B3[1] + (u3h[1] + u32[1]) * 0.19)
    for name, (x, z) in (('bag1', bag1), ('bag2', B2), ('bag3', bag3)):
        box(name, (x, 0.03, z), (0.38, 0.06, 0.38), WHITE, bevel=0.018, rot_y=math.pi / 4)
    # home plate (pentagon, point toward the catcher)
    bm = bmesh.new()
    pent = [(-0.216, 0.432), (0.216, 0.432), (0.216, 0.216), (0.0, 0.0), (-0.216, 0.216)]
    top = [bm.verts.new(B(x, 0.012, z)) for x, z in pent]; bot = [bm.verts.new(B(x, 0.0, z)) for x, z in pent]
    bm.faces.new(top[::-1]); bm.faces.new(bot)
    for i in range(5):
        bm.faces.new((top[i], bot[i], bot[(i + 1) % 5], top[(i + 1) % 5]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    new_obj('homeplate', bm, WHITE, smooth=False, bevel=0.003)
    # pitcher's mound + rubber
    secs = [(-0.02, 2.74, 2.74), (0.05, 2.4, 2.4), (0.14, 1.7, 1.7), (0.22, 1.0, 1.0), (0.25, 0.6, 0.6)]
    m = stack('mound', [(h, r, r, MOUND[1], MOUND[0]) for h, r, _ in secs], DIRT, n=40, subdiv=1)
    box('rubber', (0, 0.255, 18.4), (0.61, 0.03, 0.15), RUB, bevel=0.005)

    # outfield wall with padded panels, yellow cap, warning track
    C = (0.0, 36.0); R = 64.0; N = 240
    bm = bmesh.new(); bot_r = []; top_r = []
    for k in range(N):
        a = TAU * k / N
        inset = 0.04 if k % 3 == 0 else 0.0
        r = R - 0.3 + inset
        x, z = C[0] + r * math.cos(a), C[1] + r * math.sin(a)
        bot_r.append(bm.verts.new(B(x, 0, z))); top_r.append(bm.verts.new(B(x, 3.1, z)))
    for k in range(N):
        bm.faces.new((bot_r[k], top_r[k], top_r[(k + 1) % N], bot_r[(k + 1) % N]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
    new_obj('wall', bm, WALL, smooth=False)
    stack('wallcap', [(3.1, R - 0.25, R - 0.25, C[1], C[0]), (3.28, R - 0.25, R - 0.25, C[1], C[0])], YEL, n=N, closed_bottom=False, closed_top=False)
    bm = bmesh.new(); inner = []; outer = []
    for k in range(N):
        a = TAU * k / N
        inner.append(bm.verts.new(B(C[0] + (R - 5.0) * math.cos(a), 0.012, C[1] + (R - 5.0) * math.sin(a))))
        outer.append(bm.verts.new(B(C[0] + (R - 0.3) * math.cos(a), 0.012, C[1] + (R - 0.3) * math.sin(a))))
    for k in range(N):
        bm.faces.new((inner[k], inner[(k + 1) % N], outer[(k + 1) % N], outer[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    tr = new_obj('track', bm, TRACK, smooth=False)

    # seating bowl: terraced lower deck + upper deck, UVs wrap the crowd texture around the bowl
    def terraces(name, r0, h0, steps, run, rise, material, rep=60):
        bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); rings = []
        for i in range(steps + 1):
            r = r0 + i * run; h = h0 + i * rise
            rings.append([(r, h, i / steps)])
            if i < steps:
                rings[-1].append((r, h + rise, (i + 0.5) / steps))
        prof = [p for ring in rings for p in ring]
        verts = [[bm.verts.new(B(C[0] + r * math.cos(TAU * k / N), h, C[1] + r * math.sin(TAU * k / N))) for k in range(N + 1)] for r, h, _ in prof]
        for j in range(len(prof) - 1):
            for k in range(N):
                f = bm.faces.new((verts[j][k], verts[j][k + 1], verts[j + 1][k + 1], verts[j + 1][k]))
                for loop, (kk, jj) in zip(f.loops, ((k, j), (k + 1, j), (k + 1, j + 1), (k, j + 1))):
                    loop[uv].uv = (kk / N * rep, prof[jj][2])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0001)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            cxy = f.calc_center_median()
            to_c = (B(C[0], 0, C[1])[0] - cxy.x, B(C[0], 0, C[1])[1] - cxy.y)
            if f.normal.x * to_c[0] + f.normal.y * to_c[1] + f.normal.z * 0.001 < -1e-6 and abs(f.normal.z) < 0.5:
                f.normal_flip()
            elif abs(f.normal.z) >= 0.5 and f.normal.z < 0:
                f.normal_flip()
        return new_obj(name, bm, material, smooth=False)

    terraces('lowerdeck', R + 0.2, 3.2, 26, 0.95, 0.48, CROWD)
    stack('facade', [(15.7, R + 25, R + 25, C[1], C[0]), (19.5, R + 25, R + 25, C[1], C[0])], FAC, n=N, closed_bottom=False, closed_top=False)
    terraces('upperdeck', R + 25.2, 19.5, 18, 1.05, 0.62, CROWD)
    stack('roofband', [(33, R + 45, R + 45, C[1], C[0]), (36.5, R + 44, R + 44, C[1], C[0])], ROOF, n=N, closed_bottom=False, closed_top=False)
    bm = bmesh.new(); a_ = []; b_ = []
    for k in range(N):
        t = TAU * k / N
        a_.append(bm.verts.new(B(C[0] + (R + 33) * math.cos(t), 36.5, C[1] + (R + 33) * math.sin(t))))
        b_.append(bm.verts.new(B(C[0] + (R + 46) * math.cos(t), 36.5, C[1] + (R + 46) * math.sin(t))))
    for k in range(N):
        bm.faces.new((a_[k], a_[(k + 1) % N], b_[(k + 1) % N], b_[k]))
    new_obj('roof', bm, ROOF, smooth=False, solidify=0.6)
    # railing on the lower deck front
    tube('rail', [(C[0] + (R + 0.3) * math.cos(TAU * k / 120), 4.25, C[1] + (R + 0.3) * math.sin(TAU * k / 120)) for k in range(120)],
         0.04, STEEL, n=6, closed=True)

    # foul poles where the lines meet the wall
    for s in (1, -1):
        x = 59.2
        lathe('foulpole' + ('R' if s > 0 else 'L'), [(0, 0.16), (24, 0.13), (24.01, 0.0)], YEL, n=12, subdiv=0).location = B(s * x, 0, x)
        box('foulscreen' + ('R' if s > 0 else 'L'), (s * x - s * 0.7, 12, x + 0.7), (0.05, 18, 1.6), YEL, rot_y=math.pi / 4 * s)

    # dugouts along both baselines (foul territory), open toward the field
    for s, nm in ((1, '1B'), (-1, '3B')):
        dirL = (s / math.sqrt(2), 1 / math.sqrt(2))       # parallel to the baseline
        out = (s / math.sqrt(2), -1 / math.sqrt(2))       # away from the field
        cx, cz = s * 19.0 + out[0] * 13.5, 19.0 + out[1] * 13.5
        rot = math.atan2(out[0], out[1])
        def P(a, d, h):  # along-baseline a, depth d (away from field), height h
            return (cx + dirL[0] * a + out[0] * d, h, cz + dirL[1] * a + out[1] * d)
        box('dugoutBack' + nm, P(0, 2.6, 0.55), (14, 2.3, 0.25), DUG, rot_y=rot)
        box('dugoutRoof' + nm, P(0, 1.2, 1.75), (14.4, 0.2, 3.0), DUG, rot_y=rot)
        box('dugoutRoofLip' + nm, P(0, -0.25, 1.75), (14.4, 0.24, 0.12), YEL, rot_y=rot)
        for e in (-7.1, 7.1):
            box('dugoutSide' + nm + str(e), P(e, 1.2, 0.55), (0.25, 2.3, 2.9), DUG, rot_y=rot)
        box('dugoutBench' + nm, P(0, 2.1, -0.4), (12, 0.12, 0.5), BENCH, rot_y=rot)
        box('dugoutFloor' + nm, P(0, 1.2, -0.62), (14, 0.05, 2.8), mat('floor', '#3c3f44', 0.9), rot_y=rot)
        tube('dugoutRail' + nm, [P(-7, -0.1, 0.9), P(7, -0.1, 0.9)], 0.035, STEEL, n=6)
        for e in (-6.5, -2, 2, 6.5):
            tube('dugoutPost' + nm + str(e), [P(e, -0.1, 0.0), P(e, -0.1, 0.9)], 0.03, STEEL, n=6)

    # backstop net behind home plate
    bm = bmesh.new(); lo = []; hi = []
    for k in range(25):
        t = -math.pi / 2 - 0.55 + 1.1 * k / 24
        x, z = C[0] + (R - 0.35) * math.cos(t), C[1] + (R - 0.35) * math.sin(t)
        lo.append(bm.verts.new(B(x, 3.2, z))); hi.append(bm.verts.new(B(x, 13, z)))
    for k in range(24):
        bm.faces.new((lo[k], lo[k + 1], hi[k + 1], hi[k]))
    new_obj('net', bm, NET, smooth=False)
    for k in range(0, 25, 6):
        t = -math.pi / 2 - 0.55 + 1.1 * k / 24
        x, z = C[0] + (R - 0.4) * math.cos(t), C[1] + (R - 0.4) * math.sin(t)
        tube('netpole%d' % k, [(x, 0, z), (x, 13.5, z)], 0.08, STEEL, n=8)

    # light towers on the rim
    for i, deg in enumerate((-160, -120, -60, -20, 30, 150)):
        t = math.radians(deg)
        x, z = C[0] + (R + 47) * math.cos(t), C[1] + (R + 47) * math.sin(t)
        tube('lightpole%d' % i, [(x, 0, z), (x, 58, z)], 0.6, STEEL, n=10)
        face = math.atan2(C[0] - x, C[1] - z)
        box('lightframe%d' % i, (x, 61, z), (12, 6, 0.5), STEEL, rot_y=face)
        for r_ in range(3):
            for c_ in range(6):
                ox = -5 + c_ * 2.0
                fx, fz = math.cos(face), -math.sin(face)
                box('lamp%d_%d_%d' % (i, r_, c_), (x + fx * ox + math.sin(face) * 0.4, 59.2 + r_ * 1.8, z + fz * ox + math.cos(face) * 0.4),
                    (1.5, 1.3, 0.3), LAMP, rot_y=face)

    # scoreboard beyond centre field
    sx, sz = 0, C[1] + R + 40
    box('scoreboard', (sx, 44, sz), (34, 16, 1.5), BOARD, rot_y=math.pi)
    box('scorescreen', (sx, 44.5, sz - 0.8), (30, 12, 0.1), SCREEN, rot_y=math.pi)
    for e in (-12, 12):
        tube('scorepost%g' % e, [(sx + e, 0, sz + 0.5), (sx + e, 36, sz + 0.5)], 0.7, STEEL, n=10)

    export(os.path.join(OUT_M, 'stadium.glb'), os.path.join(OUT_B, 'stadium.blend'))



if __name__ == '__main__':
    import sys
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import build_realistic  # photo-textured players (MakeHuman CC0 assets) -> assets/models/players.glb
    build_realistic.build()
    build_stadium()
