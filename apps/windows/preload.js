// OmniBeam for Windows: what the page (omnibeam.site) may ask of the app. app.js looks for window.OmniBeamApp
// (IN_APP, and AppBridge since 2026-12-04, the same calls as the Android app's omnibeam-app.js).
const { contextBridge, ipcRenderer } = require('electron');

const listeners = {};
// app.js listens: main.js hands over what waited while the page loaded
const ready = () => ipcRenderer.send('omnibeam-ready');
ipcRenderer.on('omnibeam-notif', (e, m) => listeners.notif?.(m));
ipcRenderer.on('omnibeam-action', (e, name) => listeners.action?.(name));
ipcRenderer.on('omnibeam-files', (e, list, text, to) => listeners.files?.(list, text, to));
ipcRenderer.on('omnibeam-lan', (e, m) => listeners.lan?.(m));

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
  // 2026-12-12. My own commands, run when a paired phone asks: { a: 'list' | 'add' (name, cmd: confirmed in this
  // app's own window) | 'remove' (id) | 'run' (id) } -> Promise
  commands: (o) => ipcRenderer.invoke('omnibeam-cmds', JSON.parse(JSON.stringify(o || {}))),
  // Wake-on-LAN: { a: 'info' } -> this computer's network cards; { a: 'send', cards } wakes the computer that has them
  wake: (o) => ipcRenderer.invoke('omnibeam-wake', JSON.parse(JSON.stringify(o || {}))),
  // This computer's screens, and the one the next screen share takes: { a: 'list' } / { a: 'pick', id }
  screens: (o) => ipcRenderer.invoke('omnibeam-screens', JSON.parse(JSON.stringify(o || {}))),
  // 2026-12-13. Print what a paired phone sent: { a: 'printers' } -> { list }, or { name, pages, text, printer, copies, silent }
  print: (o) => ipcRenderer.invoke('omnibeam-print', JSON.parse(JSON.stringify(o || {}))),
  // 2027-01-02. Put on the clipboard: { text } or { png: Uint8Array } -> Promise<{ ok }>
  copy: (o) => ipcRenderer.invoke('omnibeam-copy', o && typeof o.text === 'string' ? { text: o.text } : { png: o && o.png instanceof Uint8Array ? o.png : new Uint8Array(0) }),
  // 2027-01-02. The date the next download of this name gets (a photo's date taken): (name, ms)
  dated: (name, ms) => ipcRenderer.send('omnibeam-dated', String(name || ''), Number(ms) || 0),
  // 2026-12-15. Which files about to arrive are already saved here: { files: [{ name, size }] } -> { have: [indexes] }
  have: (o) => ipcRenderer.invoke('omnibeam-have', JSON.parse(JSON.stringify(o || {}))),
  // 2026-12-22. LocalSend on the same Wi-Fi (localsend.js): status() -> { on, why, alias, devices: [{ alias, deviceModel,
  // deviceType, fingerprint }] }, set({ on }), send(fingerprint) (the files are chosen in this app's own window)
  localsend: {
    status: () => ipcRenderer.invoke('omnibeam-ls', { a: 'status' }),
    set: (o) => ipcRenderer.invoke('omnibeam-ls', { a: 'set', on: !!(o && o.on) }),
    send: (fp) => ipcRenderer.invoke('omnibeam-ls', { a: 'send', fp: String(fp || '') }),
  },
  // No internet on this Wi-Fi (lan.js): hubs() -> how many meeting points are on it (this one is started), open()
  // connects (events through onLan: { t: open | msg | bin | close, s, data }), send(text), sendBin(bytes), close()
  lan: {
    hubs: () => ipcRenderer.invoke('omnibeam-lan', { a: 'hubs' }).then((r) => (r && r.n) || 0),
    open: () => ipcRenderer.invoke('omnibeam-lan', { a: 'open' }),
    close: () => ipcRenderer.invoke('omnibeam-lan', { a: 'close' }),
    send: (s) => ipcRenderer.send('omnibeam-lan-send', String(s)),
    sendBin: (data) => ipcRenderer.send('omnibeam-lan-bin', data instanceof Uint8Array ? data : new Uint8Array(data)),
    on: (fn) => { listeners.lan = fn; },
  },
});
