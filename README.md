# 小赤 · chyhhwen.github.io

小赤的個人網站：<https://chyhhwen.github.io/>

整頁背後是一套即時運算的 3D 粒子系統（最多 131,072 顆粒子），捲動時會依序變成六種形狀：

| 區塊 | 形狀 |
| --- | --- |
| 首頁 | 用網站字型取樣出來的立體「赤」字 |
| 關於我 | 環繞照片、帶光環的星球 |
| 專注領域 | 機器人齒輪 |
| 競賽歷程 | 三旋臂星系 |
| 精選作品 | 節點網路，資料封包沿著連線來回傳遞 |
| 聯絡 | 夕陽下的海面（赤日） |

## 技術

- **Three.js r187 `WebGPURenderer` + TSL**：粒子的物理與變形全在 GPU 的 compute shader 裡算；不支援 WebGPU 的瀏覽器會自動改用 WebGL 2。
- 3D 沒有開的時候（瀏覽器不支援、系統開了「減少動態效果」，或自己關掉），首頁改顯示純 CSS 的「赤」字；齒輪與網路則換成用同一份幾何畫成的靜態 SVG（直接寫在 `index.html` 裡，沒有額外請求）。
- 粒子數依裝置自動調整：GPU 若跑不動，會先降低解析度，再關掉光暈（bloom）。
- 不論粒子數多少、螢幕多大，粒子的大小與亮度都會換算成「每個像素的光量」，所以每種形狀看起來都一樣。
- 3D 形狀放在哪裡、多大，由 HTML 上的 `[data-anchor]` 元素決定，也就是由 CSS 版面決定。在錨點元素上設定 CSS 變數 `--fx-gain` 可以單獨調整該形狀的亮度（手機版的星系就用它調暗）。
- CSS：scroll-driven animations、`@property`、Popover API + `@starting-style`、View Transitions、`color-mix()`、`linear()` easing、`:has()`。舊瀏覽器有 IntersectionObserver 等備援。
- 互動：滑鼠會撥開粒子，點一下空白處會引爆衝擊波；右上角的「3D」可以隨時關掉特效（選擇會記住）。系統開了「減少動態效果」時，預設就不開 3D。

## 隱私與安全

- **零第三方請求**：three.js、字型、圖片全部放在本站。沒有 CDN、沒有 Google Fonts、沒有分析或追蹤程式、沒有 Cookie。
- **嚴格的 CSP**：只允許載入本站自己的檔案，不允許行內 script 或 style。所有外部連結都加上 `rel="noopener noreferrer"`，並以 `no-referrer` 送出。
- 頁面上沒有 Email、電話等聯絡資料，只放 GitHub 連結。
- `.gitignore` 排除了 `.idea/`（裡面有本機路徑）、`node_modules/`、`.env` 與各種金鑰檔。

## 檔案結構

```text
index.html                 網站本體（所有文字內容都在這裡）
404.html                   找不到頁面
favicon.svg                網站圖示
img/                       照片與社群分享預覽圖 og.jpg（1200×630）
assets/css/main.css        全部樣式
assets/js/boot.js          最先執行：決定要不要開 3D
assets/js/main.js          導覽、選單、計數、捲動效果
assets/js/scene.js         WebGPU 粒子舞台（需要時才載入）
assets/fonts/              標題字型子集（Noto Serif TC，SIL OFL 1.1）
assets/vendor/three/       自行託管的 three.js（MIT）
tools/                     維護用腳本（網站本身不會用到）
```

## 在本機預覽

網站用到 ES modules，必須透過網頁伺服器開啟（直接雙擊 `index.html` 不行）：

```sh
py -m http.server 8000        # Windows；macOS／Linux 用 python3 -m http.server 8000
```

再打開 <http://localhost:8000/>。WebGPU 只能在 HTTPS 或 localhost 上使用。

測試用的網址參數：

| 參數 | 作用 |
| --- | --- |
| `?fx=off` | 關閉 3D |
| `?webgl` | 強制用 WebGL 2（測試舊瀏覽器的路徑） |
| `?hq` | 不自動降低畫質（截圖用） |

## 修改內容

- 文字、競賽紀錄、作品都直接改 `index.html`。
  - 競賽：在 `<ol class="timeline">` 裡加一個 `<li class="tl-year" data-year="年份">`。
  - 獎項等級用 `data-tier`：`gold`、`silver`、`bronze`、`steel`、`merit`、`iron`。
  - 新增競賽後，記得一併更新「關於我」的統計數字（`data-count`），以及「競賽歷程」標題下的年份與項數。
- 作品卡片在 `<section id="projects">` 裡：一般卡片一格，加上 `project--wide` 佔兩格；語言標籤的顏色依 `data-lang` 而定。
- 標題用的字型只包含用到的字。新增的標題如果有新字，把它加進 `tools/subset-font.mjs` 的 `DISPLAY`，再執行：

  ```sh
  node tools/subset-font.mjs
  ```

  （這一步會連到 Google Fonts 下載字型子集；網站本身執行時不會。）
- 更換社群分享預覽圖：替換 `img/og.jpg`（1200×630）。

## 更新 three.js

在 repo **以外**、也不在雲端同步資料夾裡的空資料夾執行，避免 `node_modules` 被提交或同步：

```sh
npm i three@<版本> esbuild
node <repo路徑>/tools/vendor-three.mjs ./node_modules <repo路徑>
```

腳本會把壓縮過的 three.js 複製到 `assets/vendor/three/`，並寫入 `VERSION`。

## 部署

GitHub Pages 直接發布 `main` 分支的根目錄，不需要建置步驟。`.nojekyll` 讓 GitHub Pages 原封不動地提供檔案。

## 授權

- 網站內容、照片與文字 © 小赤，保留所有權利。
- three.js：MIT License（`assets/vendor/three/LICENSE`）。
- Noto Serif TC：SIL Open Font License 1.1（`assets/fonts/OFL.txt`）。
