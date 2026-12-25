#!/usr/bin/env python3
"""assets/sounds/*: cut the game's sounds from recordings on Freesound (all Creative Commons 0). Needs numpy and ffmpeg.

    python3 tools/build_sounds.py FOLDER     downloads the previews into FOLDER (kept if already there), then cuts them

hits.json   short sounds as raw 16-bit samples, each starting exactly at its attack. An mp3 would add a few hundredths of a
            second of silence that differs by browser, and in this game a few hundredths decide the call.
*.mp3       the crowd: a loop, a cheer, boos"""
import base64, json, pathlib, subprocess, sys, urllib.request, wave
import numpy as np

SR = 22050
root = pathlib.Path(__file__).resolve().parent.parent
work = pathlib.Path(sys.argv[1]); work.mkdir(parents=True, exist_ok=True)
SOURCES = {
    'park': '691/691975_5111753',      # Target Field, a home run (bmadore)
    'boo': '264/264378_1654262',       # crowd booing (HowardV)
    'glove': '432/432502_3972347',     # baseball into glove (keus92)
    'steps': '480/480423_2524442',     # running on dirt (craigsmith, USC optical effects)
    'slide': '504/504290_9961300',     # boots, dirt, foot slide (Joao_Janz)
}


def load(name):
    mp3, wav = work / f'{name}.mp3', work / f'{name}.wav'
    if not mp3.exists():
        urllib.request.urlretrieve(f'https://cdn.freesound.org/previews/{SOURCES[name]}-hq.mp3', mp3)
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', mp3, '-ac', '1', '-ar', str(SR), wav], check=True)
    with wave.open(str(wav)) as w:
        return np.frombuffer(w.readframes(-1), np.int16) / 32768


def hit(x, near, length, fade=0.4, peak=0.95):
    """the attack nearest after `near` seconds: from half a millisecond before it, faded out over the last part"""
    a = int(near * SR); s = x[a:a + int(0.25 * SR)]
    k = a + int(np.argmax(np.abs(s) > 0.35 * np.abs(s).max())) - SR // 2000
    s = x[k:k + int(length * SR)].copy(); n = int(len(s) * fade)
    s[-n:] *= np.linspace(1, 0, n) ** 2
    return s / np.abs(s).max() * peak


def loop(x, a, b, cross=1.5):
    """seconds a..b as a seamless loop: the end is blended into what comes before the start"""
    n = int(cross * SR); s = x[int(a * SR):int(b * SR)].copy(); t = np.linspace(0, np.pi / 2, n)
    s[-n:] = s[-n:] * np.cos(t) + x[int(a * SR) - n:int(a * SR)] * np.sin(t)
    return s


def mp3(name, s, rate, rms):
    s = s * (rms / np.sqrt((s ** 2).mean())); s = np.tanh(s)
    raw = (s * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', '-', '-b:a', rate,
                    root / f'assets/sounds/{name}.mp3'], input=raw, check=True)


park, boo, glove, steps, slide = (load(n) for n in SOURCES)
hits = {'crack': hit(park, 14.08, 0.12), 'pop0': hit(glove, 1.46, 0.14), 'pop1': hit(glove, 3.50, 0.14), 'pop2': hit(glove, 9.52, 0.14),
        'step0': hit(steps, 0.62, 0.16), 'step1': hit(steps, 1.49, 0.16), 'step2': hit(steps, 4.67, 0.16), 'slide': hit(slide, 0.33, 0.7, 0.6)}
(root / 'assets/sounds/hits.json').write_text(json.dumps({'rate': SR, **{k: base64.b64encode((v * 32767).astype('<i2').tobytes()).decode() for k, v in hits.items()}}))
bed = loop(park, 2, 12.5)
pad = int(0.2 * SR)                                    # the loop runs inside the file, clear of the encoder's padding (LOOP in game.js)
mp3('bed', np.concatenate([bed[-pad:], bed, bed[:pad]]), '48k', 0.12)
cheer = park[int(14.45 * SR):int(20 * SR)].copy(); n = int(2.5 * SR); cheer[-n:] *= np.linspace(1, 0, n); mp3('cheer', cheer, '56k', 0.2)
b = boo[int(1 * SR):int(5 * SR)].copy(); n = int(2 * SR); b[-n:] *= np.linspace(1, 0, n); b[:SR // 3] *= np.linspace(0, 1, SR // 3); mp3('boo', b, '48k', 0.2)
print({k: round(len(v) / SR, 2) for k, v in hits.items()}, sum(f.stat().st_size for f in (root / 'assets/sounds').iterdir()) // 1024, 'KB')
