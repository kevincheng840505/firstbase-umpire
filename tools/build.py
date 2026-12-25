#!/usr/bin/env python3
"""Bundle src/ + vendor/three into a single self-contained index.html (works offline / from file://)."""
import base64, pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
tpl = (root / 'src/template.html').read_text(encoding='utf-8')
css = (root / 'src/style.css').read_text(encoding='utf-8')
FONTS = [('Barlow Condensed', 700, 'normal', 'barlow-700'), ('Barlow Condensed', 800, 'normal', 'barlow-800'), ('Barlow Condensed', 800, 'italic', 'barlow-800i'), ('Noto Sans TC UI', '700 900', 'normal', 'noto-tc')]
css = ''.join(f"@font-face{{font-family:'{n}';font-weight:{w};font-style:{st};src:url(data:font/woff2;base64,{base64.b64encode((root / f'assets/fonts/{f}.woff2').read_bytes()).decode()}) format('woff2')}}\n" for n, w, st, f in FONTS) + css
game = (root / 'src/game.js').read_text(encoding='utf-8')
park = (root / 'src/park.js').read_text(encoding='utf-8')
bases = (root / 'src/bases.js').read_text(encoding='utf-8')
three = (root / 'vendor/three.module.min.js').read_text(encoding='utf-8')

# turn the ES module's trailing `export{a as B,...};` into `window.THREE={B:a,...}`
m = re.search(r'export\{([^}]*)\};?\s*$', three)
assert m, 'export block not found'
pairs = []
for item in m.group(1).split(','):
    local, _, name = item.strip().partition(' as ')
    pairs.append(f'{name or local}:{local}')
three = '(function(){' + three[:m.start()] + 'window.THREE={' + ','.join(pairs) + '};})();'
three = three.replace('</script', '<\\/script')



def es_to_iife(src, ns):
    """wrap an example ES module: imports from 'three' / BufferGeometryUtils become globals, exports go on window[ns]"""
    src = re.sub(r"import\s*\{([^}]*)\}\s*from\s*'three';", lambda m: 'const {' + m.group(1) + '} = window.THREE;', src)
    src = re.sub(r"import\s*\{([^}]*)\}\s*from\s*'[^']*BufferGeometryUtils\.js';", lambda m: 'const {' + m.group(1) + '} = window.__BGU;', src)
    names = re.findall(r'^export (?:function|class|const) (\w+)', src, flags=re.M)
    src = re.sub(r'^export (function|class|const) ', r'\1 ', src, flags=re.M)
    m = re.search(r'^export\s*\{([^}]*)\};?', src, flags=re.M)
    if m:
        names += [n.strip() for n in m.group(1).split(',') if n.strip()]
        src = src[:m.start()] + src[m.end():]
    return '(function(){' + src + '\nwindow.' + ns + '={' + ','.join(names) + '};})();'


bgu = es_to_iife((root / 'vendor/BufferGeometryUtils.js').read_text(encoding='utf-8'), '__BGU')
gltf = es_to_iife((root / 'vendor/GLTFLoader.js').read_text(encoding='utf-8'), '__GLTF')
gltf = bgu + '\n' + gltf + '\nwindow.THREE.GLTFLoader = window.__GLTF.GLTFLoader;'
b64 = lambda f: base64.b64encode((root / 'assets' / f).read_bytes()).decode()
webp = lambda f: '"data:image/webp;base64,' + b64(f) + '"'
team = sorted((root / 'assets/textures/team').glob('*.webp'))
models = 'window.__GLB={' + ','.join(f'{n}:"{b64(f"models/{n}.glb")}"' for n in ('ballpark', 'team')) + '};'
models += 'window.__BIN={seats:"' + b64('models/seats.bytes') + '"};'
models += 'window.__SND={hits:' + (root / 'assets/sounds/hits.json').read_text() + ',' + ','.join(f'{n}:"{b64(f"sounds/{n}.mp3")}"' for n in ('bed', 'cheer', 'boo')) + '};'
models += 'window.__MOTIONS=' + (root / 'assets/models/motions.json').read_text() + ';'
models += 'window.__IMG={' + ','.join([f'{k}:{webp(f"textures/{f}.webp")}' for k, f in {'ballparkTex': 'ballpark', 'crowd': 'crowd', 'grass': 'grass', 'clay': 'clay', 'groundN': 'ground_n'}.items()]
                                       + [f'"team/{f.stem}":{webp(f"textures/team/{f.name}")}' for f in team]) + '};'

out = (tpl.replace('/*__CSS__*/', css).replace('/*__THREE__*/', three)
       .replace('/*__GLTF__*/', gltf.replace('</script', '<\\/script'))
       .replace('/*__MODELS__*/', models).replace('/*__PARK__*/', park).replace('/*__BASES__*/', bases).replace('/*__GAME__*/', game))
(root / 'index.html').write_text(out, encoding='utf-8')
print('wrote index.html', len(out) // 1024, 'KB')
