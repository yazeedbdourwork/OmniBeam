// OmniBeam for Windows: omnibeam.site in its own window that keeps running in the tray (next to the clock) when
// closed, and starts with Windows (hidden), so this PC stays online and can receive files with no browser open.
//  - Closing the window hides it; Quit is in the tray icon's menu
//  - The page is never slowed down in the background (backgroundThrottling: false)
//  - Received files go straight to Downloads\OmniBeam, with a notification that shows them in their folder
//  - New versions install by themselves (electron-updater, from the apps-latest GitHub release)
// The page knows it runs here from "OmniBeamApp/" in the user agent and window.OmniBeamApp (preload.js).
const { app, BrowserWindow, Tray, Menu, Notification, shell, session, nativeImage, ipcMain, powerMonitor, desktopCapturer, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

const SITE = 'https://omnibeam.site';
const START = SITE + '/';
const ICON = path.join(__dirname, 'build', 'icon.png');
const HIDDEN = process.argv.includes('--hidden');

let win = null;
let tray = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => show());
  app.whenReady().then(start);
}
app.setAppUserModelId('site.omnibeam.desktop');

// ---------- Settings (userData\settings.json) ----------
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function settings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function saveSettings(s) {
  try { fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2)); } catch {}
}

const isSite = (url) => { try { return new URL(url).origin === SITE; } catch { return false; } };
const isAppDownload = (url) => { try { return new URL(url).pathname.startsWith('/download/'); } catch { return false; } };

function start() {
  const s = settings();
  // First run: start with Windows, hidden in the tray (can be turned off in the tray menu)
  if (s.startWithWindows === undefined) {
    s.startWithWindows = true;
    saveSettings(s);
  }
  setLoginItem(s.startWithWindows);
  permissions();
  downloads();
  makeWindow();
  makeTray();
  updates();
  ipcMain.on('omnibeam-show', (e) => { if (e.sender === win?.webContents) show(); });
  // Back from sleep: tell the page at once, so it reconnects instead of waiting for its next check
  powerMonitor.on('resume', () => win?.webContents.executeJavaScript("window.dispatchEvent(new Event('online'))").catch(() => {}));
}

function makeWindow() {
  win = new BrowserWindow({
    width: 1120,
    height: 780,
    minWidth: 360,
    minHeight: 480,
    show: !HIDDEN,
    icon: ICON,
    title: 'OmniBeam',
    backgroundColor: '#e6e9f0',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      spellcheck: true,
    },
  });
  win.removeMenu();
  const ua = win.webContents.getUserAgent().replace(/ Electron\/\S+/, '').replace(/ omnibeam-desktop\/\S+/, '');
  win.webContents.setUserAgent(`${ua} OmniBeamApp/${app.getVersion()} Windows`);
  win.loadURL(START);

  // Closing hides it: OmniBeam stays online in the tray
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    const s = settings();
    if (!s.toldTray) {
      s.toldTray = true;
      saveSettings(s);
      note('OmniBeam is still online', 'It keeps running next to the clock, so files can still arrive. Right-click the icon to quit.');
    }
  });

  // Other sites open in the browser; omnibeam.site pages and files made in the page open here
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:') || (isSite(url) && !isAppDownload(url))) return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: ICON } };
    if (/^(https?|mailto|tel):/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (isSite(url) && !isAppDownload(url)) return;
    e.preventDefault();
    if (/^(https?|mailto|tel):/.test(url)) shell.openExternal(url);
  });
  // The page's process crashed: load it again rather than stay offline
  win.webContents.on('render-process-gone', () => setTimeout(() => win && !win.isDestroyed() && win.loadURL(START), 2000));
  // No internet when it started (for example right after Windows starts): try again every 30 seconds
  win.webContents.on('did-fail-load', (e, code, desc, url, mainFrame) => {
    if (mainFrame) setTimeout(() => win && !win.isDestroyed() && win.loadURL(START), 30000);
  });
}

function show() {
  if (!win || win.isDestroyed()) makeWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

function makeTray() {
  const img = nativeImage.createFromPath(ICON).resize({ width: 32, height: 32 });
  tray = new Tray(img);
  tray.setToolTip('OmniBeam: online, ready to receive files');
  tray.on('click', show);
  tray.on('double-click', show);
  updateTrayMenu();
}

function updateTrayMenu() {
  const s = settings();
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open OmniBeam', click: show },
    { label: 'Open received files', click: () => { fs.mkdirSync(saveDir(), { recursive: true }); shell.openPath(saveDir()); } },
    { type: 'separator' },
    {
      label: 'Start with Windows', type: 'checkbox', checked: !!s.startWithWindows,
      click: (item) => { const n = settings(); n.startWithWindows = item.checked; saveSettings(n); setLoginItem(item.checked); },
    },
    { label: 'Check for updates', click: () => checkUpdates(true) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Quit OmniBeam (go offline)', click: () => { quitting = true; app.quit(); } },
  ]));
}

function setLoginItem(on) {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}

// ---------- Camera, microphone, notifications, clipboard, screen sharing: for omnibeam.site only ----------
function permissions() {
  const allowed = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'geolocation', 'fullscreen', 'display-capture', 'idle-detection', 'window-management']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed.has(perm) && isSite(details.requestingUrl || wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && (origin === SITE || isSite(origin)));
  // Share my screen: the whole main screen (with its sound where Windows allows)
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => cb(sources[0] ? { video: sources[0], audio: 'loopback' } : {})).catch(() => cb({}));
  });
}

// ---------- Received files: straight to Downloads\OmniBeam ----------
const saveDir = () => path.join(app.getPath('downloads'), 'OmniBeam');
function freeName(dir, name) {
  const clean = (name || 'file').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(-180) || 'file';
  const ext = path.extname(clean);
  const base = clean.slice(0, clean.length - ext.length);
  let p = path.join(dir, clean);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}
function downloads() {
  session.defaultSession.on('will-download', (e, item) => {
    const dir = saveDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = freeName(dir, item.getFilename());
    item.setSavePath(file);
    item.once('done', (ev, state) => {
      if (state === 'completed') note('Saved to Downloads\\OmniBeam', path.basename(file), () => shell.showItemInFolder(file));
      else if (state === 'interrupted') note('Could not save', path.basename(file));
    });
  });
}

function note(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: ICON, silent: true });
  if (onClick) n.on('click', onClick);
  n.show();
}

// ---------- New versions ----------
let updater = null;
function updates() {
  if (!app.isPackaged) return;
  try {
    updater = require('electron-updater').autoUpdater;
  } catch {
    return;
  }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('update-downloaded', (info) => {
    note('OmniBeam update ready', `Version ${info.version} installs when OmniBeam restarts.`, () => { quitting = true; updater.quitAndInstall(true, true); });
  });
  updater.on('error', () => {});
  checkUpdates(false);
  setInterval(() => checkUpdates(false), 6 * 3600 * 1000);
}
function checkUpdates(byHand) {
  if (!updater) {
    if (byHand) dialog.showMessageBox({ message: `OmniBeam ${app.getVersion()}`, detail: 'Updates are checked in the installed app.' });
    return;
  }
  updater.checkForUpdates().then((r) => {
    if (!byHand) return;
    const newer = r?.updateInfo?.version && r.updateInfo.version !== app.getVersion();
    dialog.showMessageBox({ message: newer ? `Downloading OmniBeam ${r.updateInfo.version}…` : `OmniBeam ${app.getVersion()} is the newest version.` });
  }).catch(() => { if (byHand) dialog.showMessageBox({ message: 'Could not check for updates. Try again later.' }); });
}

app.on('before-quit', () => { quitting = true; });
// The tray keeps it running with no window
app.on('window-all-closed', (e) => e.preventDefault());
