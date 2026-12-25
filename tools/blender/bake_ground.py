"""Seamless close-up tiles for the field shader (src/game.js): grass.webp (1 m, rendered blades), clay.webp (2 m) and ground_n.webp
(r, g = clay normal; b = clay height). Everything larger (mowing pattern, lines, wear) is computed in the shader.

    python tools/blender/bake_ground.py [output folder]      (pip install bpy numpy pillow scipy)
"""
import math
import os
import sys

import bpy
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))); OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'assets', 'textures')
S = 1024; rng = np.random.default_rng(11)


def grass(n=26000):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    p = rng.uniform(0, 1, (n, 2)); a = rng.uniform(0, 2 * math.pi, n); L = rng.uniform(0.022, 0.045, n); w = rng.uniform(0.0014, 0.0030, n); bend = rng.uniform(0.25, 1.1, n); tone = np.clip(rng.normal(0.5, 0.2, n), 0, 1)
    d = np.stack([np.cos(a), np.sin(a)], 1); s = np.stack([-d[:, 1], d[:, 0]], 1); V = []; seg = 3
    for k in range(seg + 1):
        t = k / seg; th = bend * t; h = L * np.sin(math.pi / 2 - th * 0.75) * t; r = L * np.sin(th) * t; ww = w * (1 - t ** 2 * 0.9)
        for sg in (-1, 1): V.append(np.column_stack([p + d * r[:, None] + s * (ww * sg)[:, None], h]))
    V = np.stack(V, 1).reshape(-1, 3); b = np.arange(n) * 2 * (seg + 1); F = np.concatenate([np.stack([b + 2 * k, b + 2 * k + 1, b + 2 * k + 3, b + 2 * k + 2], 1) for k in range(seg)])
    me = bpy.data.meshes.new('g'); me.from_pydata(V.tolist(), [], F.tolist()); at = me.color_attributes.new('tone', 'FLOAT_COLOR', 'POINT'); c = np.repeat(np.stack([tone, rng.random(n), rng.random(n), np.ones(n)], 1), 2 * (seg + 1), 0); at.data.foreach_set('color', c.ravel())
    m = bpy.data.materials.new('g'); m.use_nodes = True; nt = m.node_tree; pr = nt.nodes['Principled BSDF']; pr.inputs['Roughness'].default_value = 0.55; pr.inputs['Specular IOR Level'].default_value = 0.25
    v = nt.nodes.new('ShaderNodeVertexColor'); v.layer_name = 'tone'; sep = nt.nodes.new('ShaderNodeSeparateColor'); ramp = nt.nodes.new('ShaderNodeValToRGB'); e = ramp.color_ramp.elements
    e[0].color = (0.030, 0.085, 0.012, 1); e[1].color = (0.150, 0.270, 0.050, 1); x = ramp.color_ramp.elements.new(0.5); x.color = (0.070, 0.165, 0.026, 1); x = ramp.color_ramp.elements.new(0.97); x.color = (0.24, 0.24, 0.09, 1)
    nt.links.new(v.outputs[0], sep.inputs[0]); nt.links.new(sep.outputs[0], ramp.inputs[0]); nt.links.new(ramp.outputs[0], pr.inputs['Base Color']); me.materials.append(m)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1): o = bpy.data.objects.new('g', me); o.location = (i, j, 0); sc.collection.objects.link(o)
    bpy.ops.mesh.primitive_plane_add(size=3, location=(0.5, 0.5, 0)); gm = bpy.data.materials.new('s'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.028, 0.035, 0.012, 1); bpy.context.object.data.materials.append(gm)
    w_ = bpy.data.worlds.new('w'); w_.use_nodes = True; w_.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); w_.node_tree.nodes['Background'].inputs[1].default_value = 1.6; sc.world = w_
    for rz in (0.4, 2.6, 4.5): l = bpy.data.lights.new('l', 'SUN'); l.energy = 1.3; l.angle = 0.3; o = bpy.data.objects.new('l', l); o.rotation_euler = (0.75, 0, rz); sc.collection.objects.link(o)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 1; o = bpy.data.objects.new('c', c); o.location = (0.5, 0.5, 2); sc.collection.objects.link(o); sc.camera = o
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 3; sc.render.resolution_x = sc.render.resolution_y = S; sc.view_settings.view_transform = 'Standard'
    os.makedirs(os.path.join(ROOT, 'build'), exist_ok=True); sc.render.filepath = os.path.join(ROOT, 'build', 'grass.png'); bpy.ops.render.render(write_still=True)
    a = np.asarray(Image.open(sc.render.filepath).convert('RGB'), float); low = np.stack([gaussian_filter(a[..., k], 60, mode='wrap') for k in range(3)], -1); a = a * (a.mean((0, 1)) / low) ** 0.8          # no visible repeat
    a *= np.array([92, 124, 50]) / a.mean((0, 1)); Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'grass.webp'), quality=84, method=6); print('grass', a.mean((0, 1)))


def spectrum(beta, lo=1):
    f = np.fft.fftfreq(S) * S; k = np.hypot(*np.meshgrid(f, f)); k[0, 0] = 1; z = np.fft.ifft2(np.fft.fft2(rng.normal(size=(S, S))) * k ** -beta * (k >= lo)).real; return (z - z.mean()) / z.std()


def clay():
    """Raked infield clay: fine crumbs over a soft uneven bed, a few pebbles, faint drag-mat lines."""
    h = 0.55 * spectrum(1.7, 3) + 0.45 * spectrum(0.9, 24); y = np.arange(S)[:, None]; wob = map_coordinates(spectrum(2.2, 2), np.meshgrid(np.arange(S), np.arange(S), indexing='ij'), order=0); h += 0.30 * np.sin(2 * math.pi * (y * 26 / S) + wob * 1.1)
    peb = np.zeros((S, S)); shade = np.zeros((S, S))
    for _ in range(5200):
        r = 0.8 + rng.exponential(1.0); r = min(r, 5.5); cx, cy = rng.integers(0, S, 2); q = int(r + 2); gy, gx = np.mgrid[-q:q + 1, -q:q + 1]; e = rng.uniform(0.7, 1.3); d = np.clip(1 - (gx * gx * e + gy * gy / e) / (r * r), 0, 1); ix = np.ix_((cy + np.arange(-q, q + 1)) % S, (cx + np.arange(-q, q + 1)) % S)
        peb[ix] = np.maximum(peb[ix], np.sqrt(d) * r * 0.55); shade[ix] = np.where(d > 0, rng.normal(0, 1), shade[ix])
    H = h * 0.75 + peb * 1.1; gx = (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * 0.55; gy = (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * 0.55; n = np.stack([-gx, -gy, np.ones_like(gx)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    cav = H - gaussian_filter(H, 5, mode='wrap'); cav /= cav.std(); t = 0.045 * spectrum(1.4, 4) + 0.05 * np.clip(cav, -2.5, 2) + 0.05 * shade; col = np.array([158, 104, 70.]) * (1 + t[..., None] * np.array([1, 1.05, 1.15])); hue = 0.03 * spectrum(1.8, 3)[..., None]; col *= 1 + hue * np.array([0.6, 0, -0.8])
    Image.fromarray(np.clip(col, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'clay.webp'), quality=84, method=6)
    hh = np.clip((H - H.mean()) / (6 * H.std()) + 0.5, 0, 1); N = np.concatenate([n[..., :1] * 0.5 + 0.5, -n[..., 1:2] * 0.5 + 0.5, hh[..., None]], -1); Image.fromarray((N * 255).astype(np.uint8)).save(os.path.join(OUT, 'ground_n.webp'), quality=70, method=6)


clay(); grass()
