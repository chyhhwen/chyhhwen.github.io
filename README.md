# 小赤的後花園 · chyhhwen.github.io

小赤的個人網站：<https://chyhhwen.github.io/>

一座浮在天上的方塊小島，每個作品是島上的一個地方。往下捲，貓會帶路，鏡頭跟著走。

- **天色跟著台灣的時間走**：用真的太陽位置算日出、日落，晚上會點燈；季節也會換，冬天島上會積雪。右上角的時鐘可以自己調。
- **整座島都是程式蓋的**：沒有模型檔。`garden/world.js` 一格一格把方塊擺出來，再合併成十一萬多個面。
- **「全部作品」每天自動更新**：GitHub Actions 抓公開的專案清單，新專案不用改網頁就會出現。
- 棋盤上重播的是 1858 年的 Opera Game（Morphy 在巴黎歌劇院下的那盤）；貓可以摸。

## 改內容

| 想改什麼 | 改哪裡 |
| --- | --- |
| 每一站的文字、獲獎、關於 | `index.html` |
| 「全部作品」裡的中文名稱、說明、分類 | `data/notes.json`（沒寫的專案會用 GitHub 上的名字和簡介） |
| 不想列出來的專案 | `data/notes.json` 的 `hide` |
| 島上的建築 | `assets/js/garden/world.js` |
| 鏡頭停在哪裡、貓怎麼走 | `assets/js/garden/places.js` |
| 天空和燈光的顏色 | `assets/js/sky.js` |
| 分享到社群的預覽圖 | `img/og.jpg`（1200×630） |
| 分頁圖示 | `favicon.svg`、`favicon.ico`、`img/icon-180.png`，改完把 HTML 裡的 `?v=3` 加一 |

新增獎項：在 `index.html` 的 `<ol class="awards">` 加一行。燈籠目前有 12 座，數量寫在 `world.js` 的 `AWARD_SPOTS` 和 `AWARDS`。

標題是像素字型，只包含用得到的字。改了標題或作品名稱後，如果有字變成別的字型，就照 `tools/subset-font.py` 開頭的說明重跑一次。

## 自動更新作品清單

`.github/workflows/sync-repos.yml` 每天早上 4:17 跑 `tools/sync-repos.mjs`，清單有變才會 commit `data/repos.json`，然後請 GitHub Pages 重新發布。

- 因為機器人會 commit，**自己要推之前先 `git pull`**。
- 想馬上更新：到 GitHub 的 Actions 頁面按 Run workflow，或在本機執行 `node tools/sync-repos.mjs`。
- 不想要自動更新：刪掉那個 yml 就好，網站照常運作。

## 在本機預覽

```sh
py -m http.server 8000        # macOS／Linux 用 python3
```

再打開 <http://localhost:8000/>。直接雙擊 `index.html` 不行。

| 網址參數 | 作用 |
| --- | --- |
| `?hour=18&season=autumn` | 直接看某個時間和季節（spring／summer／autumn／winter） |
| `?fx=off` | 關掉 3D，每一站改放圖片 |
| `?webgl` | 強制用 WebGL 2 |
| `?hq` | 不自動降低畫質（截圖用） |

## 檔案

```text
index.html                 所有文字內容
404.html                   找不到頁面
assets/css/main.css        全部樣式
assets/js/boot.js          最先執行：塗天空、決定要不要開 3D
assets/js/sky.js           太陽位置、天色、季節
assets/js/main.js          捲動、時鐘、地圖、作品清單
assets/js/garden/          3D 花園（需要的時候才載入）
  world.js                   蓋島（在 Web Worker 裡跑）
  mesh.js                    方塊合併成面、算光
  cast.js  actors.js         貓和會動的東西
  materials.js  index.js     材質、鏡頭、畫質控制
  places.js                  每個地方的位置和鏡頭
data/                      作品清單和中文說明
img/places/                沒有 3D 時每一站的圖
assets/fonts/              俐方體 11 號的子集
assets/vendor/three/       自己放的 three.js
tools/                     維護用的小程式，網站不會載入
```

GitHub Pages 直接發布 `main` 分支，沒有建置步驟。

## 3D 和效能

- three.js r187 的 `WebGPURenderer`；瀏覽器沒有 WebGPU 就自動改用 WebGL 2。
- 跑不動的時候會先降解析度，再關光暈。被清單蓋住或切到別的分頁就停止繪圖。
- 系統開了「減少動態效果」、瀏覽器不支援，或自己關掉 3D 時，改成文字加圖片，內容一樣完整。

## 隱私

- 沒有第三方請求：three.js、字型、圖片都放在這裡。沒有 cookie、沒有追蹤。
- 嚴格的 CSP：只准載入自己的檔案，不允許行內 script 或 style。外部連結都加 `rel="noopener noreferrer"`。

## 更新 three.js

在 repo 以外的空資料夾執行：

```sh
npm i three@<版本> esbuild
node <repo路徑>/tools/vendor-three.mjs ./node_modules <repo路徑>
```

## 授權

- 網站內容、照片與文字 © 小赤，保留所有權利。
- 貓的造型來自[毛球貓 YarnCat](https://github.com/chyhhwen/Yarncat)。
- three.js：MIT License（`assets/vendor/three/LICENSE`）。
- [俐方體 11 號 Cubic 11](https://github.com/ACh-K/Cubic-11)：SIL Open Font License 1.1（`assets/fonts/Cubic-11-OFL.txt`）。
