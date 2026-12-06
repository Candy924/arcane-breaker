'use strict';

const { app, BrowserWindow, Menu, dialog, session, shell } = require('electron');
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { URL } = require('node:url');

const HOST = '127.0.0.1';
const PORT = 47321;
const ROOT = app.isPackaged ? app.getAppPath() : path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'index.html');
const ICON = path.join(ROOT, 'build', 'icon.png');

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

function serveFile(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${HOST}`).pathname);
  } catch {
    res.writeHead(400).end('Bad request');
    return;
  }
  if (pathname === '/') pathname = '/index.html';
  const file = path.resolve(ROOT, pathname.replace(/^\/+/, ''));
  const rel = path.relative(ROOT, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    res.writeHead(403).end('Forbidden');
    return;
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
      const allowed = permission === 'media' || permission === 'fullscreen';
      callback(allowed);
    });
    session.defaultSession.setPermissionCheckHandler((wc, permission) => (
      permission === 'media' || permission === 'fullscreen'
    ));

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
