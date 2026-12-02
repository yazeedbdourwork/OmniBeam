// OmniBeam for Windows: what the page (omnibeam.site) may ask of the app. app.js looks for window.OmniBeamApp.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('OmniBeamApp', {
  platform: 'windows',
  // A notification was clicked: bring the window back from the tray
  show: () => ipcRenderer.send('omnibeam-show'),
});
