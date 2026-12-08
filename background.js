const DEFAULT_SETTINGS = {
  enabled: true,
  folderName: 'lean4game-autosave',
  debounceSeconds: 5,
  savePerGameFiles: true,
  saveFullBackup: true,
  keepDailySnapshots: true
};

/**
 * Encode a UTF-8 string to base64 safely (supports Unicode math symbols
 * and large JSON payloads without stack overflow).
 */
function utf8ToBase64(str) {
  const bytes = new TextEncoder().encode(str);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

/**
 * Compute a fast SHA-256 hex digest for deduplicating saves.
 */
async function sha256Hex(str) {
  const bytes = new TextEncoder().encode(str);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Sanitize a path segment so Chrome's downloads API accepts it on Windows/macOS/Linux.
 */
function sanitizeSegment(name, fallback = 'lean4game') {
  const cleaned = String(name || '')
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/\.+$/g, '')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

async function getSettings() {
  const stored = await chrome.storage.local.get(['settings']);
  return { ...DEFAULT_SETTINGS, ...(stored.settings || {}) };
}

function downloadJsonFile(filename, jsonString) {
  const dataUrl = `data:application/json;charset=utf-8;base64,${utf8ToBase64(jsonString)}`;
  return new Promise((resolve, reject) => {
    chrome.downloads.download(
      {
        url: dataUrl,
        filename,
        conflictAction: 'overwrite',
        saveAs: false
      },
      (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else {
          resolve(downloadId);
        }
      }
    );
  });
}

function flashBadge(text, color) {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
  setTimeout(() => {
    chrome.action.setBadgeText({ text: '' });
  }, 3000);
}

async function handleSaveProgress({ raw, activeUrl, reason }) {
  const settings = await getSettings();
  const isManual = reason === 'manual';

  if (!isManual && !settings.enabled) {
    return { ok: true, skipped: true, reason: 'disabled' };
  }

  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'No game_progress data found in localStorage.' };
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return { ok: false, error: `Invalid JSON in game_progress: ${err.message}` };
  }

  const games = parsed && typeof parsed === 'object' ? parsed.games : null;
  const gameKeys = games && typeof games === 'object' ? Object.keys(games) : [];

  // Never overwrite backups with an empty object automatically
  if (!isManual && gameKeys.length === 0) {
    return { ok: true, skipped: true, reason: 'empty_games' };
  }

  const hash = await sha256Hex(raw);
  const state = await chrome.storage.local.get(['lastSavedHash']);

  if (!isManual && state.lastSavedHash === hash) {
    return { ok: true, skipped: true, reason: 'unchanged' };
  }

  const folder = sanitizeSegment(settings.folderName, 'lean4game-autosave');
  const savedFiles = [];

  try {
    // 1. Per-game upload-ready files (compatible with Lean 4 Game's "Upload" button)
    if (settings.savePerGameFiles && gameKeys.length > 0) {
      for (const gameKey of gameKeys) {
        const safeKey = sanitizeSegment(gameKey, 'game');
        const filename = `${folder}/${safeKey}-upload.json`;
        const content = JSON.stringify(games[gameKey], null, 2);
        await downloadJsonFile(filename, content);
        savedFiles.push(filename);
      }
    }

    // 2. Full backup of everything in game_progress
    if (settings.saveFullBackup) {
      const fullPayload = {
        savedAt: new Date().toISOString(),
        sourceUrl: activeUrl || '',
        game_progress: parsed
      };
      const filename = `${folder}/lean4game-full-backup.json`;
      await downloadJsonFile(filename, JSON.stringify(fullPayload, null, 2));
      savedFiles.push(filename);
    }

    // 3. Daily snapshot (one file per day, prevents accidental overwrite loss)
    if (settings.keepDailySnapshots) {
      const day = getTodayDateString();
      const snapshotPayload = {
        savedAt: new Date().toISOString(),
        sourceUrl: activeUrl || '',
        game_progress: parsed
      };
      const filename = `${folder}/snapshots/lean4game-backup-${day}.json`;
      await downloadJsonFile(filename, JSON.stringify(snapshotPayload, null, 2));
      savedFiles.push(filename);
    }

    const nowIso = new Date().toISOString();
    await chrome.storage.local.set({
      lastSavedHash: hash,
      lastSavedAt: nowIso,
      lastSavedGames: gameKeys,
      lastSavedFiles: savedFiles,
      lastError: null
    });

    flashBadge('OK', '#16a34a');
    return {
      ok: true,
      savedAt: nowIso,
      games: gameKeys,
      files: savedFiles
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await chrome.storage.local.set({ lastError: message });
    flashBadge('ERR', '#dc2626');
    return { ok: false, error: message };
  }
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.local.get(['settings']);
  if (!existing.settings) {
    await chrome.storage.local.set({ settings: DEFAULT_SETTINGS });
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') {
    return false;
  }

  if (message.type === 'SAVE_PROGRESS') {
    handleSaveProgress(message).then(sendResponse);
    return true; // keep channel open for async response
  }

  if (message.type === 'GET_SETTINGS') {
    getSettings().then((settings) => sendResponse({ ok: true, settings }));
    return true;
  }

  return false;
});
