# Lean 4 Game Auto-Save (Chrome / Edge Extension)

Automatically backs up your **Lean 4 Game** (`adam.math.hhu.de` or `localhost:3000`) progress from `localStorage` (`game_progress`) to your Downloads folder whenever it changes.

## Features
- **Automatic change detection** with configurable debounce (default 5 seconds) plus immediate flush when switching/closing tabs.
- **Upload-ready per-game files** (`<game>-upload.json`) formatted directly for Lean 4 Game's **Upload** button.
- **Full backup** (`lean4game-full-backup.json`) and **daily snapshots** (`snapshots/lean4game-backup-YYYY-MM-DD.json`) so a bad overwrite never wipes your history.
- **Silent overwrites** (`conflictAction: "overwrite"`, `saveAs: false`) — no Save-As popups.
- **Unicode-safe** encoding for Lean math symbols (`∀`, `∃`, `ℕ`, `→`, `≤`, etc.).

## Installation (Chrome or Edge)
1. Open `chrome://extensions` (or `edge://extensions`).
2. Toggle **Developer mode** ON (top-right).
3. Click **Load unpacked** and select this folder (`lean4game-autosave`).
4. Open or refresh your Lean 4 Game tab (e.g., `https://adam.math.hhu.de/`).

## Restoring Progress
1. Open the Lean 4 Game menu (`☰`) and click **Upload**.
2. Go to `Downloads/lean4game-autosave/`.
3. Select the `*-upload.json` file for your game and load it.
