# Rocketbox player prototype (WIP)

Prototype for replacing the MakeHuman players with Microsoft Rocketbox avatars (MIT,
https://github.com/microsoft/Microsoft-Rocketbox) driven by Rocketbox mocap clips.
Not wired into the game yet.

1. Sparse-clone the Rocketbox repo to ../rb (Sports_Male_02 + Animations/*/m_*).
2. `python rb_dump.py -- <fbx> sm02.npz` (bpy) dumps UV/3D/bone data per triangle.
3. `python3 regions.py sm02.npz <body_color.tga> 1024 sm02_reg.npy` classifies texels into jersey/pants/socks/shoe from bone + height (pants end at z=0.40 m, below the knee).
4. `python3 bake.py ...` paints the uniform colours (folds come from the normal map).
5. `python rb_export.py -- m_run_fast_01 m_idle_neutral_01` retargets clips (world-space copy, rest poses differ between files) and writes rb_player.glb.
6. `node shot.js '{...}'` swaps the runner in the built game for screenshots.

## v5 (rb_export2.py)
Base character Pilot_Male_03 (short-sleeve shirt + slacks); the pilot cap shells are deleted.
Helmet: "Baseball Helmet" by Microsoft on Sketchfab, CC BY 4.0 (credit required) — STL supplied by Kevin,
rotated 50° about X, decimated to ~6k tris and parented to Bip01 Head. Not committed; pass its path in helmet.stl.

## Game build (players_rb.glb)

```
RB=../rb HELMET_STL=/path/to/baseball-helmet.stl python build_rb_players.py -- ../../assets/models/players_rb.glb
python3 ../../tools/build.py
```
- textures/: kit textures (home / away / ump) already recoloured, sponsor print removed with delogo.py.
- The helmet STL ("Baseball Helmet" by Microsoft, Sketchfab, CC BY 4.0) is not committed; download it from Sketchfab.
- shot2.js: screenshot a figure in a frozen play (`node shot2.js '{"out":"a.png","who":"F1B","dt":0}'`).
