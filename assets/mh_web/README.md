# MakeHuman assets (CC0)

The players are built from MakeHuman's CC0 assets: the hm08 base mesh, its macro targets and default
rig weights, the young adult male skin textures (asian, caucasian, african), eye texture, and these
worn items, each CC0 in its own `.mhclo`/`.mhmat` header:

| Item | Used as | Author |
|---|---|---|
| toigo_basic_tucked_t-shirt (Tucked T-shirt) | jersey | MRT |
| toigo_wool_pants (Trousers) | baseball pants | MRT |
| shoes05 (Sneakers) | cleats | MakeHuman team |
| short04 (Short, cropped) | hair | MakeHuman team |
| eyebrow001, eyelashes01, low-poly eyes | face | MakeHuman team |

http://www.makehumancommunity.org — released under CC0 1.0 (public domain).

The files are in the web layout written by the VRM Avatar Maker's asset pipeline
(https://github.com/ffunch/vrm-avatar-maker, MIT): `*.json` describe the binary layouts in `*.bin.gz`.
`tools/blender/mh_assets.py` reads them; `tools/blender/build_realistic.py` builds the players.
