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
  // A paired phone works this computer (only from the app's own window showing omnibeam.site)
  ipcMain.handle('omnibeam-pc', (e, cmd) => (e.sender === win?.webContents && isSite(e.senderFrame?.url || '') ? pcInput.pc(cmd) : { ok: false }));
  protocolClient();
  jumpList();
  shortcuts(settings().shortcuts !== false);
  handleArgs(process.argv);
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
