// ==UserScript==
// @name         Netflix Dual Subtitles
// @namespace    netflix-dual-subtitles
// @version      1.4.0
// @description  在 Netflix 播放器原生的「音訊與字幕」選單中加入「第二字幕」欄位，支援自由切換官方雙語字幕以輔助語言學習。
// @match        *://*.netflix.com/*
// @inject-into  page
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  if (window.__NDS_USERSCRIPT_LOADED__) return;
  window.__NDS_USERSCRIPT_LOADED__ = true;

  /* =========================================================
     1. Manifest Interception (Supports Legacy & 2026 textTracks)
  ========================================================= */

  const STORAGE_KEY = 'nds_safari_settings_v1';
  const PREFERRED_PROFILES = [
    'webvtt-lssdh-ios8',
    'dfxp-ls-sdh',
    'imsc1.1',
    'simplesdh'
  ];

  const DEFAULT_SETTINGS = {
    enabled: true,
    preferredLang: '',
    preferredIsCC: false,
    fontSize: 26,
    color: '#FFE58F',
    bgOpacity: 0.45,
    bottomPercent: 6
  };

  const state = {
    settings: loadSettings(),
    currentMovieId: null,
    tracksByMovie: new Map(),
    currentTracks: [],
    selectedTrackId: null,
    cues: [],
    lastRenderedText: '',
    overlayEl: null,
    boxEl: null,
    toastEl: null,
    toastTimer: null,
    lastUrl: location.href,
    settingsOpen: false,
    domReady: false,
    lockedTopRatio: null
  };

  function loadSettings() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
      }
    } catch (_) {
      // Ignore storage errors
    }
    return { ...DEFAULT_SETTINGS };
  }

  function saveSettings(partial) {
    state.settings = { ...state.settings, ...partial };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.settings));
    } catch (_) {
      // Ignore storage errors
    }
    applyOverlayStyles();
  }

  function collectHttpUrlsDeep(node, out, seen, depth = 0) {
    if (!node || depth > 5) return;
    if (typeof node === 'string') {
      if (node.startsWith('http://') || node.startsWith('https://')) {
        out.push(node);
      }
      return;
    }
    if (typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);

    if (Array.isArray(node)) {
      for (const item of node) {
        collectHttpUrlsDeep(item, out, seen, depth + 1);
      }
    } else {
      for (const val of Object.values(node)) {
        collectHttpUrlsDeep(val, out, seen, depth + 1);
      }
    }
  }

  function extractUrls(downloadable) {
    if (!downloadable) return [];
    const results = [];
    collectHttpUrlsDeep(downloadable, results, new Set(), 0);
    return [...new Set(results)];
  }

  function extractTrackUrlsAndFormat(track) {
    const dlMap = track.ttDownloadables || track.downloadables;
    if (dlMap && typeof dlMap === 'object') {
      for (const profile of PREFERRED_PROFILES) {
        const dl = dlMap[profile];
        if (!dl || dl.isImage) continue;
        const found = extractUrls(dl);
        if (found.length > 0) {
          return {
            format: profile.toLowerCase().includes('vtt') ? 'vtt' : 'ttml',
            urls: found
          };
        }
      }

      for (const [profileName, dl] of Object.entries(dlMap)) {
        if (!dl || dl.isImage) continue;
        const found = extractUrls(dl);
        if (found.length > 0) {
          return {
            format: profileName.toLowerCase().includes('vtt') ? 'vtt' : 'ttml',
            urls: found
          };
        }
      }
    }

    const directUrls = extractUrls(track.urls || track.downloadUrls || track.url);
    if (directUrls.length > 0) {
      return { format: 'auto', urls: directUrls };
    }

    return { format: null, urls: [] };
  }

  function parseTracksFromMovie(movieObj, rawTrackList) {
    if (!Array.isArray(rawTrackList) || rawTrackList.length === 0) return null;

    const movieId = String(
      movieObj.movieId || movieObj.viewableId || movieObj.videoId || ''
    );
    const tracks = [];
    const seenKeys = new Set();

    for (const track of rawTrackList) {
      if (!track || typeof track !== 'object') continue;
      if (track.isNoneTrack || track.isForcedNarrative) continue;

      const { format, urls } = extractTrackUrlsAndFormat(track);
      if (urls.length === 0) continue;

      const isCC =
        track.trackType === 'CLOSEDCAPTIONS' ||
        track.rawTrackType === 'closedcaptions' ||
        track.isClosedCaptions === true ||
        track.cc === true;

      const langCode = track.language || track.bcp47 || track.lang || 'unknown';
      const baseDesc =
        track.languageDescription || track.displayName || track.label || langCode;
      const displayName =
        isCC && !/\(CC\)|\[CC\]/i.test(baseDesc) ? `${baseDesc} (CC)` : baseDesc;

      const uniqueKey = `${langCode}|${isCC ? 'cc' : 'sub'}|${displayName}`;
      if (seenKeys.has(uniqueKey)) continue;
      seenKeys.add(uniqueKey);

      tracks.push({
        id: track.new_track_id || track.newTrackId || track.trackId || track.id || uniqueKey,
        language: langCode,
        languageDescription: displayName,
        isCC,
        format: format || 'auto',
        urls
      });
    }

    if (tracks.length === 0) return null;
    return { movieId, tracks };
  }

  function findTimedTextTracksDeep(obj, seen, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 12 || seen.has(obj)) return;
    seen.add(obj);

    const rawList = Array.isArray(obj.timedtexttracks)
      ? obj.timedtexttracks
      : Array.isArray(obj.textTracks) &&
          obj.textTracks.length > 0 &&
          typeof obj.textTracks[0] === 'object'
        ? obj.textTracks
        : null;

    if (rawList) {
      const extracted = parseTracksFromMovie(obj, rawList);
      if (extracted) {
        const key = extracted.movieId || '__latest__';
        state.tracksByMovie.set(key, extracted.tracks);
        state.tracksByMovie.set('__latest__', extracted.tracks);

        const activeMovieId = getWatchMovieId();
        if (!activeMovieId || !extracted.movieId || extracted.movieId === activeMovieId) {
          onTracksAvailable(activeMovieId || key, extracted.tracks);
        }
      }
      return;
    }

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        findTimedTextTracksDeep(obj[i], seen, depth + 1);
      }
      return;
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        findTimedTextTracksDeep(val, seen, depth + 1);
      }
    }
  }

  function patchManifestRequestDeep(obj, seen, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 6 || seen.has(obj)) return;
    seen.add(obj);

    if (Array.isArray(obj.profiles)) {
      if (!obj.profiles.includes('webvtt-lssdh-ios8')) {
        obj.profiles.unshift('webvtt-lssdh-ios8');
      }
      if (!obj.profiles.includes('dfxp-ls-sdh')) {
        obj.profiles.push('dfxp-ls-sdh');
      }
      if ('showAllSubDubTracks' in obj) {
        obj.showAllSubDubTracks = true;
      }
      return;
    }

    if (Array.isArray(obj)) {
      for (let i = 0; i < obj.length; i++) {
        patchManifestRequestDeep(obj[i], seen, depth + 1);
      }
      return;
    }

    for (const val of Object.values(obj)) {
      if (val && typeof val === 'object') {
        patchManifestRequestDeep(val, seen, depth + 1);
      }
    }
  }

  const originalJsonStringify = JSON.stringify;
  JSON.stringify = function (value, ...rest) {
    try {
      if (value && typeof value === 'object') {
        patchManifestRequestDeep(value, new Set(), 0);
      }
    } catch (_) {
      // Never break Netflix's own JSON serialization
    }
    return originalJsonStringify.call(this, value, ...rest);
  };

  const originalJsonParse = JSON.parse;
  JSON.parse = function (text, ...rest) {
    const parsed = originalJsonParse.call(this, text, ...rest);
    try {
      if (
        typeof text === 'string' &&
        (text.includes('timedtexttracks') || text.includes('textTracks'))
      ) {
        findTimedTextTracksDeep(parsed, new Set(), 0);
      }
    } catch (_) {
      // Never interfere with Netflix's own JSON parsing
    }
    return parsed;
  };

  if (typeof Response !== 'undefined' && Response.prototype && Response.prototype.json) {
    const originalResponseJson = Response.prototype.json;
    Response.prototype.json = function (...args) {
      return originalResponseJson.apply(this, args).then((data) => {
        try {
          if (data && typeof data === 'object') {
            findTimedTextTracksDeep(data, new Set(), 0);
          }
        } catch (_) {
          // Ignore
        }
        return data;
      });
    };
  }

  /* =========================================================
     2. Subtitle Parsers (WebVTT + TTML/DFXP)
  ========================================================= */

  function parseClockTime(str) {
    if (!str) return NaN;
    const clean = str.replace(',', '.');
    const parts = clean.split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) return NaN;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return NaN;
  }

  function parseTtmlTime(str, tickRate) {
    if (!str) return NaN;
    const trimmed = str.trim();
    if (trimmed.endsWith('t')) return parseFloat(trimmed.slice(0, -1)) / tickRate;
    if (trimmed.endsWith('ms')) return parseFloat(trimmed.slice(0, -2)) / 1000;
    if (trimmed.endsWith('s')) return parseFloat(trimmed.slice(0, -1));
    return parseClockTime(trimmed);
  }

  function cleanVttLine(str) {
    return str
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&nbsp;/g, ' ');
  }

  function parseWebVTT(vttText) {
    const cues = [];
    const normalized = vttText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.split(/\n{2,}/);

    for (const block of blocks) {
      const lines = block.trim().split('\n');
      const timeLineIdx = lines.findIndex((line) => line.includes('-->'));
      if (timeLineIdx === -1) continue;

      const match = lines[timeLineIdx].match(
        /(\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}\s*-->\s*(\d{1,2}:)?\d{2}:\d{2}[.,]\d{3}/
      );
      if (!match) continue;

      const [startStr, endStr] = match[0].split('-->').map((s) => s.trim());
      const start = parseClockTime(startStr);
      const end = parseClockTime(endStr);
      if (Number.isNaN(start) || Number.isNaN(end)) continue;

      const textLines = lines
        .slice(timeLineIdx + 1)
        .map((l) => cleanVttLine(l).trim())
        .filter(Boolean);

      if (textLines.length > 0) {
        cues.push({ start, end, text: textLines.join('\n') });
      }
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function extractTtmlText(node) {
    let out = '';
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        out += child.nodeValue;
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        out += child.localName === 'br' ? '\n' : extractTtmlText(child);
      }
    }
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');
  }

  function readTickRate(ttElem) {
    if (!ttElem || !ttElem.attributes) return 10000000;
    for (let i = 0; i < ttElem.attributes.length; i++) {
      const attr = ttElem.attributes[i];
      if (attr.localName === 'tickRate' || attr.name.endsWith('tickRate')) {
        const val = Number(attr.value);
        if (val > 0) return val;
      }
    }
    return 10000000;
  }

  function parseTTML(xmlText) {
    const cues = [];
    const parser = new DOMParser();
    const doc = parser.parseFromString(xmlText, 'application/xml');
    if (doc.querySelector('parsererror')) return cues;

    const ttElem = doc.getElementsByTagName('tt')[0];
    const tickRate = readTickRate(ttElem);
    const pNodes = doc.getElementsByTagName('p');

    for (let i = 0; i < pNodes.length; i++) {
      const p = pNodes[i];
      const start = parseTtmlTime(p.getAttribute('begin'), tickRate);
      let end = parseTtmlTime(p.getAttribute('end'), tickRate);
      const durAttr = p.getAttribute('dur');
      if (Number.isNaN(end) && durAttr) {
        end = start + parseTtmlTime(durAttr, tickRate);
      }
      if (Number.isNaN(start) || Number.isNaN(end)) continue;

      const text = extractTtmlText(p).trim();
      if (text) cues.push({ start, end, text });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseSubtitle(rawText, formatHint) {
    if (!rawText) return [];
    if (formatHint === 'vtt' || rawText.trimStart().startsWith('WEBVTT')) {
      return parseWebVTT(rawText);
    }
    return parseTTML(rawText);
  }

  /* =========================================================
     3. Track Selection & Fetching
  ========================================================= */

  function getWatchMovieId() {
    const match = location.pathname.match(/\/watch\/(\d+)/);
    return match ? match[1] : null;
  }

  function findMatchingTrack(tracks, lang, preferCC) {
    if (!lang) return null;
    const exact = tracks.find((t) => t.language === lang && t.isCC === preferCC);
    if (exact) return exact;
    const sameLang = tracks.find((t) => t.language === lang);
    if (sameLang) return sameLang;
    const base = lang.split('-')[0];
    return tracks.find((t) => t.language.split('-')[0] === base) || null;
  }

  function onTracksAvailable(movieId, tracks) {
    const isNewMovie = state.currentMovieId !== movieId;
    state.currentMovieId = movieId;
    state.currentTracks = tracks;

    if ((isNewMovie || !state.selectedTrackId) && state.settings.preferredLang) {
      const matched = findMatchingTrack(
        tracks,
        state.settings.preferredLang,
        state.settings.preferredIsCC
      );
      if (matched) selectTrack(matched, false);
    }

    if (state.domReady) {
      const existingCol = document.querySelector('.nds-subtitle-column');
      if (existingCol) populateTrackList(existingCol);
    }
  }

  async function selectTrack(track, persistChoice = true) {
    if (!track) {
      state.selectedTrackId = null;
      state.cues = [];
      clearSubtitleText();
      if (persistChoice) saveSettings({ preferredLang: '', preferredIsCC: false });
      updateMenuSelectionUI();
      return;
    }

    state.selectedTrackId = track.id;
    state.cues = [];
    clearSubtitleText();

    if (persistChoice) {
      saveSettings({
        enabled: true,
        preferredLang: track.language,
        preferredIsCC: Boolean(track.isCC)
      });
    }
    updateMenuSelectionUI();

    const rawText = await fetchSubtitleContent(track.urls);
    if (state.selectedTrackId !== track.id) return;

    if (!rawText) {
      showToast(`無法載入「${track.languageDescription}」字幕`);
      return;
    }

    state.cues = parseSubtitle(rawText, track.format);
    showToast(`第二字幕：${track.languageDescription}`);
  }

  async function fetchSubtitleContent(urls) {
    for (const url of urls) {
      try {
        const resp = await fetch(url, { credentials: 'omit' });
        if (resp.ok) {
          const text = await resp.text();
          if (text && text.length > 0) return text;
        }
      } catch (_) {
        // Try next CDN URL
      }
    }
    return null;
  }

  /* =========================================================
     4. Styles & Native Netflix Menu Injection
  ========================================================= */

  function injectStyles() {
    if (document.getElementById('nds-userscript-styles')) return;
    const style = document.createElement('style');
    style.id = 'nds-userscript-styles';
    style.textContent = `
      .nds-subtitle-column {
        display: flex;
        flex-direction: column;
        min-width: 240px;
        max-width: 300px;
        max-height: 75vh;
        padding: 0 16px 14px 20px;
        border-left: 1px solid rgba(255, 255, 255, 0.16);
        box-sizing: border-box;
        font-family: Netflix Sans, -apple-system, BlinkMacSystemFont, "PingFang TC", Helvetica Neue, sans-serif;
        color: #e5e5e5;
        flex-shrink: 0;
        font-size: 16px;
      }
      .nds-column-header {
        font-size: 24px;
        font-weight: 700;
        color: #ffffff;
        padding: 16px 12px 14px 36px;
        margin: 0;
        line-height: 1.25;
        white-space: nowrap;
        user-select: none;
      }
      .nds-track-list {
        list-style: none;
        margin: 0;
        padding: 0 6px 10px 0;
        overflow-y: auto;
        overflow-x: hidden;
        flex: 1 1 auto;
      }
      .nds-track-item {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 10px 14px 10px 8px;
        border-radius: 5px;
        cursor: pointer;
        font-size: 18px;
        line-height: 1.4;
        color: #b3b3b3;
        transition: background-color 0.15s ease, color 0.15s ease;
        user-select: none;
      }
      .nds-track-item:hover {
        background-color: rgba(255, 255, 255, 0.12);
        color: #ffffff;
      }
      .nds-track-item.nds-selected {
        color: #ffffff;
        font-weight: 600;
      }
      .nds-check-slot {
        width: 22px;
        height: 22px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .nds-check-icon {
        width: 20px;
        height: 20px;
        stroke: #ffffff;
        stroke-width: 2.5;
        fill: none;
        opacity: 0;
      }
      .nds-track-item.nds-selected .nds-check-icon {
        opacity: 1;
      }
      .nds-track-label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .nds-empty-state {
        padding: 12px 12px 12px 16px;
        font-size: 14px;
        line-height: 1.6;
        color: #b3b3b3;
        word-break: break-word;
      }
      .nds-reload-btn {
        margin-top: 12px;
        padding: 8px 14px;
        background: #e50914;
        color: #ffffff;
        border: none;
        border-radius: 5px;
        font-size: 14px;
        font-weight: 600;
        cursor: pointer;
      }
      .nds-reload-btn:hover {
        background: #f40612;
      }
      .nds-settings-footer {
        border-top: 1px solid rgba(255, 255, 255, 0.16);
        margin-top: 8px;
        padding-top: 10px;
      }
      .nds-settings-toggle {
        width: 100%;
        background: transparent;
        border: none;
        color: #d4d4d4;
        font-size: 15px;
        font-weight: 500;
        text-align: left;
        padding: 8px 10px;
        border-radius: 5px;
        cursor: pointer;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .nds-settings-toggle:hover {
        background: rgba(255, 255, 255, 0.1);
        color: #ffffff;
      }
      .nds-settings-panel {
        padding: 10px 10px 4px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        font-size: 14px;
        color: #d4d4d4;
      }
      .nds-settings-panel.nds-collapsed {
        display: none;
      }
      .nds-setting-row {
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .nds-setting-head {
        display: flex;
        justify-content: space-between;
        font-size: 14px;
      }
      .nds-setting-row input[type="range"] {
        width: 100%;
        accent-color: #e50914;
        cursor: pointer;
      }
      .nds-swatch-row {
        display: flex;
        gap: 10px;
        padding-top: 2px;
      }
      .nds-swatch {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: 2px solid transparent;
        cursor: pointer;
      }
      .nds-swatch.nds-active {
        border-color: #e50914;
      }
      .nds-shortcut-note {
        font-size: 13px;
        color: #a3a3a3;
        padding-top: 2px;
      }
      .nds-dual-active .player-timedtext {
        transform: translateY(calc(-1 * var(--nds-lift, 52px))) !important;
        transition: transform 0.12s ease-out;
      }
      #nds-subtitle-overlay {
        position: absolute;
        left: 5%;
        right: 5%;
        z-index: 2147483640;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        pointer-events: none;
        text-align: center;
        transition: opacity 0.15s ease;
      }
      #nds-subtitle-overlay.nds-hidden {
        opacity: 0;
        visibility: hidden;
      }
      .nds-subtitle-box {
        display: inline-block;
        max-width: 88%;
        padding: 5px 14px;
        border-radius: 6px;
        line-height: 1.4;
        font-family: Netflix Sans, "PingFang TC", "Noto Sans TC", "Apple SD Gothic Neo", Helvetica Neue, Arial, sans-serif;
        font-weight: 500;
        white-space: pre-line;
        word-break: keep-all;
        overflow-wrap: break-word;
        text-shadow: 0 2px 4px rgba(0, 0, 0, 0.9), 0 0 8px rgba(0, 0, 0, 0.75);
      }
      #nds-toast {
        position: absolute;
        top: 24px;
        right: 28px;
        z-index: 2147483645;
        background: rgba(20, 20, 20, 0.9);
        color: #ffffff;
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 6px;
        padding: 10px 16px;
        font-size: 15px;
        font-weight: 500;
        font-family: Netflix Sans, "PingFang TC", Helvetica Neue, sans-serif;
        pointer-events: none;
        opacity: 0;
        transform: translateY(-6px);
        transition: opacity 0.2s ease, transform 0.2s ease;
      }
      #nds-toast.nds-toast-visible {
        opacity: 1;
        transform: translateY(0);
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function findAudioSubtitleMenuContainer() {
    const direct = document.querySelector('[data-uia="selector-audio-subtitle"]');
    if (direct) return direct;

    const subItem = document.querySelector('[data-uia^="subtitle-item-"]');
    if (!subItem) return null;

    let el = subItem.parentElement;
    for (let i = 0; i < 6 && el; i++) {
      const style = window.getComputedStyle(el);
      if (
        (style.display === 'flex' || style.display === 'grid') &&
        el.children.length >= 2 &&
        el.querySelector('[data-uia^="audio-item-"]')
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  }

  function createCheckSvg() {
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('class', 'nds-check-icon');
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', 'M4 12.5L9.5 18L20 6.5');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return svg;
  }

  function createMenuItem(label, trackId, isSelected, onClick) {
    const li = document.createElement('li');
    li.className = `nds-track-item${isSelected ? ' nds-selected' : ''}`;
    li.dataset.trackId = trackId || '';

    const checkSlot = document.createElement('span');
    checkSlot.className = 'nds-check-slot';
    checkSlot.appendChild(createCheckSvg());

    const textSpan = document.createElement('span');
    textSpan.className = 'nds-track-label';
    textSpan.textContent = label;
    textSpan.title = label;

    li.appendChild(checkSlot);
    li.appendChild(textSpan);
    li.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return li;
  }

  function createSliderRow(label, min, max, step, value, unit, onInput) {
    const row = document.createElement('div');
    row.className = 'nds-setting-row';

    const head = document.createElement('div');
    head.className = 'nds-setting-head';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = label;
    const valSpan = document.createElement('span');
    valSpan.textContent = `${value}${unit}`;
    head.appendChild(titleSpan);
    head.appendChild(valSpan);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.addEventListener('input', (e) => {
      e.stopPropagation();
      const num = Number(input.value);
      valSpan.textContent = `${num}${unit}`;
      onInput(num);
    });

    row.appendChild(head);
    row.appendChild(input);
    return row;
  }

  function buildSettingsFooter() {
    const footer = document.createElement('div');
    footer.className = 'nds-settings-footer';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'nds-settings-toggle';
    const labelSpan = document.createElement('span');
    labelSpan.textContent = '外觀設定';
    const arrowSpan = document.createElement('span');
    arrowSpan.textContent = state.settingsOpen ? '▲' : '▼';
    toggleBtn.appendChild(labelSpan);
    toggleBtn.appendChild(arrowSpan);

    const panel = document.createElement('div');
    panel.className = `nds-settings-panel${state.settingsOpen ? '' : ' nds-collapsed'}`;

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.settingsOpen = !state.settingsOpen;
      panel.classList.toggle('nds-collapsed', !state.settingsOpen);
      arrowSpan.textContent = state.settingsOpen ? '▲' : '▼';
    });

    panel.appendChild(
      createSliderRow('字體大小', 16, 44, 1, state.settings.fontSize, 'px', (fontSize) => {
        saveSettings({ fontSize });
      })
    );

    panel.appendChild(
      createSliderRow('距底部高度', 2, 40, 1, state.settings.bottomPercent, '%', (bottomPercent) => {
        saveSettings({ bottomPercent });
      })
    );

    panel.appendChild(
      createSliderRow(
        '背景透明度',
        0,
        85,
        5,
        Math.round(state.settings.bgOpacity * 100),
        '%',
        (pct) => {
          saveSettings({ bgOpacity: pct / 100 });
        }
      )
    );

    const colorRow = document.createElement('div');
    colorRow.className = 'nds-swatch-row';
    const colors = ['#FFE58F', '#FFFFFF', '#91D5FF', '#B7EB8F'];
    const swatches = [];

    for (const hex of colors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `nds-swatch${
        state.settings.color.toUpperCase() === hex ? ' nds-active' : ''
      }`;
      btn.style.backgroundColor = hex;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        swatches.forEach((s) => s.classList.toggle('nds-active', s === btn));
        saveSettings({ color: hex });
      });
      swatches.push(btn);
      colorRow.appendChild(btn);
    }
    panel.appendChild(colorRow);

    const tip = document.createElement('div');
    tip.className = 'nds-shortcut-note';
    tip.textContent = '快捷鍵：按 D 隱藏／顯示第二字幕';
    panel.appendChild(tip);

    footer.appendChild(toggleBtn);
    footer.appendChild(panel);
    return footer;
  }

  function ensureNativeMenuColumn() {
    const container = findAudioSubtitleMenuContainer();
    if (!container || container.querySelector('.nds-subtitle-column')) return;

    if (window.getComputedStyle(container).display !== 'flex') {
      container.style.display = 'flex';
      container.style.flexDirection = 'row';
    }

    const col = document.createElement('div');
    col.className = 'nds-subtitle-column';
    col.setAttribute('data-uia', 'nds-secondary-subtitle-column');

    col.addEventListener('click', (e) => e.stopPropagation());
    col.addEventListener('mousedown', (e) => e.stopPropagation());

    const header = document.createElement('h3');
    header.className = 'nds-column-header';
    header.textContent = '第二字幕';
    col.appendChild(header);

    const list = document.createElement('ul');
    list.className = 'nds-track-list';
    col.appendChild(list);

    populateTrackList(col);
    col.appendChild(buildSettingsFooter());
    container.appendChild(col);
  }

  function populateTrackList(col) {
    const list = col.querySelector('.nds-track-list');
    if (!list) return;
    list.replaceChildren();

    if (state.currentTracks.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'nds-empty-state';

      const line1 = document.createElement('div');
      line1.textContent = '尚未偵測到此影片的字幕清單。';
      const line2 = document.createElement('div');
      line2.textContent = '請重新整理頁面以載入官方字幕。';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nds-reload-btn';
      btn.textContent = '重新整理頁面';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        location.reload();
      });

      empty.appendChild(line1);
      empty.appendChild(line2);
      empty.appendChild(btn);
      list.appendChild(empty);
      return;
    }

    list.appendChild(
      createMenuItem('關閉', '', state.selectedTrackId === null, () => {
        selectTrack(null, true);
      })
    );

    for (const track of state.currentTracks) {
      list.appendChild(
        createMenuItem(
          track.languageDescription,
          track.id,
          state.selectedTrackId === track.id,
          () => selectTrack(track, true)
        )
      );
    }
  }

  function updateMenuSelectionUI() {
    const items = document.querySelectorAll('.nds-subtitle-column .nds-track-item');
    items.forEach((item) => {
      const id = item.dataset.trackId || null;
      item.classList.toggle('nds-selected', id === state.selectedTrackId);
    });
  }

  /* =========================================================
     5. Fullscreen-Safe Subtitle Overlay & Render Loop
  ========================================================= */

  function getPlayerContainer() {
    return (
      document.querySelector('.watch-video--player-view') ||
      document.querySelector('.watch-video') ||
      document.querySelector('[data-uia="player"]') ||
      document.body
    );
  }

  function ensureOverlayElements() {
    const host = getPlayerContainer();
    if (!host) return;

    if (!state.overlayEl) {
      const overlay = document.createElement('div');
      overlay.id = 'nds-subtitle-overlay';

      const box = document.createElement('div');
      box.className = 'nds-subtitle-box';
      overlay.appendChild(box);

      state.overlayEl = overlay;
      state.boxEl = box;
    }

    if (!state.toastEl) {
      const toast = document.createElement('div');
      toast.id = 'nds-toast';
      state.toastEl = toast;
    }

    if (state.overlayEl.parentElement !== host) host.appendChild(state.overlayEl);
    if (state.toastEl.parentElement !== host) host.appendChild(state.toastEl);

    applyOverlayStyles();
  }

  function applyOverlayStyles() {
    if (!state.overlayEl || !state.boxEl) return;
    const { fontSize, color, bgOpacity } = state.settings;
    state.boxEl.style.fontSize = `${fontSize}px`;
    state.boxEl.style.color = color;
    state.boxEl.style.backgroundColor = `rgba(0, 0, 0, ${bgOpacity})`;
    updateOverlayPosition();
  }

  function updateOverlayPosition() {
    if (!state.overlayEl || !state.boxEl) return;
    const host = state.overlayEl.parentElement;
    if (!host) return;

    const isDualActive = state.settings.enabled && Boolean(state.selectedTrackId);
    host.classList.toggle('nds-dual-active', isDualActive);

    if (!isDualActive) {
      host.style.removeProperty('--nds-lift');
      return;
    }

    const hostRect = host.getBoundingClientRect();
    if (hostRect.height <= 0) return;

    // Reserve a fixed 2-line height so primary subtitles never bob between 1-line and 2-line cues
    const reservedTwoLineHeight = Math.ceil(state.settings.fontSize * 1.42 * 2 + 16);
    const extraLift = Math.round(((state.settings.bottomPercent - 6) / 100) * hostRect.height);
    const liftPx = Math.max(0, reservedTwoLineHeight + extraLift);
    host.style.setProperty('--nds-lift', `${liftPx}px`);

    const nativeContainers = host.querySelectorAll('.player-timedtext-text-container');
    const midY = hostRect.top + hostRect.height * 0.45;
    let lowestBottom = 0;
    let hasVisibleNative = false;

    for (let i = 0; i < nativeContainers.length; i++) {
      const rect = nativeContainers[i].getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom >= midY) {
        hasVisibleNative = true;
        if (rect.bottom > lowestBottom) lowestBottom = rect.bottom;
      }
    }

    const maxTop = Math.max(20, hostRect.height - reservedTwoLineHeight - 8);
    if (hasVisibleNative) {
      const desiredTop = Math.min(lowestBottom - hostRect.top + 8, maxTop);
      state.lockedTopRatio = desiredTop / hostRect.height;
      state.overlayEl.style.top = `${desiredTop}px`;
      state.overlayEl.style.bottom = 'auto';
    } else if (state.lockedTopRatio !== null) {
      const fallbackTop = Math.min(Math.round(state.lockedTopRatio * hostRect.height), maxTop);
      state.overlayEl.style.top = `${fallbackTop}px`;
      state.overlayEl.style.bottom = 'auto';
    } else {
      const defaultTop = Math.max(20, hostRect.height - reservedTwoLineHeight - Math.max(12, Math.round(hostRect.height * (state.settings.bottomPercent / 100))));
      state.overlayEl.style.top = `${defaultTop}px`;
      state.overlayEl.style.bottom = 'auto';
    }
  }

  function refreshOverlayVisibility() {
    if (!state.overlayEl) return;
    const shouldShow =
      state.settings.enabled &&
      Boolean(state.selectedTrackId) &&
      Boolean(state.lastRenderedText);
    state.overlayEl.classList.toggle('nds-hidden', !shouldShow);
    updateOverlayPosition();
  }

  function clearSubtitleText() {
    state.lastRenderedText = '';
    if (state.boxEl) state.boxEl.textContent = '';
    refreshOverlayVisibility();
  }

  function showToast(message) {
    if (!state.domReady) return;
    ensureOverlayElements();
    if (!state.toastEl) return;
    state.toastEl.textContent = message;
    state.toastEl.classList.add('nds-toast-visible');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
      state.toastEl?.classList.remove('nds-toast-visible');
    }, 1800);
  }

  function getActiveSubtitleText(currentTime) {
    if (state.cues.length === 0) return '';
    const active = [];
    for (let i = 0; i < state.cues.length; i++) {
      const cue = state.cues[i];
      if (cue.start > currentTime) break;
      if (cue.end >= currentTime) active.push(cue.text);
    }
    return active.join('\n');
  }

  function handleNavigationChange() {
    const movieId = getWatchMovieId();
    if (!movieId) {
      state.currentMovieId = null;
      state.currentTracks = [];
      state.selectedTrackId = null;
      state.cues = [];
      clearSubtitleText();
      return;
    }

    if (movieId !== state.currentMovieId) {
      state.cues = [];
      state.selectedTrackId = null;
      clearSubtitleText();

      const cached = state.tracksByMovie.get(movieId);
      if (cached) onTracksAvailable(movieId, cached);
    }
  }

  function renderLoop() {
    requestAnimationFrame(renderLoop);

    if (location.href !== state.lastUrl) {
      state.lastUrl = location.href;
      handleNavigationChange();
    }

    const movieId = getWatchMovieId();
    if (!movieId) {
      if (state.lastRenderedText) clearSubtitleText();
      return;
    }

    const video = document.querySelector('video');
    if (!video) return;

    ensureOverlayElements();

    if (!state.settings.enabled || !state.selectedTrackId || state.cues.length === 0) {
      if (state.lastRenderedText) clearSubtitleText();
      return;
    }

    const text = getActiveSubtitleText(video.currentTime);
    if (text !== state.lastRenderedText) {
      state.lastRenderedText = text;
      state.boxEl.textContent = text;
      refreshOverlayVisibility();
    } else if (state.lastRenderedText) {
      updateOverlayPosition();
    }
  }

  function initDom() {
    state.domReady = true;
    injectStyles();

    document.addEventListener('keydown', (e) => {
      if (!getWatchMovieId()) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || e.target?.isContentEditable) return;

      if (e.key === 'd' || e.key === 'D') {
        const nextEnabled = !state.settings.enabled;
        saveSettings({ enabled: nextEnabled });
        refreshOverlayVisibility();
        showToast(nextEnabled ? '第二字幕：已顯示' : '第二字幕：已隱藏');
      }
    });

    const observer = new MutationObserver(() => {
      if (getWatchMovieId()) ensureNativeMenuColumn();
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    renderLoop();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDom, { once: true });
  } else {
    initDom();
  }
})();
