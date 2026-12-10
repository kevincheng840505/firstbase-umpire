# 一壘審挑戰 — Unity 版

Unity 6000.7.0f1、URP、Web Build Support。

- 選單 **Umpire > 1. Rebuild scene**：由 `Assets/Models`、`Assets/Textures` 重新產生場景、材質與球員（`Assets/Editor/ProjectBuilder.cs`）
- 選單 **Umpire > 2. Build Web**：輸出到 `Build/Web`（不進版控）
- 本機試玩：`node tools/serve.js Build/Web 8123`，開 <http://localhost:8123>
- 自動玩一輪並量 fps（Windows + Edge）：`node tools/playtest.js http://localhost:8123/ <輸出資料夾> <暫存設定檔資料夾>`
- 判決情境資料：`Assets/Scenarios/*.asset`（`Scenario`），之後的二、三壘與本壘攻防在這裡加
