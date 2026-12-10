"""Drop named nodes from a .glb, plus every mesh / material / texture / image / buffer range only they used.

Pure Python, used by build.py: the .glb under assets/models stays complete (Blender and Unity read it),
only the copy embedded in index.html gets smaller.
"""
import json, struct


def _used(items):
    """old index -> new index for the indices in use, keeping their order"""
    return {old: new for new, old in enumerate(sorted(set(items)))}


def trim(data, drop):
    assert data[:4] == b'glTF', 'not a binary glTF'
    n = struct.unpack('<I', data[12:16])[0]
    j = json.loads(data[20:20 + n])
    blob = data[20 + n + 8:]
    unknown = set(j.get('extensionsUsed', []))
    assert not unknown and not j.get('animations') and 'cameras' not in j, 'glTF feature trim_glb does not handle'

    names = [nd.get('name') for nd in j['nodes']]
    missing = set(drop) - set(names)
    assert not missing, f'nodes to drop not in the model: {missing}'
    for nd in j['nodes']:
        assert nd.get('name') not in drop or not nd.get('children'), 'can only drop leaf nodes'

    # nodes
    nm = _used(i for i, nd in enumerate(j['nodes']) if nd.get('name') not in drop)
    remap = lambda lst: [nm[i] for i in lst if i in nm]
    j['nodes'] = [j['nodes'][i] for i in nm]
    for nd in j['nodes']:
        if 'children' in nd:
            nd['children'] = remap(nd['children'])
            if not nd['children']: del nd['children']
    for sc in j['scenes']: sc['nodes'] = remap(sc['nodes'])
    for sk in j.get('skins', []):
        assert all(i in nm for i in sk['joints']), 'a dropped node is a skin joint'
        sk['joints'] = remap(sk['joints'])
        if 'skeleton' in sk: sk['skeleton'] = nm[sk['skeleton']]

    # meshes -> materials -> textures -> images
    mm = _used(nd['mesh'] for nd in j['nodes'] if 'mesh' in nd)
    j['meshes'] = [j['meshes'][i] for i in mm]
    for nd in j['nodes']:
        if 'mesh' in nd: nd['mesh'] = mm[nd['mesh']]
    prims = [p for m in j['meshes'] for p in m['primitives']]
    ma = _used(p['material'] for p in prims if 'material' in p)
    j['materials'] = [j['materials'][i] for i in ma]
    for p in prims:
        if 'material' in p: p['material'] = ma[p['material']]
    slots = [s[k] for m in j['materials'] for s in (m, m.get('pbrMetallicRoughness', {})) for k in s if k.endswith('Texture')]
    tm = _used(s['index'] for s in slots)
    j['textures'] = [j['textures'][i] for i in tm]
    for s in slots: s['index'] = tm[s['index']]
    im = _used(t['source'] for t in j['textures'])
    j['images'] = [j['images'][i] for i in im]
    for t in j['textures']: t['source'] = im[t['source']]

    # accessors -> buffer views -> bytes
    refs = [(p['attributes'], k) for p in prims for k in p['attributes']] + [(p, 'indices') for p in prims if 'indices' in p]
    refs += [(tg, k) for p in prims for tg in p.get('targets', []) for k in tg]
    refs += [(sk, 'inverseBindMatrices') for sk in j.get('skins', []) if 'inverseBindMatrices' in sk]
    am = _used(o[k] for o, k in refs)
    j['accessors'] = [j['accessors'][i] for i in am]
    for o, k in refs: o[k] = am[o[k]]
    assert not any('sparse' in a for a in j['accessors']), 'sparse accessors not handled'
    holders = [a for a in j['accessors'] if 'bufferView' in a] + [i for i in j['images'] if 'bufferView' in i]
    vm = _used(h['bufferView'] for h in holders)
    out, views = bytearray(), []
    for i in vm:
        v = j['bufferViews'][i]; at = v.get('byteOffset', 0)
        out += b'\0' * (-len(out) % 4)
        new = dict(v, byteOffset=len(out))
        out += blob[at:at + v['byteLength']]
        views.append(new)
    out += b'\0' * (-len(out) % 4)
    j['bufferViews'] = views
    for h in holders: h['bufferView'] = vm[h['bufferView']]
    j['buffers'] = [{'byteLength': len(out)}]
    for k in ('textures', 'images'):
        if not j[k]: del j[k]

    js = json.dumps(j, separators=(',', ':'), ensure_ascii=False).encode()
    js += b' ' * (-len(js) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    return (struct.pack('<4sII', b'glTF', 2, total) + struct.pack('<I4s', len(js), b'JSON') + js
            + struct.pack('<I4s', len(out), b'BIN\0') + bytes(out))
