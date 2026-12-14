"""Turn a photogrammetry scan of a real fielder's glove into the game glove.

Source: "Baseball Glove" by Lead Black Tech (https://sketchfab.com/drebond), CC BY 4.0,
https://sketchfab.com/3d-models/baseball-glove-35b2e174e07047f4a7d3442b5ed921c0
Download the glTF from Sketchfab (needs a free account) and unzip it; it is not committed (89 MB).

Run with the `bpy` module (pip install bpy==5.3.0 numpy opencv-python-headless pillow):
    python tools/blender/build_scan_glove.py path/to/unzipped/scene.gltf [--preview]

What it does
    * turns the scan so it hangs from the left wrist like the old glove: fingers -Y, palm -X, thumb +Z
      (game frame), wrist at the origin, metres
    * paints the maker's logos and printing out of the colour map (blank leather, no brand marks)
    * decimates the 2.1 M triangle scan to a game mesh, keeping its UVs, and bakes the scan's fine
      detail (and its own normal map) into a new normal map
    * finds the pocket (where a caught ball sits) and exports an empty 'pocket_scan' with it

Output:
    unity/Assets/Models/glove_scan.glb        mesh 'glove_scan' + empty 'pocket_scan'
    unity/Assets/Textures/glove_scan.jpg      colour (logos removed), 2048
    unity/Assets/Textures/glove_scan_n.png    normal map baked from the full scan, 2048
"""
import os
import sys

import bpy  # noqa: F401  (must be imported before bmesh / mathutils users)
import cv2
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SRC = sys.argv[1]
OUT_GLB = os.path.join(ROOT, 'unity', 'Assets', 'Models', 'glove_scan.glb')
OUT_TEX = os.path.join(ROOT, 'unity', 'Assets', 'Textures')
TMP = '/tmp/glove_scan'
os.makedirs(TMP, exist_ok=True)
TEX = 2048
TRIS = 9000

# scan axes (found once by eye from renders): finger direction, palm normal; scan units are cm
F_SCAN = np.array([0.69159, 0.6847129, 0.22993799])
N_SCAN = np.array([0.4816078, -0.19989775, -0.8532847])

# logo / printing boxes on the 4096 colour map, in 1024 units: x0, y0, x1, y1, colour distance threshold
LOGOS = [(735, 95, 805, 255, 22), (98, 172, 168, 242, 22), (522, 38, 588, 116, 14), (512, 343, 592, 412, 22),
         (100, 495, 240, 580, 22), (538, 505, 680, 635, 12), (790, 580, 875, 690, 16), (590, 730, 705, 840, 12),
         (812, 160, 910, 295, 12), (335, 25, 425, 135, 12)]


def delogo(path):
    im = cv2.imread(path); S = im.shape[0] // 1024
    lab = cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(np.float32)
    mask = np.zeros(im.shape[:2], np.uint8)
    for x0, y0, x1, y1, th in LOGOS:
        sub = lab[y0 * S:y1 * S, x0 * S:x1 * S]
        valid = sub[:, :, 0] > 12  # the black background of the atlas
        ref = np.median(sub[valid], axis=0)
        mask[y0 * S:y1 * S, x0 * S:x1 * S] = np.where((np.linalg.norm(sub - ref, axis=2) > th) & valid, 255, 0)
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    mask = cv2.dilate(mask, np.ones((9, 9), np.uint8))
    return cv2.inpaint(im, mask, 9, cv2.INPAINT_TELEA)


def frame():
    """scan (cm) -> game (x, y, z) metres; returns a function on (n, 3) arrays"""
    F = F_SCAN / np.linalg.norm(F_SCAN); N = N_SCAN - F * (N_SCAN @ F); N /= np.linalg.norm(N); T = np.cross(N, F)
    A = np.stack([F, N, T], 1); Bm = np.stack([[0, 0, -1], [-1, 0, 0], [0, -1, 0]], 1).astype(float)
    R = Bm @ np.linalg.inv(A)

    def to_game(P):
        Q = (P * 0.01) @ R.T
        gx, gy, gz = Q[:, 0], Q[:, 2], -Q[:, 1]
        return np.stack([gz, -gy, gx], 1)  # palm -X, thumb +Z, fingers -Y
    return to_game


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=SRC)
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms:
        o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]; bpy.ops.object.join()
    hi = bpy.context.view_layer.objects.active
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in list(bpy.data.objects):
        if o != hi:
            bpy.data.objects.remove(o, do_unlink=True)
    n = len(hi.data.vertices); P = np.zeros(n * 3, np.float32); hi.data.vertices.foreach_get('co', P)
    G = frame()(P.reshape(-1, 3))
    # wrist: 3.5 cm in from the heel end; 3.5 cm under the back of the glove; centred across the heel
    heel = G[:, 1].max(); m = G[:, 1] > heel - 0.10
    G -= np.array([G[m, 0].max() - 0.035, heel - 0.035, (G[m, 2].min() + G[m, 2].max()) / 2])
    hi.data.vertices.foreach_set('co', np.stack([G[:, 0], -G[:, 2], G[:, 1]], 1).astype(np.float32).ravel())  # game -> Blender
    hi.data.update()
    for p in hi.data.polygons:
        p.use_smooth = True
    print('scan tris', len(hi.data.polygons), 'game extents', G.min(0), G.max(0), flush=True)

    # colour map without logos
    img = next(i for i in bpy.data.images if 'diffuse' in i.name.lower() or 'basecolor' in i.name.lower())
    src_col = bpy.path.abspath(img.filepath) if img.filepath else None
    if not src_col or not os.path.exists(src_col):
        src_col = os.path.join(os.path.dirname(SRC), 'textures', 'defaultMat_diffuse.png')
    clean = delogo(src_col)
    cv2.imwrite(os.path.join(TMP, 'diffuse_clean.png'), clean)
    cimg = bpy.data.images.load(os.path.join(TMP, 'diffuse_clean.png'))
    for mt in hi.data.materials:
        for nd in mt.node_tree.nodes:
            if nd.type == 'TEX_IMAGE' and nd.image == img:
                nd.image = cimg

    # game mesh: weld the scan's UV-split vertices, decimate, fresh UVs
    lo = hi.copy(); lo.data = hi.data.copy(); lo.name = 'glove_scan'; bpy.context.scene.collection.objects.link(lo)
    bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); bpy.context.view_layer.objects.active = lo
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.001)
    bpy.ops.mesh.dissolve_degenerate(threshold=0.001); bpy.ops.mesh.delete_loose()  # slivers that block the collapse
    bpy.ops.object.mode_set(mode='OBJECT'); print('  welded', len(lo.data.polygons), 'faces', flush=True)
    while lo.data.uv_layers:  # the scan's ragged UV atlas would pin the collapse
        lo.data.uv_layers.remove(lo.data.uv_layers[0])

    def decimate():
        for _ in range(4):
            if len(lo.data.polygons) < TRIS * 1.1:
                break
            d = lo.modifiers.new('d', 'DECIMATE'); d.ratio = TRIS / len(lo.data.polygons); d.use_collapse_triangulate = True
            bpy.ops.object.modifier_apply(modifier='d')
            print('  decimated to', len(lo.data.polygons), flush=True)
    decimate()
    lo.data.uv_layers.new(name='UV')
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')
    for p in lo.data.polygons:
        p.use_smooth = True
    print('game tris', len(lo.data.polygons), flush=True)

    # bake colour and normals (geometry + the scan's own normal map) from the scan onto the game mesh
    lo.data.materials.clear(); bm = bpy.data.materials.new('glove_scan'); bm.use_nodes = True; lo.data.materials.append(bm)
    tn = bm.node_tree.nodes.new('ShaderNodeTexImage'); bm.node_tree.nodes.active = tn
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 1
    sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = 0.006; sc.render.bake.max_ray_distance = 0.02
    sc.render.bake.margin = 8
    out = {}
    for k, typ in (('col', 'DIFFUSE'), ('nrm', 'NORMAL')):
        im = bpy.data.images.new('scan_' + k, TEX, TEX, float_buffer=(k == 'nrm'))
        if k == 'nrm':
            im.colorspace_settings.name = 'Non-Color'
        tn.image = im
        bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo
        bpy.ops.object.bake(type=typ, **({'pass_filter': {'COLOR'}} if typ == 'DIFFUSE' else {}))
        out[k] = np.array(im.pixels[:], np.float32).reshape(TEX, TEX, 4)[::-1, :, :3]
    cv2.imwrite(os.path.join(OUT_TEX, 'glove_scan.jpg'), (np.clip(out['col'], 0, 1) * 255).astype(np.uint8)[:, :, ::-1],
                [cv2.IMWRITE_JPEG_QUALITY, 90])
    cv2.imwrite(os.path.join(OUT_TEX, 'glove_scan_n.png'), (np.clip(out['nrm'], 0, 1) * 255).astype(np.uint8)[:, :, ::-1])

    # pocket: from in front of the palm, the first leather hit along -X -> +X near the middle of the palm,
    # then a ball radius back out
    bvh = BVHTree.FromObject(hi, bpy.context.evaluated_depsgraph_get())
    hits = []
    for gy in np.linspace(-0.16, -0.10, 4):
        for gz in np.linspace(-0.02, 0.04, 4):
            loc, nrm, _, _ = bvh.ray_cast(Vector((-0.5, -gz, gy)), Vector((1, 0, 0)))
            if loc:
                hits.append((loc.x, gy, gz))
    hx = np.median([h[0] for h in hits]); pk = bpy.data.objects.new('pocket_scan', None); sc.collection.objects.link(pk)
    pk.location = (hx - 0.037, -0.01, -0.13)
    print('pocket (blender)', tuple(pk.location), 'from', len(hits), 'hits', flush=True)

    bpy.data.objects.remove(hi, do_unlink=True)
    bpy.ops.object.select_all(action='DESELECT'); lo.select_set(True); pk.select_set(True)
    bpy.ops.export_scene.gltf(filepath=OUT_GLB, export_format='GLB', use_selection=True, export_image_format='NONE',
                              export_materials='PLACEHOLDER')
    if '--preview' in sys.argv:
        nt = bm.node_tree; b = nt.nodes['Principled BSDF']
        ci = nt.nodes.new('ShaderNodeTexImage'); ci.image = bpy.data.images.load(os.path.join(OUT_TEX, 'glove_scan.jpg'))
        ni = nt.nodes.new('ShaderNodeTexImage'); ni.image = bpy.data.images.load(os.path.join(OUT_TEX, 'glove_scan_n.png'))
        ni.image.colorspace_settings.name = 'Non-Color'; nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(ci.outputs['Color'], b.inputs['Base Color']); nt.links.new(ni.outputs['Color'], nm.inputs['Color'])
        nt.links.new(nm.outputs['Normal'], b.inputs['Normal']); b.inputs['Roughness'].default_value = 0.55
        bpy.ops.wm.save_as_mainfile(filepath=os.path.join(TMP, 'preview.blend'))
    print('wrote', OUT_GLB)


if __name__ == '__main__':
    main()
