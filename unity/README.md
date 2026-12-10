# 一壘審挑戰 — Unity 版

Unity 6000.7.0f1、URP、Web Build Support。

- 選單 **Umpire > 1. Rebuild scene**：由 `Assets/Models`、`Assets/Textures` 重新產生場景、材質與球員（`Assets/Editor/ProjectBuilder.cs`）
- 選單 **Umpire > 2. Build Web**：輸出到 `Build/Web`（不進版控）
- 發佈：`Build/Web` 的輸出要複製到 `unity-build` 分支的 `Build/` 並 push；`main` 不追蹤 `play/Build`。部署時 `.github/workflows/pages.yml` 會把 `main` 和 `unity-build` 組裝起來發到 GitHub Pages（Pages 的 Build and deployment 要設成 GitHub Actions），所以 `/play/` 的 Unity 版照常能開。
- 本機試玩：`node tools/serve.js Build/Web 8123`，開 <http://localhost:8123>
- 自動玩一輪並量 fps（Windows + Edge）：`node tools/playtest.js http://localhost:8123/ <輸出資料夾> <暫存設定檔資料夾>`
- 判決情境資料：`Assets/Scenarios/*.asset`（`Scenario`），之後的二、三壘與本壘攻防在這裡加
