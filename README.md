# Netflix Dual Subtitles

[English](#english) | [繁體中文](#繁體中文)

---

## English

A lightweight browser extension that adds a **Secondary Subtitles** column directly inside Netflix's native **Audio & Subtitles** menu, allowing you to watch with two official subtitle tracks simultaneously for language learning.

### Features

- **Native Menu Integration**: Injects a **Secondary Subtitles** column right next to Netflix's built-in Audio & Subtitles menu so you can switch languages on the fly.
- **Official Subtitles Only**: Uses Netflix's official WebVTT and TTML subtitle tracks (compatible with both Netflix's 2026 `textTracks` / `viewableId` manifest format and legacy `timedtexttracks`). No external translation API keys required.
- **Zero-Jitter Static Layout**: Anchors both subtitle tracks to fixed mathematical baselines so text never bounces vertically when 1-line and 2-line cues alternate or when two language tracks have slight timing offsets.
- **Remembers Your Preference**: Automatically reapplies your preferred secondary language across episodes.
- **Listening Practice Shortcut**: Press **`D`** anytime during playback to toggle secondary subtitles on or off.
- **Customizable Styling**: Fine-tune font size, bottom position, subtitle spacing (`-150px` to `+120px`), text color, and background opacity in real time. Works in fullscreen mode.

### Project Structure

```text
netflix-dual-subtitles/
├── manifest.json              # Chrome Extension (Manifest V3) config
├── injected.js                # MAIN-world script capturing Netflix subtitle manifests
├── subtitle-parser.js         # WebVTT & TTML subtitle parser
├── player-ui.js               # Native menu injection & synced overlay renderer
├── styles.css                 # Menu & subtitle styling
├── popup.html / .css / .js    # Chrome toolbar settings popup
├── icons/                     # Extension icons
└── safari/
    └── netflix-dual-subtitles.user.js  # Single-file Safari Userscript
```

### Installation

#### Chrome (Recommended)

1. Download or clone this repository.
2. Open `chrome://extensions/` in Chrome.
3. Enable **Developer mode** in the top-right corner.
4. Click **Load unpacked** and select the `netflix-dual-subtitles` root folder.
5. Open or refresh a Netflix video, click **Audio & Subtitles**, and pick your second language from the **Secondary Subtitles** column.

#### Safari (via Userscripts)

1. Install the free, open-source **Userscripts** extension from the Mac App Store.
2. Place `safari/netflix-dual-subtitles.user.js` into your Userscripts directory.
3. Enable **Userscripts** in Safari **Settings → Extensions** and set `netflix.com` to **Always Allow**.
4. Refresh your Netflix video page.

> **Note**: Due to Safari's stricter Content Security Policy (CSP) handling on `netflix.com`, Userscripts may be restricted from intercepting page-level manifests. Chrome is recommended for the most reliable experience.

### Usage & Shortcuts

- **Switch Secondary Language**: Open Netflix's **Audio & Subtitles** menu and select any available track under **Secondary Subtitles** (or choose **Off** to turn it off).
- **Toggle Visibility**: Press **`D`** while watching to hide/show the secondary subtitle.
- **Adjust Layout**: Click the extension icon in Chrome's toolbar to fine-tune font size, bottom position, subtitle spacing, text color, and background opacity.

### Disclaimer

This project is intended for personal language-learning use only and is not affiliated with or endorsed by Netflix.

### License

MIT

---

## 繁體中文

一款輕量瀏覽器擴充功能，直接在 Netflix 播放器原生的**「音訊與字幕」**選單中加入 **Secondary Subtitles** 欄位，讓你邊看影集邊同時顯示兩種官方字幕，輕鬆練習英文、韓文或其他語言。

### 功能特色

- **原生選單整合**：直接在 Netflix 原生「音訊｜字幕」右側新增 **Secondary Subtitles** 欄位，隨時自由切換其他官方語言。
- **採用官方字幕**：直接讀取 Netflix 官方的 WebVTT 與 TTML 字幕檔（相容 2026 新版 `textTracks` / `viewableId` 與舊版 `timedtexttracks` 格式），完全免費、不需任何翻譯 API Key。
- **固定基準線防抖動排版**：將主副字幕鎖定在固定數學基準線上，即使單行與雙行字幕輪替，或兩種語言時間軸有些微落差，字幕也不會上下跳動。
- **記憶語言偏好**：自動記住上次選擇的第二字幕語言，切換下一集時自動套用。
- **練聽力快捷鍵**：播放時按鍵盤 **`D`** 鍵即可一鍵隱藏或顯示第二字幕，方便先盲聽再對照。
- **外觀與間距自訂**：可即時微調字體大小（Font Size）、距底部高度（Bottom Position）、主副字幕間距（Subtitle Spacing，`-150px` 至 `+120px`）、字幕顏色與背景透明度，並完整支援全螢幕播放。

### 安裝方式

#### Chrome（推薦）

1. 下載或 clone 本專案。
2. 在 Chrome 網址列開啟 `chrome://extensions/`。
3. 開啟右上角的**開發人員模式**。
4. 點選左上角**載入未封裝項目**，選擇本專案根目錄 `netflix-dual-subtitles`。
5. 開啟或重新整理 Netflix 影片播放頁，點選右下角「音訊與字幕」即可在右側 **Secondary Subtitles** 欄位選擇第二字幕。

#### Safari（透過 Userscripts）

1. 從 Mac App Store 安裝免費開源的 **Userscripts** 延伸功能。
2. 將 `safari/netflix-dual-subtitles.user.js` 放進 Userscripts 指定的腳本資料夾。
3. 到 Safari「設定 → 延伸功能」啟用 **Userscripts**，並將 `netflix.com` 設為**永遠允許**。
4. 重新整理 Netflix 影片頁面即可。

> **備註**：由於 Safari 對 `netflix.com` 的安全政策（CSP）限制較嚴格，Userscripts 可能無法攔截網頁主環境的字幕清單，建議優先使用 Chrome 版本以獲得最穩定的體驗。

### 操作與快捷鍵

- **切換第二字幕**：打開 Netflix 原生「音訊與字幕」選單，在右側 **Secondary Subtitles** 欄位點選語言（或選 **Off** 關閉）。
- **快速隱藏／顯示**：播放時按鍵盤 **`D`** 鍵。
- **調整位置與外觀**：點擊 Chrome 工具列上的擴充功能圖示，即可即時調整字體大小、距底部高度、主副字幕間距、顏色與背景透明度。

### 免責聲明

本專案僅供個人語言學習使用，與 Netflix 無任何官方關聯。

### 授權條款

MIT
