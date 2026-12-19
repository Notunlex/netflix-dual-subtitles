const DEFAULT_SETTINGS = {
  enabled: true,
  fontSize: 26,
  color: '#FFE58F',
  bgOpacity: 0.45,
  bottomPercent: 6,
  gapOffset: 0
};

const els = {
  toggleEnabled: document.getElementById('toggle-enabled'),
  currentLang: document.getElementById('current-lang'),
  fontSize: document.getElementById('font-size'),
  fontSizeVal: document.getElementById('font-size-val'),
  bottomPos: document.getElementById('bottom-pos'),
  bottomPosVal: document.getElementById('bottom-pos-val'),
  gapOffset: document.getElementById('gap-offset'),
  gapOffsetVal: document.getElementById('gap-offset-val'),
  bgOpacity: document.getElementById('bg-opacity'),
  bgOpacityVal: document.getElementById('bg-opacity-val'),
  swatches: Array.from(document.querySelectorAll('.swatch')),
  resetBtn: document.getElementById('reset-btn')
};

function renderUI(settings) {
  els.toggleEnabled.checked = Boolean(settings.enabled);
  els.fontSize.value = settings.fontSize;
  els.fontSizeVal.textContent = `${settings.fontSize}px`;
  els.bottomPos.value = settings.bottomPercent;
  els.bottomPosVal.textContent = `${settings.bottomPercent}%`;
  els.gapOffset.value = settings.gapOffset;
  els.gapOffsetVal.textContent = `${settings.gapOffset}px`;

  const opacityPct = Math.round(settings.bgOpacity * 100);
  els.bgOpacity.value = opacityPct;
  els.bgOpacityVal.textContent = `${opacityPct}%`;

  els.swatches.forEach((btn) => {
    btn.classList.toggle(
      'active',
      btn.dataset.color.toUpperCase() === String(settings.color).toUpperCase()
    );
  });
}

function savePartial(partial) {
  chrome.storage.sync.set(partial);
}

function queryActiveTabStatus() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs && tabs[0];
    if (!tab || !tab.id || !tab.url || !tab.url.includes('netflix.com')) {
      els.currentLang.textContent = 'Not on Netflix';
      return;
    }

    chrome.tabs.sendMessage(tab.id, { type: 'NDS_GET_STATUS' }, (resp) => {
      if (chrome.runtime.lastError || !resp) {
        els.currentLang.textContent = 'Refresh Netflix page';
        return;
      }
      if (!resp.isWatchPage) {
        els.currentLang.textContent = 'Start playing a video';
        return;
      }
      els.currentLang.textContent = resp.selectedLanguage || 'Off';
    });
  });
}

chrome.storage.sync.get(DEFAULT_SETTINGS, (items) => {
  renderUI({ ...DEFAULT_SETTINGS, ...items });
});

queryActiveTabStatus();

els.toggleEnabled.addEventListener('change', () => {
  savePartial({ enabled: els.toggleEnabled.checked });
});

els.fontSize.addEventListener('input', () => {
  const fontSize = Number(els.fontSize.value);
  els.fontSizeVal.textContent = `${fontSize}px`;
  savePartial({ fontSize });
});

els.bottomPos.addEventListener('input', () => {
  const bottomPercent = Number(els.bottomPos.value);
  els.bottomPosVal.textContent = `${bottomPercent}%`;
  savePartial({ bottomPercent });
});

els.gapOffset.addEventListener('input', () => {
  const gapOffset = Number(els.gapOffset.value);
  els.gapOffsetVal.textContent = `${gapOffset}px`;
  savePartial({ gapOffset });
});

els.bgOpacity.addEventListener('input', () => {
  const pct = Number(els.bgOpacity.value);
  els.bgOpacityVal.textContent = `${pct}%`;
  savePartial({ bgOpacity: pct / 100 });
});

els.swatches.forEach((btn) => {
  btn.addEventListener('click', () => {
    const color = btn.dataset.color;
    els.swatches.forEach((b) => b.classList.toggle('active', b === btn));
    savePartial({ color });
  });
});

els.resetBtn.addEventListener('click', () => {
  chrome.storage.sync.set(DEFAULT_SETTINGS, () => {
    renderUI(DEFAULT_SETTINGS);
  });
});
