# SAFE or OUT — 一壘審挑戰

一款原創的「一壘審判決」反應遊戲。你站在一壘審的位置，看跑者衝壘、球傳進一壘手的手套，
在畫面停住後的 **3 秒內** 判 **SAFE** 或 **OUT**。

## 怎麼玩

線上版：https://kevincheng840505.github.io/firstbase-umpire/ （Unity 版，電腦橫式、手機直式）。

原本的 Three.js 網頁版移到 https://kevincheng840505.github.io/firstbase-umpire/classic/ ；在本機也可以直接用瀏覽器打開 repo 裡的 `index.html`（單一檔案、離線可用）。

- 每局 10 球，越後面差距越小（最後幾球只差幾十毫秒）。
- 球比腳先到 → OUT；腳先到 → SAFE。
- 聽聲音：「啪」是球進手套，「咚」是腳踩壘包。
- 陷阱球：一壘手接球前腳已離壘 → 就算球先到也是 SAFE。
- 你就是一壘審（第一人稱）：開場站在一壘後方界外，擊球後跑進內野站位。前幾球站在看得到來球的角度；越後面越是正對傳球方向的 90 度位置，只盯著壘包，看不到野手接球和傳球。
- 漏接：球掉出手套 → SAFE。
- 跳接：高飛傳球，一壘手跳起來接，要等腳落回壘包才算。
- 觸殺：一壘手被傳球拉離壘包，手套碰到跑者比跑者踩壘早 → OUT。
- 計分：答對基本分 + 差距越小越高 + 判越快越高 + 連擊加分。
- 判完會有慢動作重播，右上角兩個小畫面分別特寫「手套」和「跑者的腳」，並顯示相差幾毫秒。
- 鍵盤：← / A = SAFE、→ / L = OUT、空白鍵 = 下一球。

## 開發

```
src/template.html   版面
src/style.css       樣式
src/game.js         遊戲邏輯（three.js 3D 場景、時間軸、音效、計分）
assets/blender/     Blender 原始檔（players.blend、stadium.blend），可直接用 Blender 打開
assets/models/      匯出的 GLB 模型
tools/blender/build_models.py   用 Blender Python 程序化建出所有模型並匯出
tools/blender/build_realistic.py  寫實球員：MakeHuman（CC0）人體、照片級皮膚、眼睛、頭髮、衣服鞋子，套成棒球制服後綁骨架匯出
tools/blender/mh_assets.py      讀取 MakeHuman 素材（人體變形、衣物貼合）
assets/mh_web/      MakeHuman CC0 素材（人體、皮膚貼圖、衣服、頭髮，見該資料夾 README）
tools/rocketbox/build_rb_players.py  新球員：Microsoft Rocketbox（MIT）人物 + 頭盔，匯出 assets/models/players_rb.glb
vendor/             three.js r170 與 GLTFLoader（MIT）
tools/build.py      把程式碼和模型打包成單一 index.html
```

所有 3D 模型（球員各部位、帽子、頭盔、手套、球棒、球鞋、棒球、壘包、投手丘、全壘打牆、看台、休息區、照明塔、界外標竿、本壘後網、記分板）都由 Blender 建出。球員用 MakeHuman 社群的 CC0 寫實素材（照片級皮膚貼圖、眼睛、頭髮、衣物）組成，是通用人物，不是任何真實球員的肖像。

目前畫面上的球員用 [Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)（MIT）寫實人物：上半身是 Sports_Male_02/03 的運動上衣，下半身是 Pilot_Male_03 的長褲，貼圖重新上色成主隊、客隊、裁判三套。動作仍由遊戲內的姿勢骨架驅動，每格轉到 Rocketbox 骨架上。

打擊頭盔："Baseball Helmet" by Microsoft（Sketchfab），授權 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。

手套（Unity 版）：["Baseball Glove"](https://sketchfab.com/3d-models/baseball-glove-35b2e174e07047f4a7d3442b5ed921c0) by [Lead Black Tech](https://sketchfab.com/drebond)，授權 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。真手套的攝影測量掃描，由 `tools/blender/build_scan_glove.py` 轉正、去除廠牌標誌、縮成約 1 萬面並烘焙貼圖。

重建模型（需要 Blender 4.2 以上，或 `pip install bpy`）：

```
blender -b -P tools/blender/build_models.py
python3 tools/build.py
```

只改 `src/` 時，執行 `python3 tools/build.py` 重新產生 `index.html` 即可。

球場地面貼圖由 `tools/bake_field.py` 預先畫好（需要 numpy、Pillow），只有要改球場時才需重跑。

測試（Node 22 以上，不需安裝套件）：

```
python3 tools/build.py && node --test tests/*.test.js
```
