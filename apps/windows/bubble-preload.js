// The drop bubble (bubble.html, 2027-01-02): what its page may ask of main.js. Only this small window uses it.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const send = (o) => ipcRenderer.send('omnibeam-bubble', o);
contextBridge.exposeInMainWorld('Bubble', {
  // The paths of dropped files ('' for one that has none, like a picture dragged out of a browser)
  paths: (files) => Array.from(files || [], (f) => { try { return webUtils.getPathForFile(f) || ''; } catch { return ''; } }),
  drop: (paths, data) => send({ a: 'drop', paths: (paths || []).map(String), data: (data || []).map((d) => ({ name: String(d.name || 'file'), type: String(d.type || ''), data: d.data })) }),
  text: (text) => send({ a: 'text', text: String(text || '') }),
  open: () => send({ a: 'open' }),
  menu: () => send({ a: 'menu' }),
  move: (x, y) => send({ a: 'move', x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0) }),
  moved: () => send({ a: 'moved' }),
});
