// The drop bubble's page (bubble.html): drops go to main.js through window.Bubble (bubble-preload.js)
'use strict';
const b = document.getElementById('b');
let depth = 0;
const over = (on) => document.body.classList.toggle('over', on);
document.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; over(true); });
document.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; over(false); } });
document.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
document.addEventListener('drop', async (e) => {
  e.preventDefault();
  depth = 0;
  over(false);
  const dt = e.dataTransfer;
  const files = [...(dt.files || [])];
  if (files.length) {
    // Files from File Explorer, Finder or a file manager have a path; a picture dragged out of a browser has none
    const paths = window.Bubble.paths(files);
    const loose = files.filter((f, i) => !paths[i]);
    const data = [];
    for (const f of loose.slice(0, 20)) if (f.size < 100 * 1024 * 1024) data.push({ name: f.name || 'file', type: f.type || '', data: new Uint8Array(await f.arrayBuffer()) });
    return window.Bubble.drop(paths.filter(Boolean), data);
  }
  const text = dt.getData('text/uri-list') || dt.getData('text/plain');
  if (text && text.trim()) window.Bubble.text(text.trim().slice(0, 100000));
});
// Drag the bubble to move it; a click (no move) opens OmniBeam
let start = null;
b.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  start = { x: e.screenX, y: e.screenY, ox: e.clientX, oy: e.clientY, moved: false };
});
window.addEventListener('mousemove', (e) => {
  if (!start) return;
  if (!start.moved && Math.hypot(e.screenX - start.x, e.screenY - start.y) < 4) return;
  start.moved = true;
  document.body.classList.add('moving');
  window.Bubble.move(e.screenX - start.ox, e.screenY - start.oy);
});
window.addEventListener('mouseup', () => {
  if (!start) return;
  const moved = start.moved;
  start = null;
  document.body.classList.remove('moving');
  if (moved) window.Bubble.moved(); else window.Bubble.open();
});
b.addEventListener('contextmenu', (e) => { e.preventDefault(); window.Bubble.menu(); });
