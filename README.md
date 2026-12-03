# Netflix Dual Subtitles

在 Netflix 播放器原生的「音訊與字幕」選單中直接加入**第二字幕**欄位，同時顯示兩種官方字幕，適合用來邊看影集邊學英文、韓文或其他語言。

## 功能特色

- **原生選單整合**：直接在 Netflix 原生「音訊｜字幕」右側新增「**第二字幕**」欄位，列出該片所有官方字幕（相容 2026 新版 `textTracks` 與舊版 `timedtexttracks`）。
- **記憶語言偏好**：自動記住上次選擇的第二字幕語言，換下一集時自動套用。
- **練聽力快捷鍵**：播放時按鍵盤 `D` 鍵即可一鍵隱藏或顯示第二字幕。
- **外觀自訂**：可即時調整第二字幕的字體大小、距底部高度、文字顏色與背景透明度，並支援全螢幕顯示。

## 專案結構

```text
netflix-dual-subtitles/
├── manifest.json              # Chrome Extension (Manifest V3) 設定檔
├── injected.js                # MAIN world 腳本，攔截 Netflix 官方字幕清單
├── subtitle-parser.js         # WebVTT / TTML 官方字幕解析器
├── player-ui.js               # 原生選單注入與雙語字幕同步渲染
├── styles.css                 # 選單與字幕樣式
├── popup.html / .css / .js    # Chrome 工具列彈出設定視窗
├── icons/                     # 擴充功能圖示
└── safari/
    └── netflix-dual-subtitles.user.js  # Safari Userscripts 單檔腳本
```

## 安裝方式

### Chrome（推薦）

1. 在 Chrome 網址列開啟 `chrome://extensions/`。
2. 開啟右上角的**開發人員模式**。
3. 點選左上角**載入未封裝項目**，選擇本專案根目錄 `netflix-dual-subtitles`。
4. 開啟或重新整理 Netflix 影片播放頁，點選右下角「音訊與字幕」即可在右側選擇**第二字幕**。

### Safari（透過 Userscripts）

1. 從 Mac App Store 安裝免費開源的 **Userscripts** 延伸功能。
2. 將 `safari/netflix-dual-subtitles.user.js` 放進 Userscripts 指定的腳本資料夾。
3. 到 Safari「設定 → 延伸功能」啟用 Userscripts，並將 `netflix.com` 設為**永遠允許**。
4. 重新整理 Netflix 影片頁面，即可於「音訊與字幕」右側選擇第二字幕與調整外觀設定。

> 註：由於 Safari 對 `netflix.com` 的 CSP 限制較嚴格，若 Userscripts 無法攔截頁面主環境字幕清單，建議使用 Chrome 版本以獲得最穩定的體驗。

## License

MIT
