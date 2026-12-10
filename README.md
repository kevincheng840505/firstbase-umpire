# Unity Web Build（發佈用分支）

這個分支只放 Unity Web 的建置輸出，給 GitHub Pages 部署用的。

- 內容就是原本 `main` 上 `play/Build/` 的四個檔案：`Web.data.unityweb`、`Web.wasm.unityweb`、`Web.framework.js.unityweb`、`Web.loader.js`
- 不要直接改這裡的檔案。重新在 Unity 裡 Build Web 之後，把 `Build/Web` 的輸出複製過來 commit 並 push。
- `main` 上不追蹤這些檔案（`play/` 在 `.gitignore`）；部署時由 `.github/workflows/pages.yml` 把這個分支的內容組裝進 `play/Build/` 再發佈到 Pages。
