// OmniBeam for Windows: what the page (omnibeam.site) may ask of the app. app.js looks for window.OmniBeamApp
// (IN_APP, and AppBridge since 2026-12-04, the same calls as the Android app's omnibeam-app.js).
const { contextBridge, ipcRenderer } = require('electron');

const listeners = {};
// app.js listens: main.js hands over what waited while the page loaded
const ready = () => ipcRenderer.send('omnibeam-ready');
ipcRenderer.on('omnibeam-notif', (e, m) => listeners.notif?.(m));
ipcRenderer.on('omnibeam-action', (e, name) => listeners.action?.(name));
ipcRenderer.on('omnibeam-files', (e, list, text, to) => listeners.files?.(list, text, to));

contextBridge.exposeInMainWorld('OmniBeamApp', {
  platform: process.platform === 'linux' ? 'linux' : 'windows',
  // A notification was clicked: bring the window back from the tray
  show: () => ipcRenderer.send('omnibeam-show'),
  // A notification with buttons: { title, body, tag, data, silent, sticky, actions: [{ action, title, reply }] }
  notify: (o) => ipcRenderer.send('omnibeam-notify', JSON.parse(JSON.stringify(o || {}))),
  // How far the transfers are, 0…1 (-1: none): the taskbar button shows it
  progress: (v) => ipcRenderer.send('omnibeam-progress', Number(v)),
  // A button pressed on a notification: { act, data, text }
  onNotif: (fn) => { listeners.notif = fn; ready(); },
  // The taskbar list: 'qr' (Scan a QR code), 'ring' (Ring a device)
  onAction: (fn) => { listeners.action = fn; ready(); },
  // Files to send (File Explorer, Send to, the desktop icon, a screenshot, what was copied): [{ name, type, data }], text
  onFiles: (fn) => { listeners.files = fn; ready(); },
  // A paired phone works this computer's mouse, keyboard, sound and power (pcinput.js): { a, ... } -> Promise
  pc: (cmd) => ipcRenderer.invoke('omnibeam-pc', JSON.parse(JSON.stringify(cmd || {}))),
});
