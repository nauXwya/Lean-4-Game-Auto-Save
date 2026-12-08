const DEFAULT_SETTINGS = {
  enabled: true,
  folderName: 'lean4game-autosave',
  debounceSeconds: 5,
  savePerGameFiles: true,
  saveFullBackup: true,
  keepDailySnapshots: true
};

const els = {
  enabled: document.getElementById('enabled'),
  folderName: document.getElementById('folderName'),
  debounceSeconds: document.getElementById('debounceSeconds'),
  savePerGameFiles: document.getElementById('savePerGameFiles'),
  saveFullBackup: document.getElementById('saveFullBackup'),
  keepDailySnapshots: document.getElementById('keepDailySnapshots'),
  lastSaved: document.getElementById('lastSaved'),
  detectedGames: document.getElementById('detectedGames'),
  statusMessage: document.getElementById('statusMessage'),
  saveNowBtn: document.getElementById('saveNowBtn'),
  openDownloadsBtn: document.getElementById('openDownloadsBtn')
};

function showMessage(text, type) {
  els.statusMessage.textContent = text;
  els.statusMessage.className = `status-message ${type}`;
}

function hideMessage() {
  els.statusMessage.className = 'status-message hidden';
}

function formatTime(iso) {
  if (!iso) return 'Never';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Never';
  return date.toLocaleString();
}

async function loadState() {
  const data = await chrome.storage.local.get([
    'settings',
    'lastSavedAt',
    'lastSavedGames',
    'lastError'
  ]);
  const settings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };

  els.enabled.checked = settings.enabled;
  els.folderName.value = settings.folderName;
  els.debounceSeconds.value = settings.debounceSeconds;
  els.savePerGameFiles.checked = settings.savePerGameFiles;
  els.saveFullBackup.checked = settings.saveFullBackup;
  els.keepDailySnapshots.checked = settings.keepDailySnapshots;

  els.lastSaved.textContent = formatTime(data.lastSavedAt);

  if (data.lastError) {
    showMessage(`Last error: ${data.lastError}`, 'error');
  } else {
    hideMessage();
  }

  // Query active tab for live game_progress info
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];
  if (!activeTab || typeof activeTab.id !== 'number') {
    els.detectedGames.textContent = 'Open Lean 4 Game tab';
    return;
  }

  chrome.tabs.sendMessage(activeTab.id, { type: 'GET_PAGE_STATUS' }, (resp) => {
    if (chrome.runtime.lastError || !resp || !resp.ok) {
      if (Array.isArray(data.lastSavedGames) && data.lastSavedGames.length > 0) {
        els.detectedGames.textContent = `${data.lastSavedGames.length} (last saved)`;
      } else {
        els.detectedGames.textContent = 'Not on a Lean 4 Game tab';
      }
      return;
    }

    if (!resp.hasProgress || resp.games.length === 0) {
      els.detectedGames.textContent = 'None yet';
    } else {
      els.detectedGames.textContent = resp.games.join(', ');
    }
  });
}

async function persistSettings() {
  const debounce = Math.max(1, Math.min(300, Number(els.debounceSeconds.value) || 5));
  const settings = {
    enabled: els.enabled.checked,
    folderName: els.folderName.value.trim() || 'lean4game-autosave',
    debounceSeconds: debounce,
    savePerGameFiles: els.savePerGameFiles.checked,
    saveFullBackup: els.saveFullBackup.checked,
    keepDailySnapshots: els.keepDailySnapshots.checked
  };
  await chrome.storage.local.set({ settings });
}

[
  els.enabled,
  els.folderName,
  els.debounceSeconds,
  els.savePerGameFiles,
  els.saveFullBackup,
  els.keepDailySnapshots
].forEach((input) => {
  input.addEventListener('change', persistSettings);
});

els.saveNowBtn.addEventListener('click', async () => {
  els.saveNowBtn.disabled = true;
  hideMessage();

  try {
    await persistSettings();
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    const activeTab = tabs[0];
    if (!activeTab || typeof activeTab.id !== 'number') {
      showMessage('No active tab found.', 'error');
      return;
    }

    chrome.tabs.sendMessage(activeTab.id, { type: 'MANUAL_SAVE' }, (resp) => {
      els.saveNowBtn.disabled = false;
      if (chrome.runtime.lastError) {
        showMessage('Open a Lean 4 Game page (e.g. adam.math.hhu.de) and refresh it first.', 'error');
        return;
      }
      if (!resp || !resp.ok) {
        showMessage((resp && resp.error) || 'Failed to save progress.', 'error');
        return;
      }
      els.lastSaved.textContent = formatTime(resp.savedAt);
      const count = Array.isArray(resp.files) ? resp.files.length : 0;
      showMessage(`Saved ${count} file(s) to Downloads.`, 'success');
      if (Array.isArray(resp.games) && resp.games.length > 0) {
        els.detectedGames.textContent = resp.games.join(', ');
      }
    });
  } catch (err) {
    els.saveNowBtn.disabled = false;
    showMessage(err instanceof Error ? err.message : String(err), 'error');
  }
});

els.openDownloadsBtn.addEventListener('click', () => {
  chrome.downloads.showDefaultFolder();
});

loadState();
