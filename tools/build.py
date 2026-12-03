#!/usr/bin/env python3
"""Bundle src/ + vendor/three into a single self-contained index.html (works offline / from file://)."""
import pathlib, re

root = pathlib.Path(__file__).resolve().parent.parent
tpl = (root / 'src/template.html').read_text(encoding='utf-8')
css = (root / 'src/style.css').read_text(encoding='utf-8')
game = (root / 'src/game.js').read_text(encoding='utf-8')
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

out = tpl.replace('/*__CSS__*/', css).replace('/*__THREE__*/', three).replace('/*__GAME__*/', game)
(root / 'index.html').write_text(out, encoding='utf-8')
print('wrote index.html', len(out) // 1024, 'KB')
