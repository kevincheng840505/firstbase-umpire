#!/usr/bin/env python3
"""Fetch the web fonts (SIL Open Font License) into assets/fonts, cut down to the characters the page uses. Run again after adding Chinese text
that is set in the display face; characters that are missing simply fall back to the system font."""
import pathlib, re, urllib.parse, urllib.request

root = pathlib.Path(__file__).resolve().parent.parent; out = root / 'assets/fonts'; out.mkdir(exist_ok=True)
code = re.sub(r'/\*.*?\*/|//[^\n]*', '', (root / 'src/game.js').read_text(encoding='utf-8'), flags=re.S) + (root / 'src/template.html').read_text(encoding='utf-8')
cjk = ''.join(sorted(set(re.findall(r'[\u3000-\u9fff\uff00-\uffef]', code)))); latin = ''.join(chr(c) for c in range(32, 127))


def get(family, text, name):
    url = f'https://fonts.googleapis.com/css2?family={family}&text={urllib.parse.quote(text)}'
    css = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'})).read().decode()
    data = urllib.request.urlopen(re.search(r'url\((https:[^)]+)\)', css).group(1)).read(); assert data[:4] == b'wOF2'
    (out / f'{name}.woff2').write_bytes(data); print(name, len(data) // 1024, 'KB')


get('Barlow+Condensed:wght@700', latin, 'barlow-700'); get('Barlow+Condensed:wght@800', latin, 'barlow-800'); get('Barlow+Condensed:ital,wght@1,800', latin, 'barlow-800i')
get('Noto+Sans+TC:wght@900', cjk, 'noto-tc')
