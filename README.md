# Sik.run for Windows

Public landing page and build source for the authorised standalone Windows app.

## Download

The download page links to the latest GitHub Release:

`https://github.com/pvpulse/sikrun-windows-download/releases/latest/download/Sikrun.exe`

## Desktop updater

Version 1.1.0 added a background GitHub release check. Version 1.2.0 enabled offline-ready real-world loading photos and Lantern Valley and Torre Glaciar. Version 1.2.1 bundles the exact two owner-approved original photos for offline use. It checks shortly after startup and retries every 30 minutes. When offline or when GitHub is unavailable, it stays quiet. When a newer release is found, it offers to open the new `Sikrun.exe` download. The portable app is replaced manually: close the old copy and launch the downloaded executable.

Users on v1.0.0 must install v1.1.0 once from the download page to get the updater. After that, newer releases are detected automatically.

## Source and release process

- `desktop/main.cjs`: Electron main process, local static-file server, and GitHub update checker.
- `desktop/package.json`: pinned Electron and electron-builder versions.
- `.github/workflows/windows-release.yml`: builds a Windows x64 portable executable on Windows GitHub Actions and publishes it as the latest GitHub Release.
- The build checks out the current public game build from `pvpulse/pvpulse.github.io`; the app's packaged game therefore includes the Settings developer-code control and the local-host compatibility fix.

To publish a new version, increment `desktop/package.json`'s version and commit a change under `desktop/`. The workflow rebuilds the app and publishes/replaces the corresponding `vVERSION` release asset.

Only distribute the Windows application as authorised. Do not add HAR captures, session data, or recovery archives to this public repository.
