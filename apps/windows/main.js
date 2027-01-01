// OmniBeam for Windows: omnibeam.site in its own window that keeps running in the tray (next to the clock) when
// closed, and starts with Windows (hidden), so this PC stays online and can receive files with no browser open.
//  - Closing the window hides it; Quit is in the tray icon's menu
//  - The page is never slowed down in the background (backgroundThrottling: false)
//  - Received files go straight to Downloads\OmniBeam, with a notification that shows them in their folder
//  - New versions install by themselves (electron-updater, from the apps-latest GitHub release)
//  - Since 1.2.0 (2026-12-04): notifications with buttons (Reply, Open chat, Save, Stop ringing), the taskbar
//    button's right-click list (Send files, a screenshot, what I copied, Scan a QR code, Ring a device), "Send with
//    OmniBeam" when right-clicking files in File Explorer and in Send to (build/installer.nsh), files dropped on the
//    OmniBeam desktop icon, send progress on the taskbar button, and keyboard shortcuts: Ctrl+PrtSc sends a screenshot,
//    Ctrl+Shift+PrtSc what was copied. The Microsoft Store build (appx) is the same app without its own updates.
//  - Since 1.3.0 (2026-12-09) the same app is built for Linux too (AppImage and .deb, see package.json "linux"):
//    tray icon (on desktops that show one), start at sign-in (~/.config/autostart), plain notifications, updates for
//    the AppImage. The Windows-only parts (toast buttons, taskbar list, Explorer menu) are skipped there.
//  - Since 1.4.0 (2026-12-11): a paired phone the person here allowed can work the mouse, keyboard, sound and power
//    (pcinput.js, asked for by the page's pcremote.js through OmniBeamApp.pc).
//  - Since 1.7.0 (2026-12-12): with no internet on the Wi-Fi it becomes the meeting point for the devices on it
//    (lan.js), runs the person's own commands when a paired phone they allowed asks (only commands added here, each
//    confirmed in this app's own window), sends the Wake-on-LAN packet that wakes a sleeping paired computer, tells
//    its own network card's address for that, and shares a chosen screen (a second, virtual one) to a tablet.
//  - Since 1.8.0 (2026-12-13): prints what a paired phone sends to print (the page's print.js, omnibeam-print).
//  - Since 1.9.0 (2026-12-13): a paired phone can be a game controller (pcinput.js holds keys down: kd/ku/kr).
//  - Since 1.11.0 (2026-12-22): works with the LocalSend app on the same Wi-Fi (localsend.js), when turned on in the
//    page (⋯ menu, LocalSend devices): shows up in LocalSend, asks here before files come, sends files to it.
//  - Since 1.12.0 (2027-01-02): a drop bubble (bubble.html, tray "Drop bubble"): files dropped on it go to the phone;
//    "Send with OmniBeam" in Linux file managers (fileMenus: Nautilus, Caja, Dolphin, Nemo), Open With on Mac and in
//    the Store app (appx-extensions.xml); saved files get the photo's own date ('omnibeam-dated'); 'omnibeam-copy'.
//  - Since 1.6.0 (2026-12-11) it is built for Mac too (a .dmg for Apple silicon and Intel, see package.json "mac"):
//    menu bar icon, start at log in, Edit menu (so Cmd+C / Cmd+V work in the page), received files in
//    Downloads/OmniBeam. It isn't signed with an Apple Developer ID (only ad hoc), so macOS asks once (Privacy &
//    Security, Open Anyway) and it can't update itself: it tells about a new version and opens its download instead.
// The page knows it runs here from "OmniBeamApp/" in the user agent and window.OmniBeamApp (preload.js).
const { app, BrowserWindow, Tray, Menu, Notification, shell, session, nativeImage, ipcMain, powerMonitor, desktopCapturer, dialog, globalShortcut, clipboard, screen, net } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const pcInput = require('./pcinput');
const lan = require('./lan');
const localsend = require('./localsend');
const { spawn } = require('child_process');
const dgram = require('dgram');

const SITE = 'https://omnibeam.site';
const START = SITE + '/';
const ICON = path.join(__dirname, 'build', 'icon.png');
// From the Microsoft Store, Windows updates it and starts it at sign-in (with no --hidden: so hidden just after start-up)
const STORE = !!process.windowsStore;
const MAC = process.platform === 'darwin';
// A Mac login item gets no --hidden: macOS says it was opened at log in instead
const openedAtLogin = () => { try { return MAC && !!app.getLoginItemSettings().wasOpenedAtLogin; } catch { return false; } };
const HIDDEN = process.argv.includes('--hidden') || openedAtLogin() || (STORE && os.uptime() < 300 && !process.argv.some((a) => a.startsWith('--') || a.startsWith('omnibeam:')));
const PROTOCOL = 'omnibeam';
// Notification buttons come back as omnibeam://notif/… addresses (Windows starts OmniBeam with them): only the ones
// made by this run, with this key, are acted on
const KEY = crypto.randomBytes(12).toString('hex');

const LINUX = process.platform === 'linux';
const OS_NAME = LINUX ? 'Linux' : MAC ? 'Mac' : 'Windows';
let win = null;
let tray = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Started again: from a notification button, the taskbar list, File Explorer, a file dropped on the icon…
  app.on('second-instance', (e, argv) => { if (!handleArgs(argv)) show(); });
  // Mac: the Dock icon clicked, files dropped on it, an omnibeam:// address
  app.on('activate', () => show());
  app.on('open-file', (e, file) => { e.preventDefault(); app.isReady() ? sendPaths([file]) : app.whenReady().then(() => sendPaths([file])); });
  app.on('open-url', (e, url) => { e.preventDefault(); app.whenReady().then(() => handleArgs(['', url])); });
  app.whenReady().then(start);
}
if (process.platform === 'win32') app.setAppUserModelId('site.omnibeam.desktop');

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
  if (MAC) macMenu();
  permissions();
  downloads();
  makeWindow();
  makeTray();
  updates();
  ipcMain.on('omnibeam-show', (e) => { if (e.sender === win?.webContents) show(); });
  ipcMain.on('omnibeam-ready', (e) => { if (e.sender === win?.webContents) { pageReady = true; flushPage(); } });
  ipcMain.on('omnibeam-notify', (e, o) => { if (e.sender === win?.webContents && o && typeof o === 'object') toast(o); });
  ipcMain.on('omnibeam-progress', (e, v) => { if (e.sender === win?.webContents) progress(Number(v)); });
  // 2027-01-02: the date a file about to be saved should have (the photo's date taken, sent by the other device)
  ipcMain.on('omnibeam-dated', (e, name, ms) => { if (fromPage(e)) dated(name, ms); });
  // 2027-01-02: what arrived, straight onto the clipboard (Settings, Clipboard in the page), even in the background
  ipcMain.handle('omnibeam-copy', (e, o) => {
    if (!fromPage(e) || !o || typeof o !== 'object') return { ok: false };
    try {
      if (typeof o.text === 'string') { clipboard.writeText(o.text.slice(0, 200000)); return { ok: true }; }
      if (o.png instanceof Uint8Array && o.png.length < 30 * 1024 * 1024) {
        const img = nativeImage.createFromBuffer(Buffer.from(o.png));
        if (img.isEmpty()) return { ok: false };
        clipboard.writeImage(img);
        return { ok: true };
      }
    } catch {}
    return { ok: false };
  });
  // A paired phone works this computer (only from the app's own window showing omnibeam.site)
  ipcMain.handle('omnibeam-pc', (e, cmd) => (fromPage(e) ? pcCmd(cmd) : { ok: false }));
  // 2026-12-12: my own commands, waking a computer, the screens, no-internet Wi-Fi (all only from the app's own page)
  ipcMain.handle('omnibeam-cmds', (e, o) => (fromPage(e) ? commands(o || {}) : { ok: false }));
  ipcMain.handle('omnibeam-wake', (e, o) => (fromPage(e) ? wake(o || {}) : { ok: false }));
  ipcMain.handle('omnibeam-print', (e, o) => (fromPage(e) ? printJob(o || {}) : { ok: false }));
  ipcMain.handle('omnibeam-screens', (e, o) => (fromPage(e) ? screens(o || {}) : { ok: false }));
  ipcMain.handle('omnibeam-lan', (e, o) => (fromPage(e) ? lanCmd(o || {}) : { ok: false }));
  // 2026-12-15: which of the files about to arrive are already in Downloads\OmniBeam (same name and size)
  ipcMain.handle('omnibeam-have', (e, o) => (fromPage(e) ? haveFiles(o || {}) : { ok: false }));
  // 2026-12-22: LocalSend (status, on/off, send files chosen here)
  ipcMain.handle('omnibeam-ls', (e, o) => (fromPage(e) ? lsCmd(o || {}) : { ok: false }));
  if (settings().localsend === true) lsStart();
  ipcMain.on('omnibeam-lan-send', (e, s) => { if (fromPage(e)) lan.send(s); });
  ipcMain.on('omnibeam-lan-bin', (e, data) => { if (fromPage(e) && data instanceof Uint8Array) lan.sendBin(data); });
  protocolClient();
  jumpList();
  shortcuts(settings().shortcuts !== false);
  handleArgs(process.argv);
  // 2027-01-02: the drop bubble (tray menu), and "Send with OmniBeam" in Linux file managers' right-click menus
  ipcMain.on('omnibeam-bubble', (e, o) => { if (bubble && e.sender === bubble.webContents) bubbleMsg(o || {}); });
  if (settings().bubble === true) bubbleOn(true);
  if (LINUX && app.isPackaged) fileMenus(settings().fileMenu !== false);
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
  if (!MAC) win.removeMenu();
  const ua = win.webContents.getUserAgent().replace(/ Electron\/\S+/, '').replace(/ omnibeam-desktop\/\S+/, '');
  win.webContents.setUserAgent(`${ua} OmniBeamApp/${app.getVersion()} ${OS_NAME}`);
  win.loadURL(START);
  pageReady = false;
  win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) pageReady = false; });

  // Closing hides it: OmniBeam stays online in the tray
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    const s = settings();
    if (!s.toldTray) {
      s.toldTray = true;
      saveSettings(s);
      note('OmniBeam is still online', MAC ? 'It keeps running in the menu bar, so files can still arrive. Quit it from its menu bar icon.' : 'It keeps running next to the clock, so files can still arrive. Right-click the icon to quit.');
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
    // The page couldn't load (no internet): the other devices on this Wi-Fi can still meet here
    if (mainFrame) lan.serve().then(() => lan.release(10 * 60 * 1000)).catch(() => {});
    if (mainFrame) setTimeout(() => win && !win.isDestroyed() && win.loadURL(START), 30000);
  });
}

function show() {
  if (!win || win.isDestroyed()) makeWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// Mac: the app menu with Edit, so copy, paste, undo and select all work in the page (Windows and Linux need none)
function macMenu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu', submenu: [{ role: 'about' }, { type: 'separator' }, { role: 'hide' }, { role: 'hideOthers' }, { role: 'unhide' }, { type: 'separator' }, { label: 'Quit OmniBeam', accelerator: 'Cmd+Q', click: () => { quitting = true; app.quit(); } }] },
    { role: 'editMenu' },
    { role: 'viewMenu', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
    { role: 'windowMenu' },
  ]));
}

function makeTray() {
  const img = nativeImage.createFromPath(ICON).resize(MAC ? { width: 18, height: 18 } : { width: 32, height: 32 });
  tray = new Tray(img);
  tray.setToolTip('OmniBeam: online, ready to receive files');
  tray.on('click', show);
  tray.on('double-click', show);
  updateTrayMenu();
}

function updateTrayMenu() {
  const s = settings();
  const keys = s.shortcuts !== false && !MAC; // Macs have no PrtSc key
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open OmniBeam', click: show },
    { label: 'Open received files', click: () => { fs.mkdirSync(saveDir(), { recursive: true }); shell.openPath(saveDir()); } },
    { type: 'separator' },
    { label: 'Send files…', click: pickAndSend },
    { label: 'Send a screenshot' + (keys ? '\tCtrl+PrtSc' : ''), click: sendScreenshot },
    { label: 'Send what I copied' + (keys ? '\tCtrl+Shift+PrtSc' : ''), click: sendClipboard },
    MAC ? null : {
      label: 'Keyboard shortcuts', type: 'checkbox', checked: keys,
      click: (item) => { const n = settings(); n.shortcuts = item.checked; saveSettings(n); shortcuts(item.checked); updateTrayMenu(); },
    },
    {
      label: 'Drop bubble (drag files onto it)', type: 'checkbox', checked: s.bubble === true,
      click: (item) => { const n = settings(); n.bubble = item.checked; saveSettings(n); bubbleOn(item.checked); },
    },
    LINUX ? {
      label: 'Send with OmniBeam in the file manager', type: 'checkbox', checked: s.fileMenu !== false,
      click: (item) => { const n = settings(); n.fileMenu = item.checked; saveSettings(n); fileMenus(item.checked); },
    } : null,
    { type: 'separator' },
    STORE ? null : {
      label: `Start with ${LINUX || MAC ? 'my computer' : 'Windows'}`, type: 'checkbox', checked: !!s.startWithWindows,
      click: (item) => { const n = settings(); n.startWithWindows = item.checked; saveSettings(n); setLoginItem(item.checked); },
    },
    { label: 'Check for updates', click: () => checkUpdates(true) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Quit OmniBeam (go offline)', click: () => { quitting = true; app.quit(); } },
  ].filter(Boolean)));
}

function setLoginItem(on) {
  if (!app.isPackaged || STORE) return;
  if (LINUX) return linuxAutostart(on);
  if (MAC) return app.setLoginItemSettings({ openAtLogin: on });
  app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] });
}
// Linux has no login items in Electron: a .desktop file in ~/.config/autostart starts it at sign-in (the
// AppImage's own path, which $APPIMAGE gives; the .deb's /opt/OmniBeam/omnibeam otherwise)
function linuxAutostart(on) {
  const dir = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart');
  const file = path.join(dir, 'omnibeam.desktop');
  try {
    if (!on) return fs.rmSync(file, { force: true });
    const exe = process.env.APPIMAGE || process.execPath;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, ['[Desktop Entry]', 'Type=Application', 'Name=OmniBeam', 'Comment=Keeps this computer online to receive files',
      `Exec="${exe.replace(/"/g, '\\"')}" --hidden`, 'Icon=omnibeam', 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n'));
  } catch {}
}

// ---------- Camera, microphone, notifications, clipboard, screen sharing: for omnibeam.site only ----------
function permissions() {
  const allowed = new Set(['media', 'notifications', 'clipboard-read', 'clipboard-sanitized-write', 'geolocation', 'fullscreen', 'display-capture', 'idle-detection', 'window-management']);
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, details) => cb(allowed.has(perm) && isSite(details.requestingUrl || wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && (origin === SITE || isSite(origin)));
  // Share my screen: the whole main screen (with its sound where Windows allows)
  session.defaultSession.setDisplayMediaRequestHandler((req, cb) => {
    // A screen picked for a tablet (second screen, 2026-12-12): that one, without the sound
    const want = pickedScreen;
    pickedScreen = '';
    desktopCapturer.getSources({ types: ['screen'] }).then((sources) => {
      const picked = want && sources.find((x) => x.display_id === want);
      cb(picked ? { video: picked } : sources[0] ? { video: sources[0], audio: 'loopback' } : {});
    }).catch(() => cb({}));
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
// Files about to arrive that this computer already saved: { files: [{ name, size }] } -> { ok, have: [indexes] }.
// Only single files (a name with no folder in it), looked up by the name they are saved under; nothing is read.
function haveFiles(o) {
  const dir = saveDir();
  const have = [];
  (Array.isArray(o.files) ? o.files : []).slice(0, 5000).forEach((f, i) => {
    const name = String((f && f.name) || '');
    const size = Number(f && f.size);
    if (!name || name.includes('/') || !(size > 0)) return;
    const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(-180);
    const p = path.join(dir, clean);
    if (path.dirname(p) !== dir) return;
    try { const st = fs.statSync(p); if (st.isFile() && st.size === size) have.push(i); } catch {}
  });
  return { ok: true, have };
}
// Saved files keep their own date (2027-01-02): a photo from a phone shows the day it was taken in File Explorer,
// Finder and the file managers, not the day it was sent. The page tells it just before the download starts.
const dates = new Map();
function dated(name, ms) {
  const n = Math.floor(Number(ms));
  if (typeof name !== 'string' || !name || !(n > 315532800000 && n < Date.now() + 864e5)) return;
  dates.set(name, { ms: n, at: Date.now() });
  for (const [k, v] of dates) if (Date.now() - v.at > 10 * 60 * 1000) dates.delete(k);
}
function downloads() {
  session.defaultSession.on('will-download', (e, item) => {
    const dir = saveDir();
    fs.mkdirSync(dir, { recursive: true });
    const file = freeName(dir, item.getFilename());
    const when = dates.get(item.getFilename());
    if (when) dates.delete(item.getFilename());
    item.setSavePath(file);
    item.once('done', (ev, state) => {
      if (state === 'completed' && when) { try { fs.utimesSync(file, new Date(), new Date(when.ms)); } catch {} }
      if (state === 'completed') note(`Saved to ${path.join('Downloads', 'OmniBeam')}`, path.basename(file), () => shell.showItemInFolder(file));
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
  if (!app.isPackaged || STORE) return;
  // Mac: an app without an Apple Developer ID can't replace itself, so it only says when there is a new one
  if (MAC) { macUpdateCheck(false); setInterval(() => macUpdateCheck(false), 12 * 3600 * 1000); return; }
  // On Linux only the AppImage updates itself; a .deb is updated by downloading the new one
  if (LINUX && !process.env.APPIMAGE) return;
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
// The newest version is in /download/version.json (the apps-latest release); a new one opens its .dmg download
let macToldVersion = '';
async function macUpdateCheck(byHand) {
  try {
    const r = await net.fetch(SITE + '/download/version.json', { cache: 'no-store' });
    const v = String((await r.json()).version || '');
    const newer = v && v.localeCompare(app.getVersion(), undefined, { numeric: true }) > 0;
    if (newer && (byHand || macToldVersion !== v)) {
      macToldVersion = v;
      note(`OmniBeam ${v} is ready`, 'Click to download it, then drag it to Applications to replace this one.', () => shell.openExternal(SITE + '/download/mac'));
    } else if (byHand) dialog.showMessageBox({ message: `OmniBeam ${app.getVersion()} is the newest version.` });
  } catch {
    if (byHand) dialog.showMessageBox({ message: 'Could not check for updates. Try again later.' });
  }
}
function checkUpdates(byHand) {
  if (MAC && app.isPackaged) return macUpdateCheck(byHand);
  if (!updater) {
    if (byHand && LINUX && app.isPackaged) {
      dialog.showMessageBox({ message: `OmniBeam ${app.getVersion()}`, detail: 'This .deb doesn\'t update itself. The newest one is on omnibeam.site: Settings, Apps.', buttons: ['Download the newest', 'Close'] })
        .then((r) => { if (r.response === 0) shell.openExternal(SITE + '/download/linux-deb'); });
    } else if (byHand) dialog.showMessageBox({ message: `OmniBeam ${app.getVersion()}`, detail: 'Updates are checked in the installed app.' });
    return;
  }
  updater.checkForUpdates().then((r) => {
    if (!byHand) return;
    const newer = r?.updateInfo?.version && r.updateInfo.version !== app.getVersion();
    dialog.showMessageBox({ message: newer ? `Downloading OmniBeam ${r.updateInfo.version}…` : `OmniBeam ${app.getVersion()} is the newest version.` });
  }).catch(() => { if (byHand) dialog.showMessageBox({ message: 'Could not check for updates. Try again later.' }); });
}

// ---------- What the page is told (preload.js): once app.js listens, so nothing is lost while it loads ----------
let pageReady = false;
const forPage = [];
function toPage(channel, ...args) {
  if (pageReady && win && !win.isDestroyed()) win.webContents.send(channel, ...args);
  else if (forPage.length < 20) forPage.push([channel, args]);
}
function flushPage() {
  while (forPage.length && pageReady && win && !win.isDestroyed()) {
    const [channel, args] = forPage.shift();
    win.webContents.send(channel, ...args);
  }
}

// ---------- Notifications with buttons (app.js notify -> OmniBeamApp.notify) ----------
// A Windows notification whose buttons open omnibeam://notif/?k=<KEY>&id=<n>&act=<button>: Windows starts OmniBeam
// with it, the running one gets it (second-instance) and the page does it (AppBridge.act). Reply opens the chat with
// the typing box ready (Windows passes no typed text to an app like this one).
const notes = new Map(); // id -> the notification's data ({ chat, url, link })
const shownNotes = []; // kept, so they aren't taken away when nothing refers to them
let noteSeq = 0;
const esc = (v) => String(v ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
function toast(o) {
  if (!Notification.isSupported()) return;
  const id = ++noteSeq;
  notes.set(id, o.data && typeof o.data === 'object' ? o.data : null);
  if (notes.size > 100) notes.delete(notes.keys().next().value);
  const title = String(o.title || 'OmniBeam').slice(0, 200);
  const body = String(o.body || '').slice(0, 400);
  let n;
  if (process.platform === 'win32') {
    const url = (act) => `${PROTOCOL}://notif/?k=${KEY}&id=${id}&act=${encodeURIComponent(act)}`;
    const buttons = (Array.isArray(o.actions) ? o.actions : []).slice(0, 3)
      .map((a) => `<action content="${esc(String(a?.title || a?.action || '').slice(0, 40))}" activationType="protocol" arguments="${esc(url(String(a?.action || '')))}"/>`).join('');
    const xml = `<toast activationType="protocol" launch="${esc(url(''))}"${o.sticky && buttons ? ' scenario="reminder"' : ''}>`
      + `<visual><binding template="ToastGeneric"><text>${esc(title)}</text><text>${esc(body)}</text></binding></visual>`
      + (buttons ? `<actions>${buttons}</actions>` : '') + (o.silent ? '<audio silent="true"/>' : '') + '</toast>';
    n = new Notification({ toastXml: xml });
  } else {
    n = new Notification({ title, body, icon: ICON, silent: !!o.silent });
    n.on('click', () => notifAct(id, ''));
  }
  shownNotes.push(n);
  if (shownNotes.length > 20) shownNotes.shift();
  n.show();
}
function notifAct(id, act) {
  if (!notes.has(id)) return show();
  const data = notes.get(id);
  if (act !== 'reply') notes.delete(id);
  toPage('omnibeam-notif', { act, data, text: '' });
  if (act !== 'stop' && act !== 'save') show();
}
function protocolClient() {
  if (STORE) return; // declared in the Store package
  if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOL);
  else app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [path.resolve(process.argv[1] || '.')]);
}

// ---------- Started with something to do (argv) ----------
// --send (pick files), --screenshot, --clipboard, --qr, --ring (the taskbar list), --send-files <paths> (File
// Explorer, Send to), plain file paths (files dropped on the desktop icon), omnibeam://notif/… (a notification).
// True when there was something.
function handleArgs(argv) {
  const args = (argv || []).slice(app.isPackaged ? 1 : 2).filter((a) => a && !/^--(?!send|screenshot|clipboard|qr|ring)/.test(a));
  let did = false;
  const files = [];
  for (const a of args) {
    if (a.startsWith(PROTOCOL + ':')) {
      did = true;
      try {
        const u = new URL(a);
        if (u.hostname === 'notif' && u.searchParams.get('k') === KEY) notifAct(Number(u.searchParams.get('id')), u.searchParams.get('act') || '');
        else show();
      } catch { show(); }
    } else if (a === '--send') { did = true; pickAndSend(); }
    else if (a === '--screenshot') { did = true; sendScreenshot(); }
    else if (a === '--clipboard') { did = true; sendClipboard(); }
    else if (a === '--qr' || a === '--ring') { did = true; show(); toPage('omnibeam-action', a.slice(2)); }
    else if (a === '--send-files') did = true;
    else if (!a.startsWith('--') && path.isAbsolute(a)) files.push(a);
  }
  if (files.length) { did = true; sendPaths(files); }
  return did;
}

// ---------- Files to send: to the page, which sends them to the next device tapped ----------
const MAX_SEND = 500 * 1024 * 1024;
const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', bmp: 'image/bmp', svg: 'image/svg+xml', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', flac: 'audio/flac', pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', html: 'text/html', json: 'application/json', zip: 'application/zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', apk: 'application/vnd.android.package-archive' };
const typeOf = (name) => TYPES[path.extname(name).slice(1).toLowerCase()] || '';
// File Explorer starts OmniBeam once for each selected file: those arriving together go together
let gathered = [];
let gatherTimer = null;
function sendPaths(paths) {
  gathered.push(...paths);
  clearTimeout(gatherTimer);
  gatherTimer = setTimeout(() => { const all = [...new Set(gathered)]; gathered = []; readAndSend(all); }, 700);
}
async function readAndSend(paths) {
  const list = [];
  let total = 0;
  let skipped = 0;
  for (const p of paths) {
    try {
      const st = await fs.promises.stat(p);
      if (!st.isFile()) { skipped++; continue; }
      if (total + st.size > MAX_SEND) { skipped++; continue; }
      total += st.size;
      list.push({ name: path.basename(p), type: typeOf(p), data: new Uint8Array(await fs.promises.readFile(p)) });
    } catch { skipped++; }
  }
  if (skipped) note('Some were not added', 'Folders and more than 500 MB at once: drop them into the OmniBeam window instead.');
  if (!list.length) return show();
  show();
  toPage('omnibeam-files', list, '', '');
}
function pickAndSend() {
  show();
  dialog.showOpenDialog(win, { title: 'Send with OmniBeam', properties: ['openFile', 'multiSelections'] })
    .then((r) => { if (!r.canceled && r.filePaths.length) readAndSend(r.filePaths); }).catch(() => {});
}
const stamp = () => { const d = new Date(); const z = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`; };
// The screen the mouse is on, at its full size
async function sendScreenshot() {
  try {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((x) => x.display_id === String(d.id)) || sources[0];
    if (!src || src.thumbnail.isEmpty()) return note('Could not take a screenshot', 'Try again, or use Snipping Tool and then Send what I copied.');
    show();
    toPage('omnibeam-files', [{ name: `Screenshot ${stamp()}.png`, type: 'image/png', data: new Uint8Array(src.thumbnail.toPNG()) }], '', '');
  } catch {
    note('Could not take a screenshot', 'Try again, or use Snipping Tool and then Send what I copied.');
  }
}
// A copied picture, a copied file (File Explorer, Ctrl+C) or copied text
function sendClipboard() {
  const img = clipboard.readImage();
  if (!img.isEmpty()) {
    show();
    return toPage('omnibeam-files', [{ name: `Copied picture ${stamp()}.png`, type: 'image/png', data: new Uint8Array(img.toPNG()) }], '', '');
  }
  if (MAC) {
    try {
      const url = clipboard.read('public.file-url');
      if (url && url.startsWith('file://')) { const file = decodeURIComponent(new URL(url).pathname); if (fs.existsSync(file)) return readAndSend([file]); }
    } catch {}
  }
  if (process.platform === 'win32') {
    try {
      const file = clipboard.readBuffer('FileNameW').toString('ucs2').replace(/\0.*$/s, '');
      if (file && fs.existsSync(file)) return readAndSend([file]);
    } catch {}
  }
  const text = clipboard.readText();
  if (text.trim()) { show(); return toPage('omnibeam-files', [], text, ''); }
  note('Nothing copied', 'Copy a picture, a file or some text first, then try again.');
}

// ---------- Drop bubble (2027-01-02, tray menu: Drop bubble) ----------
// A small round OmniBeam button that stays on top of the other windows, on any screen. Files, a picture or text
// dropped on it open OmniBeam ready to send them to the device tapped (like files dropped on the window). Drag it to
// move it (the place is kept), click it to open OmniBeam, right-click it to hide it.
let bubble = null;
const BUBBLE = 64;
function bubbleOn(on) {
  if (!on) {
    if (bubble && !bubble.isDestroyed()) bubble.destroy();
    bubble = null;
    return;
  }
  if (bubble && !bubble.isDestroyed()) return bubble.showInactive();
  const s = settings();
  const area = screen.getDisplayNearestPoint({ x: Number(s.bubbleX) || 0, y: Number(s.bubbleY) || 0 }).workArea;
  const fits = Number.isFinite(s.bubbleX) && Number.isFinite(s.bubbleY);
  const x = fits ? Math.min(Math.max(s.bubbleX, area.x), area.x + area.width - BUBBLE) : area.x + area.width - BUBBLE - 24;
  const y = fits ? Math.min(Math.max(s.bubbleY, area.y), area.y + area.height - BUBBLE) : area.y + Math.round(area.height * 0.62);
  bubble = new BrowserWindow({
    width: BUBBLE, height: BUBBLE, x, y, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false, show: false, title: 'OmniBeam drop bubble',
    backgroundColor: '#00000000', icon: ICON,
    webPreferences: { preload: path.join(__dirname, 'bubble-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  bubble.setAlwaysOnTop(true, 'floating');
  try { bubble.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch {}
  bubble.setMenu(null);
  bubble.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  bubble.webContents.on('will-navigate', (e) => e.preventDefault());
  bubble.loadFile(path.join(__dirname, 'bubble.html'));
  bubble.once('ready-to-show', () => bubble && bubble.showInactive());
  bubble.on('closed', () => { bubble = null; });
}
function bubbleMsg(o) {
  if (o.a === 'open') return show();
  if (o.a === 'move') return bubble.setPosition(Math.round(Number(o.x) || 0), Math.round(Number(o.y) || 0));
  if (o.a === 'moved') { const [x, y] = bubble.getPosition(); const n = settings(); n.bubbleX = x; n.bubbleY = y; return saveSettings(n); }
  if (o.a === 'menu') {
    return Menu.buildFromTemplate([
      { label: 'Open OmniBeam', click: show },
      { label: 'Send files…', click: pickAndSend },
      { type: 'separator' },
      { label: 'Hide the bubble', click: () => { const n = settings(); n.bubble = false; saveSettings(n); bubbleOn(false); updateTrayMenu(); } },
    ]).popup({ window: bubble });
  }
  if (o.a === 'text' && typeof o.text === 'string' && o.text.trim()) { show(); return toPage('omnibeam-files', [], o.text.slice(0, 100000), ''); }
  if (o.a === 'drop') {
    const paths = (Array.isArray(o.paths) ? o.paths : []).filter((p) => typeof p === 'string' && path.isAbsolute(p)).slice(0, 500);
    const data = (Array.isArray(o.data) ? o.data : []).filter((d) => d && d.data instanceof Uint8Array).slice(0, 20)
      .map((d) => ({ name: path.basename(String(d.name || 'file')) || 'file', type: String(d.type || ''), data: d.data }));
    if (paths.length) return sendPaths(paths);
    if (data.length) { show(); return toPage('omnibeam-files', data, '', ''); }
  }
}

// ---------- Linux file managers: "Send with OmniBeam" when right-clicking files (2027-01-02) ----------
// Written in the person's own folders (so they work for the AppImage as well as the .deb), and written again at each
// start (an AppImage can move): Files/Nautilus and Caja (Scripts), Dolphin (a service menu), Nemo (an action).
// Each starts OmniBeam with --send-files and the files, like File Explorer on Windows (build/installer.nsh).
function fileMenus(on) {
  const home = os.homedir();
  const data = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const exe = (process.env.APPIMAGE || process.execPath).replace(/(["\\`$])/g, '\\$1');
  const icon = path.join(data, 'icons', 'omnibeam-send.png');
  const script = ['#!/bin/sh', '# Send with OmniBeam: made by the OmniBeam app (turn it off in its tray menu)',
    'P="${NAUTILUS_SCRIPT_SELECTED_FILE_PATHS}${CAJA_SCRIPT_SELECTED_FILE_PATHS}"',
    'if [ -n "$P" ]; then', "  IFS='", "'", '  set -f', '  set -- $P', 'fi',
    'for f do case "$f" in /*) set -- "$@" "$f";; *) set -- "$@" "$PWD/$f";; esac; shift; done',
    `exec "${exe}" --send-files "$@"`, ''].join('\n');
  const service = ['[Desktop Entry]', 'Type=Service', 'MimeType=all/allfiles;application/octet-stream;', 'X-KDE-ServiceTypes=KonqPopupMenu/Plugin',
    'Actions=omnibeamSend', 'X-KDE-Priority=TopLevel', '', '[Desktop Action omnibeamSend]', 'Name=Send with OmniBeam', `Icon=${icon}`,
    `Exec="${exe}" --send-files %F`, ''].join('\n');
  const nemo = ['[Nemo Action]', 'Name=Send with OmniBeam', 'Comment=Send these files to another device with OmniBeam', `Exec="${exe}" --send-files %F`,
    'Icon-Name=document-send', 'Selection=notnone', 'Extensions=nodirs;', ''].join('\n');
  const files = [
    [path.join(data, 'nautilus', 'scripts', 'Send with OmniBeam'), script, 0o755],
    [path.join(home, '.config', 'caja', 'scripts', 'Send with OmniBeam'), script, 0o755],
    [path.join(data, 'kio', 'servicemenus', 'omnibeam-send.desktop'), service, 0o755],
    [path.join(data, 'kservices5', 'ServiceMenus', 'omnibeam-send.desktop'), service, 0o644],
    [path.join(data, 'nemo', 'actions', 'omnibeam-send.nemo_action'), nemo, 0o644],
  ];
  for (const [file, text, mode] of files) {
    try {
      if (!on) { fs.rmSync(file, { force: true }); continue; }
      // Only where that file manager's folder is, or could be (its parent exists)
      if (!fs.existsSync(path.dirname(path.dirname(file)))) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, { mode });
      fs.chmodSync(file, mode);
    } catch {}
  }
  try {
    if (on) { fs.mkdirSync(path.dirname(icon), { recursive: true }); fs.writeFileSync(icon, fs.readFileSync(ICON)); } else fs.rmSync(icon, { force: true });
  } catch {}
}

// ---------- Keyboard shortcuts (tray menu: Keyboard shortcuts) ----------
function shortcuts(on) {
  globalShortcut.unregisterAll();
  if (!on || MAC) return;
  // Another app may have them already: then they're only in the tray menu and the taskbar list
  try { globalShortcut.register('Control+PrintScreen', sendScreenshot); } catch {}
  try { globalShortcut.register('Control+Shift+PrintScreen', sendClipboard); } catch {}
}

// ---------- The taskbar button: right-click list, and progress while files go or arrive ----------
function jumpList() {
  if (process.platform !== 'win32') return;
  const task = (args, title, description) => ({ program: process.execPath, arguments: app.isPackaged ? args : `"${path.resolve(process.argv[1] || '.')}" ${args}`, iconPath: process.execPath, iconIndex: 0, title, description });
  try {
    app.setUserTasks([
      task('--send', 'Send files', 'Choose files, then tap the device to send them to'),
      task('--screenshot', 'Send a screenshot', 'A picture of your screen, to the device you tap'),
      task('--clipboard', 'Send what I copied', 'The picture, file or text you copied'),
      task('--qr', 'Scan a QR code', 'With this PC\'s camera'),
      task('--ring', 'Ring a device', 'Find your phone: it rings, even on silent'),
    ]);
  } catch {}
}
let lastProgress = -1;
function progress(v) {
  if (!win || win.isDestroyed() || !Number.isFinite(v)) return;
  v = v < 0 ? -1 : Math.min(1, v);
  if (v === lastProgress) return;
  lastProgress = v;
  win.setProgressBar(v);
  tray?.setToolTip(v < 0 ? 'OmniBeam: online, ready to receive files' : `OmniBeam: ${Math.floor(v * 100)}%`);
}

app.on('will-quit', () => { globalShortcut.unregisterAll(); pcInput.stop(); });
app.on('before-quit', () => { quitting = true; });
// The tray keeps it running with no window
app.on('window-all-closed', (e) => e.preventDefault());

// ---------- 2026-12-12 ----------
const fromPage = (e) => e.sender === win?.webContents && isSite(e.senderFrame?.url || '');

// A paired phone's command (pcinput.js), and the second screen's taps: a place on one screen, as fractions of it
function pcCmd(cmd) {
  if (cmd && cmd.a === 'abs') {
    const d = screen.getAllDisplays().find((x) => String(x.id) === String(cmd.d)) || screen.getPrimaryDisplay();
    const fx = Math.max(0, Math.min(1, Number(cmd.fx) || 0));
    const fy = Math.max(0, Math.min(1, Number(cmd.fy) || 0));
    let pt = { x: Math.round(d.bounds.x + fx * (d.bounds.width - 1)), y: Math.round(d.bounds.y + fy * (d.bounds.height - 1)) };
    // Windows moves the pointer in real pixels; Electron counts in scaled ones
    if (process.platform === 'win32') { try { pt = screen.dipToScreenPoint(pt); } catch {} }
    return pcInput.pc({ a: 'abs', x: pt.x, y: pt.y });
  }
  return pcInput.pc(cmd);
}

// My own commands: added only here (the page asks, this app's own window asks the person to confirm), run when a
// paired phone the person allowed taps one. The phone only ever sees the names.
const cmdList = () => (Array.isArray(settings().commands) ? settings().commands : []).filter((c) => c && typeof c.id === 'string' && typeof c.name === 'string' && typeof c.cmd === 'string');
async function commands(o) {
  const list = cmdList();
  if (o.a === 'list') return { ok: true, list: list.map((c) => ({ id: c.id, name: c.name, cmd: c.cmd })) };
  if (o.a === 'add') {
    const name = String(o.name || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 40);
    const cmd = String(o.cmd || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 1000);
    if (!name || !cmd || list.length >= 30) return { ok: false, why: list.length >= 30 ? 'full' : 'empty' };
    if (win && !win.isVisible()) show();
    const r = await dialog.showMessageBox(win, {
      type: 'question', buttons: ['Add', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true, title: 'OmniBeam',
      message: `Add the command "${name}"?`,
      detail: `A paired phone you allowed to control this computer can then run this, as you, whenever both are on:\n\n${cmd}\n\nOnly add commands you understand.`,
    });
    if (r.response !== 0) return { ok: false, why: 'cancel' };
    const s = settings();
    s.commands = [...list, { id: crypto.randomBytes(6).toString('hex'), name, cmd }];
    saveSettings(s);
    return { ok: true };
  }
  if (o.a === 'remove') {
    const s = settings();
    s.commands = list.filter((c) => c.id !== o.id);
    saveSettings(s);
    return { ok: true };
  }
  if (o.a === 'run') {
    const c = list.find((x) => x.id === o.id);
    if (!c) return { ok: false, why: 'gone' };
    try {
      const child = spawn(c.cmd, { shell: true, detached: true, stdio: 'ignore', windowsHide: true, cwd: os.homedir() });
      child.on('error', () => {});
      child.unref();
      return { ok: true, name: c.name };
    } catch { return { ok: false, why: 'run' }; }
  }
  return { ok: false };
}

// Wake-on-LAN: this computer's network cards (their address wakes it), or the "magic packet" sent to wake another
const MAC_RE = /^[0-9a-f]{2}(:[0-9a-f]{2}){5}$/;
function wakeInfo() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.internal || (a.family !== 'IPv4' && a.family !== 4) || !MAC_RE.test(a.mac) || a.mac === '00:00:00:00:00:00') continue;
      // Not the virtual cards of VPNs and virtual machines
      if (/vmware|virtualbox|vbox|hyper-v|vethernet|docker|tap|tun|wsl|loopback|bluetooth/i.test(name)) continue;
      out.push({ mac: a.mac, ip: a.address, mask: a.netmask });
    }
  }
  return out.slice(0, 4);
}
function wake(o) {
  if (o.a === 'info') return { ok: true, cards: wakeInfo() };
  if (o.a !== 'send') return { ok: false };
  const cards = (Array.isArray(o.cards) ? o.cards : []).filter((c) => c && MAC_RE.test(String(c.mac || '').toLowerCase())).slice(0, 4);
  if (!cards.length) return { ok: false };
  return new Promise((resolve) => {
    const sock = dgram.createSocket('udp4');
    sock.on('error', () => { try { sock.close(); } catch {} resolve({ ok: false }); });
    sock.bind(() => {
      try { sock.setBroadcast(true); } catch {}
      const targets = new Set(['255.255.255.255']);
      // Its own network's broadcast address too (some routers pass only that one)
      for (const c of cards) {
        const ip = String(c.ip || '').split('.').map(Number);
        const mask = String(c.mask || '').split('.').map(Number);
        if (ip.length === 4 && mask.length === 4 && ip.every((b) => b >= 0 && b < 256) && mask.every((b) => b >= 0 && b < 256)) targets.add(ip.map((b, i) => (b | (~mask[i] & 255))).join('.'));
      }
      let left = 0;
      for (const c of cards) {
        const mac = Buffer.from(c.mac.toLowerCase().split(':').map((h) => parseInt(h, 16)));
        const pkt = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(mac)]);
        for (const t of targets) for (const p of [9, 7]) { left++; sock.send(pkt, p, t, () => { if (--left === 0) { try { sock.close(); } catch {} resolve({ ok: true }); } }); }
      }
    });
  });
}

// 2026-12-13 (1.8.0): print what a paired phone sent (the page's print.js). { a: 'printers' } lists the printers;
// { name, pages: [image data URLs, made from a PDF by the page], text, printer, copies, silent } prints them in a hidden
// window with Electron's own printing. Only pictures and plain text are put in that window: nothing in it can run.
function printHtml(o) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const pages = (Array.isArray(o.pages) ? o.pages : []).filter((d) => typeof d === 'string' && /^data:image\/(jpeg|png|webp|gif|bmp|avif);base64,[A-Za-z0-9+/=]+$/.test(d)).slice(0, 60);
  const body = pages.length
    ? pages.map((d) => `<div class="pg"><img src="${d}"></div>`).join('')
    : `<pre>${esc(String(o.text || '').slice(0, 2000000))}</pre>`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><title>${esc(String(o.name || 'OmniBeam').slice(0, 200))}</title>
<style>@page { margin: 10mm; } html, body { margin: 0; } .pg { page-break-after: always; break-after: page; display: flex; align-items: center; justify-content: center; height: 100vh; }
.pg:last-child { page-break-after: auto; break-after: auto; } img { max-width: 100%; max-height: 100%; object-fit: contain; } pre { white-space: pre-wrap; font: 11pt/1.4 Consolas, Menlo, monospace; overflow-wrap: anywhere; }</style></head><body>${body}</body></html>`;
}
async function printJob(o) {
  if (o.a === 'printers') {
    const list = win ? await win.webContents.getPrintersAsync().catch(() => []) : [];
    return { ok: true, list: list.map((p) => ({ name: String(p.name), label: String(p.displayName || p.name).slice(0, 80), default: !!p.isDefault })) };
  }
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false } });
  try {
    await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(printHtml(o)));
    const opts = { silent: !!o.silent, printBackground: true, copies: Math.min(20, Math.max(1, Number(o.copies) || 1)) };
    if (o.printer) opts.deviceName = String(o.printer).slice(0, 200);
    return await new Promise((resolve) => w.webContents.print(opts, (ok, why) => resolve({ ok: !!ok, why: ok ? '' : String(why || '') })));
  } catch (err) {
    return { ok: false, why: String(err && err.message || err) };
  } finally {
    setTimeout(() => { try { w.destroy(); } catch {} }, 1000);
  }
}

// The screens of this computer, and which one the next screen share takes (a tablet as a second screen)
let pickedScreen = '';
function screens(o) {
  if (o.a === 'list') {
    const primary = screen.getPrimaryDisplay().id;
    return { ok: true, list: screen.getAllDisplays().map((d, i) => ({ id: String(d.id), n: i + 1, w: d.size.width, h: d.size.height, primary: d.id === primary, label: String(d.label || '').slice(0, 60), internal: !!d.internal })) };
  }
  if (o.a === 'pick') { pickedScreen = String(o.id || ''); return { ok: true }; }
  return { ok: false };
}

// No internet on this Wi-Fi: the page meets the other devices through a hub here or on another computer (lan.js)
function lanCmd(o) {
  const toPage = (m) => { if (win && !win.isDestroyed()) win.webContents.send('omnibeam-lan', m); };
  if (o.a === 'hubs') return lan.serve().then(() => ({ ok: true, n: lan.hubCount() }));
  if (o.a === 'open') return lan.open(toPage);
  if (o.a === 'close') { lan.close(); lan.release(); return { ok: true }; }
  return { ok: false };
}
app.on('before-quit', () => lan.stop());

// ---------- LocalSend (2026-12-22, localsend.js) ----------
let ls = null;
const lsSize = (n) => (n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
function lsStart() {
  ls ||= localsend.create({
    alias: () => `OmniBeam (${os.hostname().replace(/\.local$/, '').slice(0, 30)})`,
    deviceModel: OS_NAME,
    saveDir,
    // Before any file comes: asked in this app's own window
    ask: async (from, files) => {
      if (win && !win.isVisible()) show();
      const total = files.reduce((s, f) => s + f.size, 0);
      const names = files.slice(0, 8).map((f) => `• ${f.name} (${lsSize(f.size)})`).join('\n') + (files.length > 8 ? `\n… +${files.length - 8}` : '');
      const r = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Accept', 'Decline'], defaultId: 0, cancelId: 1, noLink: true, title: 'OmniBeam · LocalSend',
        message: `${from.alias} (LocalSend) wants to send you ${files.length} ${files.length === 1 ? 'file' : 'files'} (${lsSize(total)})`,
        detail: `${names}\n\nThey go to ${path.join('Downloads', 'OmniBeam')}.`,
      });
      return r.response === 0;
    },
    done: (from, paths) => {
      if (!paths.length) return note('LocalSend', `${from.alias} stopped sending`);
      note(`Received ${paths.length} ${paths.length === 1 ? 'file' : 'files'} from ${from.alias}`, paths.map((p) => path.basename(p)).slice(0, 3).join(', '), () => shell.showItemInFolder(paths[0]));
    },
  });
  return ls.start();
}
async function lsCmd(o) {
  if (o.a === 'status') return ls ? ls.status() : { on: false, devices: [] };
  if (o.a === 'set') {
    const s = settings();
    s.localsend = !!o.on;
    saveSettings(s);
    if (o.on) return lsStart();
    return ls ? ls.stop() : { on: false, devices: [] };
  }
  if (o.a === 'send') {
    if (!ls?.on) return { ok: false, why: 'off' };
    const r = await dialog.showOpenDialog(win, { title: 'Send to LocalSend', properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, why: 'none' };
    progress(0);
    const out = await ls.send(String(o.fp || ''), r.filePaths, (v) => progress(v));
    progress(-1);
    return out;
  }
  return { ok: false };
}
