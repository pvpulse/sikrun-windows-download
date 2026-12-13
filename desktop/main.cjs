'use strict';

const { app, BrowserWindow, dialog, shell } = require('electron');
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const crypto = require('node:crypto');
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

function getBuffer(url, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return reject(new Error('HTTPS required'));
    const req = https.get(parsed, { headers: { 'User-Agent': 'Sikrun-Updater', 'Accept': 'application/vnd.github+json, application/octet-stream' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return getBuffer(new URL(res.headers.location, parsed).toString(), limit).then(resolve, reject);
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const chunks = [];
      let size = 0;
      res.on('data', chunk => {
        size += chunk.length;
        if (size > limit) req.destroy(new Error('Download too large'));
        else chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks)));
    });
    req.setTimeout(15000, () => req.destroy(new Error('Update timeout')));
    req.on('error', reject);
  });
}

function fileHash(file) {
  return new Promise(resolve => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', () => resolve(null));
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function safeManifestPath(value) {
  return typeof value === 'string' && value.length > 0 &&
    !value.startsWith('/') && !value.includes('\\') &&
    value.split('/').every(part => part && part !== '.' && part !== '..' && !part.includes(':'));
}

async function checkForUpdates() {
  if (updateCheckInProgress || quitting) return;
  updateCheckInProgress = true;
  try {
    const api = 'https://api.github.com/repos/pvpulse/sikrun-windows-download/releases/latest';
    const release = JSON.parse((await getBuffer(api)).toString('utf8'));
    const version = String(release.tag_name || '').replace(/^v/i, '');
    if (!isNewerVersion(version, app.getVersion())) return;
    const asset = (release.assets || []).find(item => item.name === 'game-update-manifest.json');
    if (!asset) return;

    const manifest = JSON.parse((await getBuffer(asset.browser_download_url, 8 * 1024 * 1024)).toString('utf8'));
    if (manifest.schema !== 1 || !Array.isArray(manifest.files)) throw new Error('Invalid game manifest');
    const base = path.resolve(bundledGameRoot());
    const overlay = path.resolve(updateGameRoot());
    fs.mkdirSync(overlay, { recursive: true });
    let changed = 0;

    for (const item of manifest.files) {
      if (!item || !safeManifestPath(item.path) || !/^[a-f0-9]{64}$/i.test(item.sha256)) {
        throw new Error('Unsafe manifest entry');
      }
      const baseFile = safePath(base, item.path);
      const overlayFile = safePath(overlay, item.path);
      if (!baseFile || !overlayFile) throw new Error('Unsafe update path');
      const localHash = await fileHash(overlayFile) || await fileHash(baseFile);
      if (localHash === item.sha256) continue;

      const url = 'https://raw.githubusercontent.com/pvpulse/pvpulse.github.io/main/' +
        item.path.split('/').map(encodeURIComponent).join('/');
      const data = await getBuffer(url, 250 * 1024 * 1024);
      const hash = crypto.createHash('sha256').update(data).digest('hex');
      if (hash !== item.sha256) throw new Error('File verification failed: ' + item.path);
      fs.mkdirSync(path.dirname(overlayFile), { recursive: true });
      const temp = overlayFile + '.download';
      fs.writeFileSync(temp, data);
      fs.renameSync(temp, overlayFile);
      changed += 1;
    }

    if (changed && mainWindow && !mainWindow.isDestroyed()) {
      await dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Sikrun files updated',
        message: changed + ' changed game file' + (changed === 1 ? '' : 's') + ' downloaded.',
        detail: 'Only missing or changed files were downloaded. Restart Sikrun to load all updates.',
        buttons: ['OK'],
        noLink: true
      });
    }
  } catch (error) {
    console.debug('Sikrun file update skipped:', error.message);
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
  const root = bundledGameRoot();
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
