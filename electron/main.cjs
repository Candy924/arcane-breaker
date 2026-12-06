'use strict';

const { app, BrowserWindow, Menu, dialog, session } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { URL } = require('node:url');

const HOST = '127.0.0.1';
const PORT = 47321;
const ROOT = app.isPackaged ? app.getAppPath() : path.join(__dirname, '..');
const ICON = path.join(ROOT, 'build', 'icon.png');
const HOT_BASE = 'https://candy924.github.io/arcane-breaker/';
const HOT_MANIFEST = `${HOT_BASE}desktop-manifest.json`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

let server = null;
let mainWindow = null;
let hotFiles = new Set();
let hotVersion = null;
let hotRoot = null;

function cacheBase() {
  return path.join(app.getPath('userData'), 'web-cache');
}

function activePath() {
  return path.join(cacheBase(), 'active.json');
}

function logHot(message) {
  try {
    const line = `${new Date().toISOString()} ${message}\n`;
    fs.appendFileSync(path.join(app.getPath('userData'), 'hot-update.log'), line);
  } catch { /* ignore */ }
}

function safeRelative(rel) {
  if (!rel || rel.includes('..') || rel.includes('\\') || rel.startsWith('/')) return false;
  if (rel === 'index.html' || rel === 'styles.css' || rel === 'version.json') return true;
  return /^(src|vendor)\/(?:[A-Za-z0-9_.-]+\/)*[A-Za-z0-9_.-]+\.js$/.test(rel);
}

function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || !manifest.version || !manifest.files) return false;
  const entries = Object.entries(manifest.files);
  if (!entries.length || entries.length > 160) return false;
  let total = 0;
  for (const [rel, meta] of entries) {
    if (!safeRelative(rel) || !meta || !Number.isFinite(meta.size) || meta.size > 8 * 1024 * 1024) return false;
    if (typeof meta.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(meta.sha256)) return false;
    total += meta.size;
  }
  if (total > 48 * 1024 * 1024) return false;
  return !!manifest.files['index.html'];
}

function activeCache() {
  try {
    const active = JSON.parse(fs.readFileSync(activePath(), 'utf8'));
    if (!active?.version) return null;
    const root = path.join(cacheBase(), String(active.version));
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'current.json'), 'utf8'));
    if (!validateManifest(manifest)) return null;
    if (!fs.existsSync(path.join(root, 'index.html'))) return null;
    return { manifest, root };
  } catch {
    return null;
  }
}

async function fetchTimeout(url, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      cache: 'no-store',
      redirect: 'follow',
      headers: { 'User-Agent': 'ARCANE-BREAKER-Desktop-HotUpdate' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchManifest() {
  const response = await fetchTimeout(HOT_MANIFEST, 1800);
  const manifest = await response.json();
  if (!validateManifest(manifest)) throw new Error('invalid manifest');
  return manifest;
}

async function hotUpdate() {
  const cached = activeCache();
  if (cached) {
    hotFiles = new Set(Object.keys(cached.manifest.files));
    hotVersion = String(cached.manifest.version);
    hotRoot = cached.root;
  }

  let remote;
  try {
    remote = await fetchManifest();
  } catch (err) {
    logHot(`manifest unavailable: ${err.message}`);
    return;
  }

  const remoteVersion = String(remote.version);
  if (hotVersion && Number.isFinite(Number(remoteVersion)) && Number.isFinite(Number(hotVersion))
      && Number(remoteVersion) <= Number(hotVersion)) {
    return;
  }
  if (hotVersion === remoteVersion) return;

  const targetName = `v${remoteVersion.replace(/[^A-Za-z0-9_.-]/g, '_')}-${Date.now()}`;
  const target = path.join(cacheBase(), targetName);
  try {
    await fsp.mkdir(target, { recursive: true });
    const old = cached;
    let fetched = 0;
    for (const [rel, meta] of Object.entries(remote.files)) {
      const dest = path.join(target, rel);
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      const oldFile = old && old.manifest.files?.[rel]?.sha256 === meta.sha256
        ? path.join(old.root, rel)
        : null;
      if (oldFile && fs.existsSync(oldFile)) {
        await fsp.copyFile(oldFile, dest);
        continue;
      }
      const response = await fetchTimeout(`${HOT_BASE}${rel}`, 7000);
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length !== meta.size) throw new Error(`${rel}: size mismatch`);
      const hash = crypto.createHash('sha256').update(buffer).digest('hex');
      if (hash !== meta.sha256) throw new Error(`${rel}: hash mismatch`);
      await fsp.writeFile(dest, buffer);
      fetched++;
    }
    if (!fs.existsSync(path.join(target, 'index.html'))) throw new Error('missing index');
    await fsp.writeFile(path.join(target, 'current.json'), JSON.stringify(remote), 'utf8');
    await fsp.mkdir(cacheBase(), { recursive: true });
    await fsp.writeFile(activePath(), JSON.stringify({ version: targetName }), 'utf8');
    hotFiles = new Set(Object.keys(remote.files));
    hotVersion = remoteVersion;
    hotRoot = target;
    logHot(`updated to ${remoteVersion}; downloaded ${fetched} files`);
  } catch (err) {
    logHot(`update failed: ${err.message}`);
    await fsp.rm(target, { recursive: true, force: true }).catch(() => {});
  }
}

function serveFile(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const rel = pathname.replace(/^\/+/, '');
  if (!safeRelative(rel)) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  let file = path.resolve(ROOT, rel);
  if (hotFiles.has(rel) && hotRoot) {
    const cached = path.join(hotRoot, rel);
    if (fs.existsSync(cached)) file = cached;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  });
}

function startServer() {
  return new Promise((resolve, reject) => {
    server = http.createServer(serveFile);
    server.once('error', (err) => {
      if (err.code === 'EADDRINUSE') {
        reject(new Error(`本機連接埠 ${PORT} 已被其他程式佔用。\n請關閉佔用該連接埠的程式後再啟動。`));
      } else {
        reject(err);
      }
    });
    server.listen(PORT, HOST, () => resolve(`http://${HOST}:${PORT}/`));
  });
}

function hardenWebContents(contents) {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://${HOST}:${PORT}`)) event.preventDefault();
  });
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') {
      if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
      event.preventDefault();
    } else if (input.key === 'F12') {
      contents.toggleDevTools();
      event.preventDefault();
    }
  });
}

async function createWindow(url) {
  const { width, height } = require('electron').screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1600, width),
    height: Math.min(900, height),
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: '#080b16',
    title: 'ARCANE BREAKER',
    icon: fs.existsSync(ICON) ? ICON : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: false,
      webgl: true,
    },
  });

  Menu.setApplicationMenu(null);
  if (fs.existsSync(ICON)) mainWindow.setIcon(ICON);
  hardenWebContents(mainWindow.webContents);
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.on('did-fail-load', (_e, code, description) => {
    dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'ARCANE BREAKER',
      message: '遊戲載入失敗',
      detail: `${description} (${code})\n\n請關閉程式後重新啟動。`,
    });
  });

  await mainWindow.loadURL(`${url}?desktop=1`);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.commandLine.appendSwitch('ignore-gpu-blocklist');

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.candy924.arcanebreaker');

    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      const p = String(permission).toLowerCase();
      callback(p === 'media' || p === 'fullscreen' || p === 'pointerlock');
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission) => {
      const p = String(permission).toLowerCase();
      return p === 'media' || p === 'fullscreen' || p === 'pointerlock';
    });

    try {
      await hotUpdate();
    } catch (err) {
      logHot(`hot update crashed: ${err.message}`);
    }

    let url;
    try {
      url = await startServer();
    } catch (err) {
      dialog.showErrorBox('ARCANE BREAKER 無法啟動', String(err.message || err));
      app.quit();
      return;
    }

    try {
      await createWindow(url);
    } catch (err) {
      dialog.showErrorBox('ARCANE BREAKER 無法啟動', String(err.message || err));
      app.quit();
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow(url);
    });
  });

  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => {
    if (server) {
      server.close();
      server = null;
    }
  });
}

process.on('uncaughtException', (err) => {
  try {
    dialog.showErrorBox('ARCANE BREAKER 發生錯誤', String(err?.stack || err));
  } catch { /* ignore */ }
});
