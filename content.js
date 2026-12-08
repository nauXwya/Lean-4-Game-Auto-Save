(() => {
  const STORAGE_KEY = 'game_progress';
  const POLL_INTERVAL_MS = 2000;

  let lastSeenRaw = null;
  let debounceTimer = null;
  let debounceMs = 5000;
  let enabled = true;

  function loadSettings() {
    if (!chrome.storage || !chrome.storage.local) return;
    chrome.storage.local.get(['settings'], (res) => {
      if (chrome.runtime.lastError) return;
      const settings = res && res.settings ? res.settings : {};
      enabled = settings.enabled !== false;
      const secs = Number(settings.debounceSeconds);
      debounceMs = Number.isFinite(secs) && secs >= 1 ? secs * 1000 : 5000;
    });
  }

  function readProgressRaw() {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  function sendSave(raw, reason) {
    if (!raw) return Promise.resolve({ ok: false, error: 'No game_progress in localStorage.' });
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(
          {
            type: 'SAVE_PROGRESS',
            raw,
            activeUrl: window.location.href,
            reason
          },
          (response) => {
            if (chrome.runtime.lastError) {
              resolve({ ok: false, error: chrome.runtime.lastError.message });
            } else {
              resolve(response || { ok: false, error: 'No response from background.' });
            }
          }
        );
      } catch (err) {
        resolve({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  }

  function scheduleSave(raw, reason) {
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      if (!enabled) return;
      sendSave(raw, reason);
    }, debounceMs);
  }

  function checkForChanges() {
    if (!enabled) return;
    const raw = readProgressRaw();
    if (!raw) return;

    if (lastSeenRaw === null) {
      // First read on page load: sync once if it differs from last saved hash in background
      lastSeenRaw = raw;
      scheduleSave(raw, 'initial');
      return;
    }

    if (raw !== lastSeenRaw) {
      lastSeenRaw = raw;
      scheduleSave(raw, 'change');
    }
  }

  function flushIfDirty() {
    if (!enabled) return;
    const raw = readProgressRaw();
    if (!raw) return;
    if (debounceTimer || raw !== lastSeenRaw) {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      lastSeenRaw = raw;
      sendSave(raw, 'flush');
    }
  }

  // React to settings updates immediately
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.settings) {
        loadSettings();
      }
    });
  }

  // Listen for manual save / status queries from popup
  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;

    if (message.type === 'MANUAL_SAVE') {
      const raw = readProgressRaw();
      if (!raw) {
        sendResponse({ ok: false, error: 'No game_progress found on this page yet.' });
        return false;
      }
      lastSeenRaw = raw;
      sendSave(raw, 'manual').then(sendResponse);
      return true;
    }

    if (message.type === 'GET_PAGE_STATUS') {
      const raw = readProgressRaw();
      let gameKeys = [];
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.games && typeof parsed.games === 'object') {
            gameKeys = Object.keys(parsed.games);
          }
        } catch {
          // ignore parse error in status preview
        }
      }
      sendResponse({
        ok: true,
        hasProgress: Boolean(raw),
        games: gameKeys,
        url: window.location.href
      });
      return false;
    }

    return false;
  });

  // Flush pending changes when leaving or switching away from the tab
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushIfDirty();
    }
  });
  window.addEventListener('pagehide', flushIfDirty);

  // Initialize
  loadSettings();
  checkForChanges();
  setInterval(checkForChanges, POLL_INTERVAL_MS);
})();
