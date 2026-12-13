'use strict';

const { app, BrowserWindow, dialog, shell } = require('electron');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const path = require('node:path');

const UPDATE_API = 'https://api.github.com/repos/pvpulse/sikrun-windows-download/releases/latest';
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_API_BYTES = 1024 * 1024;

app.setName('Sikrun');

let localServer = null;
let mainWindow = null;
let serverOrigin = null;
let quitting = false;
let updateCheckInProgress = false;
let lastPromptedVersion = null;

function bundledGameRoot() {
  return app.isPackaged ? path.join(process.resourcesPath, 'game') : path.join(__dirname, 'game');
}
function updateGameRoot() { return path.join(app.getPath('userData'), 'game-updates'); }
function safePath(root, relative) {
  const target = path.resolve(root, relative);
  const rel = path.relative(root, target);
  return (!rel || rel.startsWith('..') || path.isAbsolute(rel)) ? null : target;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.gltf': 'model/gltf+json',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.gz': 'application/gzip',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

function sendText(response, status, body, contentType = 'text/plain; charset=utf-8') {
  const data = Buffer.from(body, 'utf8');
  response.writeHead(status, {
    'Content-Type': contentType,
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Connection': 'close'
  });
  response.end(data);
}

function handleRequest(request, response) {
  let requestUrl;
  try {
    requestUrl = new URL(request.url, 'http://127.0.0.1');
  } catch {
    return sendText(response, 400, 'Bad request');
  }

  if (request.method === 'OPTIONS') {
    response.writeHead(204, { 'Content-Length': '0', 'Connection': 'close' });
    return response.end();
  }

  // Online ticket submissions are unavailable in this offline build.
  if (request.method === 'POST' && requestUrl.pathname === '/api/v1/ticket') {
    return sendText(response, 501, '{"offline":true}', 'application/json; charset=utf-8');
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return sendText(response, 405, 'Method not allowed');
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(requestUrl.pathname);
  } catch {
    return sendText(response, 400, 'Invalid URL path');
  }

  if (decodedPath === '/') decodedPath = '/index.html';

  const relativePath = decodedPath.replace(/^\/+/, '');
  const base = path.resolve(bundledGameRoot());
  const overlay = path.resolve(updateGameRoot());
  const baseFile = safePath(base, relativePath);
  const overlayFile = safePath(overlay, relativePath);
  if (!baseFile || !overlayFile) return sendText(response, 403, 'Forbidden');

  fs.stat(overlayFile, (overlayError, overlayStats) => {
    const filePath = !overlayError && overlayStats.isFile() ? overlayFile : baseFile;
    fs.stat(filePath, (statError, stats) => {
      if (statError || !stats.isFile()) return sendText(response, 404, 'File not found');
      response.writeHead(200, {
        'Content-Type': MIME_TYPES[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Content-Length': stats.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Connection': 'close'
      });
      if (request.method === 'HEAD') return response.end();
      const stream = fs.createReadStream(filePath);
      stream.on('error', () => {
        if (!response.headersSent) sendText(response, 500, 'File read error');
        else response.destroy();
      });
      stream.pipe(response);
    });
  });
}

function parseVersion(value) {
  const match = String(value || '').replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  return match ? match.slice(1).map(Number) : null;
}

function isNewerVersion(latest, current) {
  const a = parseVersion(latest);
  const b = parseVersion(current);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i += 1) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function getLatestRelease() {
  return new Promise((resolve, reject) => {
    const request = https.get(UPDATE_API, {
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'Sikrun-Windows-Updater',
        'X-GitHub-Api-Version': '2022-11-28'
      }
    }, (response) => {
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error('GitHub returned HTTP ' + response.statusCode));
      }

      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        body += chunk;
        if (Buffer.byteLength(body, 'utf8') > MAX_API_BYTES) {
          request.destroy(new Error('GitHub update response was too large'));
        }
      });
      response.on('end', () => {
        try {
          resolve(JSON.parse(body));
        } catch (error) {
          reject(error);
        }
      });
    });

    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error('Update check timed out')));
    request.on('error', reject);
  });
}

async function checkForUpdates() {
  if (updateCheckInProgress || quitting) return;
  updateCheckInProgress = true;

  try {
    const release = await getLatestRelease();
    const currentVersion = app.getVersion();
    const latestVersion = String(release.tag_name || '').replace(/^v/i, '');
    const asset = Array.isArray(release.assets)
      ? release.assets.find((item) => item.name === 'Sikrun.exe')
      : null;

    if (!asset || !asset.browser_download_url || !isNewerVersion(latestVersion, currentVersion)) return;
    if (lastPromptedVersion === latestVersion || !mainWindow || mainWindow.isDestroyed()) return;

    lastPromptedVersion = latestVersion;
    const result = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Sikrun update available',
      message: 'Sikrun ' + latestVersion + ' is available.',
      detail: 'You are running version ' + currentVersion + '. Download the new Sikrun.exe, close this copy, and open the new file to update.',
      buttons: ['Download update', 'Later'],
      defaultId: 0,
      cancelId: 1,
      noLink: true
    });

    if (result.response === 0) {
      await shell.openExternal(asset.browser_download_url);
    }
  } catch (error) {
    // Update checks are deliberately silent when offline or when GitHub is unavailable.
    console.debug('Sikrun update check skipped:', error.message);
  } finally {
    updateCheckInProgress = false;
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    title: 'Sikrun',
    backgroundColor: '#101820',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (serverOrigin && url.startsWith(serverOrigin)) return { action: 'allow' };
    shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (serverOrigin && !url.startsWith(serverOrigin)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  const startUrl = serverOrigin + '/?map=dragonback&trail=ride-the-dragon';
  mainWindow.loadURL(startUrl).catch((error) => {
    dialog.showErrorBox('Sikrun could not load', String(error));
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (!quitting) app.quit();
  });
}

app.whenReady().then(() => {
  const root = gameRoot();
  if (!fs.existsSync(path.join(root, 'index.html'))) {
    dialog.showErrorBox('Sikrun game files missing', 'The bundled game folder could not be found. Rebuild the portable app and keep the game files in the build project.');
    app.quit();
    return;
  }

  localServer = http.createServer(handleRequest);
  localServer.on('error', (error) => {
    dialog.showErrorBox('Sikrun server error', String(error));
    app.quit();
  });
  localServer.listen(0, '127.0.0.1', () => {
    const address = localServer.address();
    serverOrigin = 'http://127.0.0.1:' + address.port;
    createWindow();

    // Check on startup, then retry periodically so going online later also works.
    setTimeout(checkForUpdates, 12000);
    setInterval(checkForUpdates, CHECK_INTERVAL_MS);
  });
});

app.on('before-quit', () => {
  quitting = true;
  if (localServer) localServer.close();
});

app.on('window-all-closed', () => app.quit());

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && serverOrigin) createWindow();
});
