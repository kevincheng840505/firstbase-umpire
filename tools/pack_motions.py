#!/usr/bin/env python3
"""assets/models/motions.json for the browser game, from the motion-capture clips kept in assets/motion/Motions.asset (baked with Unity, whose text format it is in).

Per clip: name, fps, key (seconds at release / contact / left foot down), frames, loop, hip (height over standing hip height) and rot: base64 of
int16 quaternions (x, y, z, w) / 32767, 15 joints a frame in the order below, local to the pose rig, right-handed (x mirrored from Unity)."""
import base64, json, pathlib, re, struct

root = pathlib.Path(__file__).resolve().parent.parent
clips = []
for part in re.split(r'\n  - name: ', (root / 'assets/motion/Motions.asset').read_text())[1:]:
    field = lambda k: re.search(rf'\n    {k}: (.*)', part).group(1)
    q = [[float(v) for v in m] for m in re.findall(r'\{x: ([^,]+), y: ([^,]+), z: ([^,]+), w: ([^}]+)\}', part)]
    hip = [float(v) for v in re.findall(r'\n    - ([-\d.e]+)', part[part.index('\n    hip:'):])]
    frames = int(field('frames')); assert len(q) == frames * 15 and len(hip) == frames, (len(q), len(hip), frames)
    raw = b''.join(struct.pack('<4h', *(round(max(-1, min(1, v)) * 32767) for v in (x, -y, -z, w))) for x, y, z, w in q)
    clips.append(dict(name=part.split('\n')[0].strip(), fps=float(field('fps')), key=round(float(field('key')), 5), frames=frames, loop=field('loop') == '1', hip=[round(h, 4) for h in hip], rot=base64.b64encode(raw).decode()))
joints = 'pelvis torso head sh_L el_L hand_L sh_R el_R hand_R hip_L kn_L toe_L hip_R kn_R toe_R'.split()
out = root / 'assets/models/motions.json'
out.write_text(json.dumps(dict(joints=joints, clips=clips), separators=(',', ':')))
print([(c['name'], c['frames'], c['key'], c['loop']) for c in clips], out.stat().st_size // 1024, 'KB')
