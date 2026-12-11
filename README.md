# Sik.run for Windows — download page

This repository contains the public landing page for the authorised standalone Windows application. It does **not** contain the recovered website source, game assets, HAR capture, or recovered ZIP.

## Easiest setup (Windows)

1. Make sure `Sikrun.exe` exists at `C:\Sikrun\SikrunElectronBuild\dist\Sikrun.exe`.
2. Install GitHub CLI if needed: `winget install --id GitHub.cli`.
3. Open PowerShell and sign in once: `gh auth login`.
4. Extract this ZIP, open PowerShell in the extracted `sikrun-public-page` folder, and run:

   ```powershell
   .\Publish-SikrunWindowsRepo.ps1
   ```

The script creates `pvpulse/sikrun-windows-download` as a public repository, uploads this page and README, enables GitHub Pages, and creates release `v1.0.0` with your local `Sikrun.exe` attached. It stops without making changes if the repository already exists.

To use a different executable path:

```powershell
.\Publish-SikrunWindowsRepo.ps1 -ExePath "D:\Downloads\Sikrun.exe"
```

## Manual setup instead

Create a new **public** repository named `sikrun-windows-download` under `pvpulse`, upload `index.html` and `README.md` to its root, then enable Pages under **Settings → Pages** using the default branch and `/(root)`. Create a GitHub Release tagged `v1.0.0` and upload the Windows executable with the exact filename `Sikrun.exe`.

The download button links to:

`https://github.com/pvpulse/sikrun-windows-download/releases/latest/download/Sikrun.exe`

Only distribute the Windows application, as authorised. Do not copy the recovered website source, raw game assets, HAR files, or recovered ZIP into this public repository unless the Sik.run team separately authorises that distribution.
