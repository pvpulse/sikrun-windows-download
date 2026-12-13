# Sik.run for Windows

Public landing page and build source for the authorised standalone Windows app.

## Download

The download page links to the latest GitHub Release:

`https://github.com/pvpulse/sikrun-windows-download/releases/latest/download/Sikrun.exe`

## Incremental game updater

Version 1.2.2 replaces the old full-executable update prompt with file-level game updates. The app checks the latest GitHub release shortly after startup and every 30 minutes. It downloads a small SHA-256 manifest, compares each listed file with the bundled game and any previously downloaded override, and fetches only missing or changed files from the public Pages repository. Every downloaded file is SHA-256 verified before it is saved.

Updated files are stored in the user's Sikrun data folder, separately from the original bundled game. The local server serves an updated file when present and otherwise falls back to the bundled copy. This preserves offline play and avoids replacing the full executable for ordinary game-content changes. Restart Sikrun after an update to ensure all changes are loaded.

The first incremental check may download a larger set of files to bring an older installation up to date. Later updates should transfer only changed files. This updater handles game content; changes to the desktop application or updater code still require a new portable app release.

## Source and release process

- `desktop/main.cjs`: Electron main process, local static-file server, and verified incremental updater.
- `desktop/package.json`: app version and pinned Electron dependencies.
- `.github/workflows/windows-release.yml`: builds the Windows x64 portable executable, generates the SHA-256 game manifest, and publishes both as release assets.
- The build checks out the current public game build from `pvpulse/pvpulse.github.io`; the app's packaged game therefore includes the current Pages content and offline loading photos.

To publish a new version, increment `desktop/package.json`'s version and commit a change under `desktop/`. The workflow rebuilds the app and publishes the executable and manifest as the latest GitHub Release.

Only distribute the Windows application as authorised. Do not add HAR captures, session data, or recovery archives to this public repository.
