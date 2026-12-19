(() => {
  'use strict';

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
    settings: { ...DEFAULT_SETTINGS },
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
    lockedTopRatio: null
  };

  function loadSettings() {
    return new Promise((resolve) => {
      chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
        state.settings = { ...DEFAULT_SETTINGS, ...items };
        applyOverlayStyles();
        resolve(state.settings);
      });
    });
  }

  function saveSettings(partial) {
    state.settings = { ...state.settings, ...partial };
    chrome.storage.sync.set(partial);
    applyOverlayStyles();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync') return;
    for (const [key, { newValue }] of Object.entries(changes)) {
      if (key in state.settings) {
        state.settings[key] = newValue;
      }
    }
    applyOverlayStyles();
    refreshOverlayVisibility();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'NDS_GET_STATUS') {
      const selected = state.currentTracks.find((t) => t.id === state.selectedTrackId);
      sendResponse({
        isWatchPage: Boolean(getWatchMovieId()),
        trackCount: state.currentTracks.length,
        selectedLanguage: selected ? selected.languageDescription : '關閉',
        settings: state.settings
      });
      return true;
    }
  });

  function getWatchMovieId() {
    const match = location.pathname.match(/\/watch\/(\d+)/);
    return match ? match[1] : null;
  }

  function requestTracksFromInjected() {
    window.postMessage(
      {
        source: 'NDS_CONTENT',
        type: 'NDS_REQUEST_TRACKS',
        movieId: getWatchMovieId()
      },
      '*'
    );
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source !== 'NDS_INJECTED' || event.data.type !== 'NDS_TRACKS') return;

    const { movieId, tracks } = event.data;
    if (!Array.isArray(tracks) || tracks.length === 0) return;

    const key = movieId ? String(movieId) : '__latest__';
    state.tracksByMovie.set(key, tracks);

    const activeMovieId = getWatchMovieId();
    if (!activeMovieId || !movieId || String(movieId) === activeMovieId) {
      onTracksAvailable(activeMovieId || key, tracks);
    }
  });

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
      if (matched) {
        selectTrack(matched, false);
      }
    }

    const existingCol = document.querySelector('.nds-subtitle-column');
    if (existingCol) {
      populateTrackList(existingCol);
    }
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

  async function selectTrack(track, persistChoice = true) {
    if (!track) {
      state.selectedTrackId = null;
      state.cues = [];
      clearSubtitleText();
      if (persistChoice) {
        saveSettings({ preferredLang: '', preferredIsCC: false });
      }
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

    state.cues = window.NDSParser.parseSubtitle(rawText, track.format);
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
    container.appendChild(col);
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

  function populateTrackList(col) {
    const list = col.querySelector('.nds-track-list');
    if (!list) return;
    list.replaceChildren();

    if (state.currentTracks.length === 0) {
      requestTracksFromInjected();
      const empty = document.createElement('div');
      empty.className = 'nds-empty-state';

      const line1 = document.createElement('div');
      line1.textContent = '尚未偵測到此影片的字幕清單。';
      const line2 = document.createElement('div');
      line2.textContent = '若是剛安裝擴充功能，請重新整理頁面即可載入。';

      const btn = document.createElement('button');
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

    if (state.overlayEl.parentElement !== host) {
      host.appendChild(state.overlayEl);
    }
    if (state.toastEl.parentElement !== host) {
      host.appendChild(state.toastEl);
    }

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

    // Find bottom-half Netflix native primary subtitles (ignore top-of-screen signs)
    const nativeContainers = host.querySelectorAll('.player-timedtext-text-container');
    const midY = hostRect.top + hostRect.height * 0.45;
    let lowestBottom = 0;
    let hasVisibleNative = false;

    for (let i = 0; i < nativeContainers.length; i++) {
      const rect = nativeContainers[i].getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && rect.bottom >= midY) {
        hasVisibleNative = true;
        if (rect.bottom > lowestBottom) {
          lowestBottom = rect.bottom;
        }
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
      if (cue.end >= currentTime) {
        active.push(cue.text);
      }
    }
    return active.join('\n');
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
      if (cached) {
        onTracksAvailable(movieId, cached);
      } else {
        requestTracksFromInjected();
      }
    }
  }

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

  async function init() {
    await loadSettings();
    requestTracksFromInjected();

    const observer = new MutationObserver(() => {
      if (getWatchMovieId()) {
        ensureNativeMenuColumn();
      }
    });

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true
    });

    renderLoop();
  }

  init();
})();
