# SAFE or OUT — 一壘審挑戰

一款原創的「一壘審判決」反應遊戲。你站在一壘審的位置，看跑者衝壘、球傳進一壘手的手套，
在畫面停住後的 **3 秒內** 判 **SAFE** 或 **OUT**。

## 怎麼玩

線上版：https://kevincheng840505.github.io/firstbase-umpire/ （電腦橫式、手機直式與橫式都能玩）。也可以直接用瀏覽器打開 repo 裡的 `index.html`（單一檔案、離線可用）。

- 每局 10 球，越後面差距越小、陷阱球越多。差距最小 25 毫秒，再小人眼就分不出先後。
- 首頁可以選一壘、二壘、三壘、本壘，或四個壘包混合，各有自己的最佳紀錄。二、三、本壘有滑壘、觸殺與封殺，陷阱是掉球、空手套、滑過頭、沒踩到本壘、捕手沒球擋路。
- 每日十球（一壘）：每天一組題目，所有人都一樣，一天一次（台灣時間午夜換題）。
- 練習：不限時、不計分，可以只練某一種球。第一次玩會先送兩顆暖身球。
- 成績頁會用最近 100 球分析你偏向判 SAFE 還是 OUT，以及多小的差距開始看錯。
- 球比腳先到 → OUT；腳先到 → SAFE。
- 聽聲音：「啪」是球進手套，「咚」是腳踩壘包。
- 陷阱球：一壘手接球前腳已離壘 → 就算球先到也是 SAFE。
- 你就是一壘審（第一人稱）：開場站在一壘後方界外，擊球後跑進內野站位。前幾球站在看得到來球的角度；越後面越是正對傳球方向的 90 度位置，只盯著壘包，看不到野手接球和傳球。
- 漏接：球掉出手套 → SAFE。
- 跳接：高飛傳球，一壘手跳起來接，要等腳落回壘包才算。
- 觸殺：一壘手被傳球拉離壘包，手套碰到跑者比跑者踩壘早 → OUT（兩者至少差 40 毫秒）。
- 計分：答對基本分 + 差距越小越高 + 判越快越高 + 連擊加分。
- 判完會有慢動作重播，右側兩個小畫面分別特寫「手套」和「跑者的腳」，並顯示相差幾毫秒。
- 鍵盤：← / A = SAFE、→ / L = OUT、空白鍵 = 下一球。

## 開發

```
src/template.html      版面與載入程式
src/style.css          樣式
src/park.js            球場：場地著色器、看台、觀眾、燈光、夜空
src/bases.js           二壘、三壘、本壘的球：盜壘、外野回傳、封殺、滑壘、觸殺
src/game.js            球員、動作、每球的時間軸、鏡頭、音效、計分
assets/models/         ballpark.glb、seats.bytes（看台與座位）、team.glb（球員與裝備）、motions.json（動作捕捉）
assets/textures/       看台、觀眾、草皮、紅土；team/ 是球衣、臉、手套
assets/glove/          掃描手套原檔；assets/motion/ 是動作捕捉原檔
assets/sounds/         擊球、進手套、踩壘、觀眾的錄音；assets/og.jpg 是分享連結時的預覽圖
assets/fonts/          Barlow Condensed、Noto Sans TC（只含用到的字）
vendor/                three.js r170 與 GLTFLoader（MIT）
tools/build.py         打包成單一 index.html
```

只改 `src/` 時，執行 `python3 tools/build.py` 重新產生 `index.html` 即可。

重建素材（`pip install bpy numpy pillow scipy`，不需要另外安裝 Blender）：

```
python tools/blender/build_stadium.py   球場：看台、休息區、記分板、燈塔、天際線，一張貼圖、一次繪製，燈光預先用 Cycles 烘焙
python tools/blender/build_crowd.py     觀眾：16 個人 × 4 種姿勢，由 assets/mh_web 的 MakeHuman（CC0）素材算圖
python tools/blender/bake_ground.py     草皮（真的一根一根的草算圖）與紅土貼圖
python tools/build_team.py              球員：上衣紮進褲腰、合頭的六片帽、重新上色的球衣、掃描手套
python3 tools/pack_motions.py           從 assets/motion/Motions.asset 轉出動作捕捉資料
python3 tools/build_sounds.py 資料夾    下載 Freesound 錄音並剪成遊戲用的聲音（需要 numpy 與 ffmpeg）
python3 tools/get_fonts.py              新增中文字後重抓字型
```

`team.glb` 的來源：`players_rb.glb`（`tools/rocketbox/build_rb_players.py`）、`players.glb`（`tools/blender/build_models.py`、`build_realistic.py`，只取球棒、球和骨架位置）。

素材來源：

- 球員：[Microsoft Rocketbox](https://github.com/microsoft/Microsoft-Rocketbox)（MIT），通用人物，不是任何真實球員的肖像。
- 打擊頭盔："Baseball Helmet" by Microsoft（Sketchfab），[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
- 手套：["Baseball Glove"](https://sketchfab.com/3d-models/baseball-glove-35b2e174e07047f4a7d3442b5ed921c0) by [Lead Black Tech](https://sketchfab.com/drebond)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。真手套的攝影測量掃描，去除廠牌標誌並縮成約 1 萬面（`tools/blender/build_scan_glove.py`）。
- 跑步、傳球、投球、揮棒：Mixamo 動作捕捉。一壘手的伸展、跳接、觸殺是手工逐格設定的關鍵姿勢（`src/game.js` 的 `F1`），以平滑曲線銜接。
- 聲音：Freesound 上的 CC0 錄音：[691975](https://freesound.org/s/691975/) bmadore（球場、擊球、歡呼）、[432502](https://freesound.org/s/432502/) keus92（進手套）、[480423](https://freesound.org/s/480423/) craigsmith（踩土）、[264378](https://freesound.org/s/264378/) HowardV（噓聲）、[504290](https://freesound.org/s/504290/) Joao_Janz（滑步）。
- 觀眾：MakeHuman（CC0）。字型：SIL Open Font License。

測試（Node 22 以上，不需安裝套件）：

```
python3 tools/build.py && node --test tests/*.test.js
```
