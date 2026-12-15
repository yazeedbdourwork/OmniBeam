// OmniBeam: Save received files to a folder (Settings, Transfers, Save to a folder), loaded by app.js when it is
// set up or used. Chrome and Edge on computers (the File System Access API). The folder chosen is remembered by the
// browser (IndexedDB keeps its handle); while it is on, received files are written straight into it, or into
// Pictures, Videos, Music, Documents and Other inside it with "Sort into folders by type". A name that is already
// there gets " (2)", " (3)"… Files sent as a folder keep their folders. Nothing leaves this device.
// It uses app.js's helpers ($, t, toast, SaveFolder, SAVEFOLDER_KEY, previewKind, History…) directly.
'use strict';
(function () {
  const DB = 'omnibeam-savefolder';
  const KIND_DIR = { image: 'Pictures', video: 'Videos', audio: 'Music', pdf: 'Documents', text: 'Documents' };
  const DOC = /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf|pages|numbers|key|epub)$/i;
  let handle = null;

  function db() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('h');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function idb(mode, fn) {
    const d = await db();
    try {
      return await new Promise((resolve, reject) => {
        const tx = d.transaction('h', mode);
        const req = fn(tx.objectStore('h'));
        tx.oncomplete = () => resolve(req && req.result);
        tx.onerror = () => reject(tx.error);
      });
    } finally { d.close(); }
  }
  async function getHandle() {
    if (handle) return handle;
    try { handle = (await idb('readonly', (s) => s.get('dir'))) || null; } catch { handle = null; }
    return handle;
  }
  function setSt(v) {
    const st = { ...SaveFolder.st(), ...v };
    try { localStorage.setItem(SAVEFOLDER_KEY, JSON.stringify(st)); } catch {}
    paint();
  }
  function paint() {
    const on = SaveFolder.on();
    const state = $('#savefolder-state');
    if (state) state.textContent = on ? t('On: received files go into {folder}.', { folder: SaveFolder.name() }) : t('Off: received files open in the Received files window.');
    const off = $('#savefolder-off');
    if (off) off.hidden = !on;
    const pick = $('#savefolder-pick');
    if (pick) pick.textContent = on ? t('Change folder') : t('Choose folder');
    const sort = $('#savefolder-sort');
    if (sort) sort.checked = !!SaveFolder.st().sort;
  }
  async function pick() {
    let h;
    try {
      h = await window.showDirectoryPicker({ id: 'omnibeam-received', mode: 'readwrite', startIn: 'downloads' });
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      return toast(t('This folder can\'t be used. Choose another one, for example in Documents or Downloads.'));
    }
    if ((await h.requestPermission?.({ mode: 'readwrite' }).catch(() => 'denied')) === 'denied') return toast(t('OmniBeam was not allowed to save in that folder.'));
    handle = h;
    try { await idb('readwrite', (s) => s.put(h, 'dir')); } catch {}
    setSt({ on: 1, name: h.name });
    toast(t('Received files now go into {folder}.', { folder: h.name }));
  }
  async function off() {
    handle = null;
    try { await idb('readwrite', (s) => s.delete('dir')); } catch {}
    setSt({ on: 0, name: '' });
    toast(t('Save to a folder is off'));
  }
  function setSort(v) { setSt({ sort: v ? 1 : 0 }); }

  // Where a file goes: its own folders (sent as a folder) under Pictures/… when sorted
  function dirOf(f) {
    if (!SaveFolder.st().sort) return '';
    const k = previewKind(f);
    return KIND_DIR[k] || (DOC.test(f.name) ? 'Documents' : 'Other');
  }
  const clean = (s) => String(s).replace(/[\\:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+$/, '_').trim().slice(0, 150) || 'file';
  async function exists(dir, name) {
    try { await dir.getFileHandle(name); return true; } catch { return false; }
  }
  async function freeName(dir, name) {
    if (!(await exists(dir, name))) return name;
    const m = name.match(/^(.*?)(\.[^.]{1,10})?$/);
    for (let i = 2; i < 1000; i++) {
      const n = `${m[1]} (${i})${m[2] || ''}`;
      if (!(await exists(dir, n))) return n;
    }
    return `${Date.now()}-${name}`;
  }
  async function writeOne(root, f) {
    const parts = String(f.name).split('/').map(clean);
    const file = parts.pop();
    let dir = root;
    for (const p of [dirOf(f), ...parts].filter(Boolean)) dir = await dir.getDirectoryHandle(p, { create: true });
    const name = await freeName(dir, file);
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    try {
      const blob = f.blob || (await History.blobOf(f));
      if (!blob) throw new Error('gone');
      if (blob.stream && w.write) await blob.stream().pipeTo(w);
      else { await w.write(blob); await w.close(); }
    } catch (err) {
      try { await w.abort(); } catch {}
      throw err;
    }
    return name;
  }
  // now: a tap (the button in the Received files window), so the browser may ask to allow the folder again.
  // Returns { all, n } or null when the folder can't be used without a tap.
  async function save(peer, files, now) {
    const h = await getHandle();
    if (!h) {
      if (now) await pick();
      return null;
    }
    // (A browser without these asks nothing: the folder is this site's own)
    let perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt') : 'granted';
    if (perm !== 'granted' && now && h.requestPermission) perm = await h.requestPermission({ mode: 'readwrite' }).catch(() => 'denied');
    if (perm !== 'granted') return null;
    let n = 0;
    for (const f of files) {
      try { await writeOne(h, f); n++; } catch (err) { console.warn('Save to folder', err); }
    }
    const all = n === files.length;
    if (n) toast(all ? t('Saved {n} files from {name} into {folder}', { n, name: peer.info.name, folder: h.name }) : t('Saved {n} of {total} files into {folder}. The rest are in Received files.', { n, total: files.length, folder: h.name }), 5000);
    else if (now) toast(t('Could not save into {folder}. Choose the folder again in Settings.', { folder: h.name }), 6000);
    return { all, n };
  }
  // Which of these files (about to arrive) are already in the folder, same name and size, where they would be saved
  // (2026-12-15: sending a folder again only sends what is new). Only when the browser already lets OmniBeam use the
  // folder: nothing is asked for this. Returns their indexes.
  async function has(files) {
    const h = await getHandle();
    if (!h || !Array.isArray(files)) return [];
    const perm = h.queryPermission ? await h.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt') : 'granted';
    if (perm !== 'granted') return [];
    const dirs = new Map([['', h]]);
    const dirAt = async (parts) => {
      const k = parts.join('/');
      if (dirs.has(k)) return dirs.get(k);
      const up = await dirAt(parts.slice(0, -1));
      const d = up ? await up.getDirectoryHandle(parts[parts.length - 1]).catch(() => null) : null;
      dirs.set(k, d);
      return d;
    };
    const out = [];
    for (const [i, f] of files.slice(0, 5000).entries()) {
      if (!f || !(f.size > 0)) continue;
      try {
        const parts = String(f.name).split('/').map(clean);
        const name = parts.pop();
        const dir = await dirAt([dirOf(f), ...parts].filter(Boolean));
        if (!dir) continue;
        const got = await (await dir.getFileHandle(name)).getFile();
        if (got.size === f.size) out.push(i);
      } catch {}
    }
    return out;
  }
  // Dups.findAll (app.js, 2026-12-15): add the files already in the save folder (or, without one, in the computer
  // app's Downloads\OmniBeam) to those found in Received files. Gives up after 5 s; nothing is asked for.
  async function findAll(files, found, folderOn) {
    const out = new Set(found);
    const add = (list) => { for (const i of Array.isArray(list) ? list : []) if (Number.isInteger(i) && files[i]?.size > 0) out.add(i); };
    const look = async () => {
      if (folderOn) add(await has(files));
      else add((await window.OmniBeamApp.have({ files: files.map((f) => ({ name: String(f.name || '').replace(/\\/g, '/'), size: f.size })) }))?.have);
    };
    await Promise.race([look().catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
    if (out.size > found.length) try { wsSend({ type: 'stat', kind: 'skipfolder' }); } catch {}
    return [...out].sort((a, b) => a - b);
  }
  window.SaveFolderUi = { pick, off, setSort, save, paint, has, findAll };
})();
