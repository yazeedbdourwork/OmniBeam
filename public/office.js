// OmniBeam: a preview of Word (.docx), Excel (.xlsx) and PowerPoint (.pptx, 2026-12-18) files, made in this browser (2026-11-29). Used by the share
// link page (get.js: Preview before downloading) and by Preview of a received file (media.js). Loaded on first use.
// A .docx or .xlsx is a ZIP of XML files: the ZIP is read here (its list at the end, each file inflated with the
// browser's DecompressionStream), then
//   - Word: the text of word/document.xml with headings, bold, italic, underline, lists, line breaks and tables
//     (no pictures, fonts or page layout);
//   - Excel: each sheet as a table (its first 500 rows and 50 columns), the values as saved in the file (the results
//     of formulas, not the formulas), with a button per sheet.
//   - PowerPoint (2026-12-18): each slide (its first 60) drawn as a box of the slide's shape: text boxes where they
//     are (also those placed by the slide's layout or master), with their size, colour, bold and alignment,
//     pictures, filled shapes, simple tables and the background colour or picture (no animations, charts or
//     SmartArt; the text of a font the browser hasn't got is shown in a font it has).
// Nothing is uploaded and no script in the file can run: only the text (and the slides' pictures) is read.
'use strict';
(function () {
  const MAX_XML = 40 * 1024 * 1024; // the largest XML part read (unpacked)
  const ROWS = 500, COLS = 50;
  const STYLE = `
.office-doc { background: #fff; color: #222; padding: 20px 22px; border-radius: 8px; max-width: 760px; margin: 0 auto; text-align: start; line-height: 1.5; font-size: 15px; overflow-wrap: anywhere; }
.office-doc p { margin: 0 0 .6em; min-height: 1em; unicode-bidi: plaintext; }
.office-doc h2, .office-doc h3, .office-doc h4 { margin: .8em 0 .4em; line-height: 1.25; unicode-bidi: plaintext; }
.office-doc table { border-collapse: collapse; margin: .6em 0; width: 100%; }
.office-doc td { border: 1px solid #bbb; padding: 4px 6px; vertical-align: top; }
.office-doc td p { margin: 0; }
.office-doc .li { padding-inline-start: 1.2em; text-indent: -1em; }
.office-sheet { text-align: start; color: inherit; }
.office-sheet .os-tabs { display: flex; gap: 6px; flex-wrap: wrap; margin: 0 0 8px; }
.office-sheet .os-tabs button { padding: 5px 12px; border-radius: 999px; border: 1px solid rgba(127,127,127,.4); background: transparent; color: inherit; font: inherit; font-size: 13px; cursor: pointer; }
.office-sheet .os-tabs button[aria-pressed="true"] { background: #1f7a4a; color: #fff; border-color: transparent; }
.office-sheet .os-wrap { overflow: auto; max-height: 70vh; border-radius: 8px; background: #fff; }
.office-sheet table { border-collapse: collapse; font-size: 13px; color: #222; }
.office-sheet th, .office-sheet td { border: 1px solid #d0d0d0; padding: 3px 7px; white-space: nowrap; max-width: 320px; overflow: hidden; text-overflow: ellipsis; }
.office-sheet th { background: #f0f0f0; font-weight: 600; position: sticky; top: 0; color: #555; }
.office-sheet td.num { text-align: right; font-variant-numeric: tabular-nums; }
.office-sheet tr > :first-child { position: sticky; left: 0; background: #f0f0f0; color: #555; font-weight: 600; text-align: center; }
.office-note { font-size: 13px; opacity: .75; margin: 8px 0 0; }
.office-slides { display: grid; gap: 14px; max-width: 900px; margin: 0 auto; text-align: start; }
.ppt-slide { position: relative; width: 100%; overflow: hidden; background: #fff; color: #000; border-radius: 6px; box-shadow: 0 1px 6px rgba(0,0,0,.3); container-type: inline-size; font-family: Calibri, Carlito, "Segoe UI", system-ui, sans-serif; background-size: cover; background-position: center; }
.ppt-slide > .ppt-n { position: absolute; right: 6px; bottom: 4px; font-size: 11px; padding: 1px 6px; border-radius: 8px; background: rgba(0,0,0,.45); color: #fff; z-index: 9; }
.ppt-el { position: absolute; display: flex; flex-direction: column; overflow: hidden; box-sizing: border-box; padding: .4cqw .8cqw; line-height: 1.15; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.ppt-el img { width: 100%; height: 100%; object-fit: fill; display: block; }
.ppt-pic { padding: 0; }
.ppt-p { margin: 0; min-height: .6em; white-space: pre-wrap; }
.ppt-el table { border-collapse: collapse; width: 100%; height: 100%; }
.ppt-el td { border: 1px solid #999; padding: .3cqw .5cqw; vertical-align: top; }
`;
  let styled = false;
  // The page's own translator: the share link page sets OfficePreview.t (get.js); the app's t (app.js) otherwise
  const tr = (s, v) => {
    const fn = window.OfficePreview.t || (typeof t === 'function' ? t : null);
    return fn ? fn(s, v) : s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  };
  const kindOf = (name, type = '') => (/\.docx$/i.test(name) || /wordprocessingml\.document/.test(type) ? 'docx'
    : /\.xlsx$/i.test(name) || /spreadsheetml\.sheet/.test(type) ? 'xlsx'
    : /\.pptx$/i.test(name) || /presentationml\.presentation/.test(type) ? 'pptx' : '');
  const can = () => typeof DecompressionStream === 'function' && typeof DOMParser === 'function';

  // ---- The ZIP ----
  async function zipEntries(blob) {
    const tail = new DataView(await blob.slice(Math.max(0, blob.size - 66000)).arrayBuffer());
    let end = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('not a zip');
    const count = tail.getUint16(end + 10, true);
    const cdSize = tail.getUint32(end + 12, true);
    const cdAt = tail.getUint32(end + 16, true);
    const cd = new DataView(await blob.slice(cdAt, cdAt + cdSize).arrayBuffer());
    const out = new Map();
    const dec = new TextDecoder();
    for (let p = 0, n = 0; n < count && p + 46 <= cd.byteLength; n++) {
      if (cd.getUint32(p, true) !== 0x02014b50) break;
      const method = cd.getUint16(p + 10, true);
      const csize = cd.getUint32(p + 20, true);
      const usize = cd.getUint32(p + 24, true);
      const nlen = cd.getUint16(p + 28, true), xlen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true);
      const at = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
      out.set(name, { method, csize, usize, at });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }
  async function zipText(blob, entries, name) {
    const e = entries.get(name);
    if (!e) return null;
    if (e.usize > MAX_XML) throw new Error('too big');
    const head = new DataView(await blob.slice(e.at, e.at + 30).arrayBuffer());
    if (head.getUint32(0, true) !== 0x04034b50) throw new Error('bad zip');
    const start = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = blob.slice(start, start + e.csize);
    if (e.method === 0) return raw.text();
    if (e.method !== 8) throw new Error('zip method');
    const stream = raw.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text();
  }
  // A part of the ZIP as a Blob (a slide's picture)
  async function zipBlob(blob, entries, name, type = '') {
    const e = entries.get(name);
    if (!e || e.usize > MAX_XML) return null;
    const head = new DataView(await blob.slice(e.at, e.at + 30).arrayBuffer());
    if (head.getUint32(0, true) !== 0x04034b50) return null;
    const start = e.at + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    const raw = blob.slice(start, start + e.csize);
    if (e.method === 0) return new Blob([raw], { type });
    if (e.method !== 8) return null;
    return new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob().then((b) => new Blob([b], { type }));
  }
  const xml = (text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('xml');
    return doc;
  };
  // Elements by their name without the namespace prefix (w:p -> p)
  const kids = (el, name) => (el ? [...el.children].filter((c) => c.localName === name) : []);
  const kid = (el, name) => (el ? [...el.children].find((c) => c.localName === name) || null : null);
  const attr = (el, name) => (el ? el.getAttribute(name) ?? el.getAttribute(name.replace(/^\w+:/, '')) : null);

  // ---- Word ----
  function runs(p, into) {
    for (const node of p.children) {
      if (node.localName === 'hyperlink' || node.localName === 'smartTag' || node.localName === 'ins' || node.localName === 'sdt' || node.localName === 'sdtContent') { runs(node, into); continue; }
      if (node.localName !== 'r') continue;
      const pr = kid(node, 'rPr');
      const on = (k) => { const x = pr && kid(pr, k); return !!x && !/^(0|false|none)$/.test(attr(x, 'w:val') || ''); };
      let el = into;
      for (const [k, tag] of [['b', 'b'], ['i', 'i'], ['u', 'u'], ['strike', 's']]) {
        if (on(k)) { const w = document.createElement(tag); el.appendChild(w); el = w; }
      }
      for (const c of node.children) {
        if (c.localName === 't') el.appendChild(document.createTextNode(c.textContent));
        else if (c.localName === 'tab') el.appendChild(document.createTextNode('\t'));
        else if (c.localName === 'br' || c.localName === 'cr') el.appendChild(document.createElement('br'));
      }
    }
  }
  function para(p) {
    const pr = kid(p, 'pPr');
    const style = (attr(pr && kid(pr, 'pStyle'), 'w:val') || '').toLowerCase();
    const level = style === 'title' ? 1 : Number((/^heading\s?(\d)$/.exec(style) || [])[1]) || 0;
    const el = document.createElement(level ? `h${Math.min(4, level + 1)}` : 'p');
    const list = pr && kid(pr, 'numPr');
    if (list) { el.className = 'li'; el.appendChild(document.createTextNode('• ')); }
    const jc = attr(pr && kid(pr, 'jc'), 'w:val');
    if (jc === 'center') el.style.textAlign = 'center';
    else if (jc === 'right' || jc === 'end') el.style.textAlign = 'end';
    runs(p, el);
    return el;
  }
  function blocks(parent, into, depth = 0) {
    for (const node of parent.children) {
      if (node.localName === 'p') into.appendChild(para(node));
      else if (node.localName === 'sdt') { const c = kid(node, 'sdtContent'); if (c) blocks(c, into, depth); }
      else if (node.localName === 'tbl' && depth < 4) {
        const table = document.createElement('table');
        for (const row of kids(node, 'tr')) {
          const trEl = document.createElement('tr');
          for (const cell of kids(row, 'tc')) {
            const td = document.createElement('td');
            const span = Number(attr(kid(kid(cell, 'tcPr') || cell, 'gridSpan'), 'w:val')) || 1;
            if (span > 1) td.colSpan = span;
            blocks(cell, td, depth + 1);
            trEl.appendChild(td);
          }
          table.appendChild(trEl);
        }
        into.appendChild(table);
      }
    }
  }
  async function docx(blob, entries) {
    const text = await zipText(blob, entries, 'word/document.xml');
    if (text == null) throw new Error('no document');
    const doc = xml(text);
    const body = [...doc.getElementsByTagName('*')].find((e) => e.localName === 'body');
    const box = document.createElement('div');
    box.className = 'office-doc';
    box.dir = 'auto';
    if (body) blocks(body, box);
    if (!box.textContent.trim()) {
      const p = document.createElement('p');
      p.textContent = tr('This document has no text to show (only pictures or drawings).');
      box.appendChild(p);
    }
    return box;
  }

  // ---- Excel ----
  const colNum = (ref) => { let n = 0; for (const ch of ref) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const colName = (n) => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
  async function xlsx(blob, entries) {
    const wb = xml(await zipText(blob, entries, 'xl/workbook.xml') || '<x/>');
    const relsText = await zipText(blob, entries, 'xl/_rels/workbook.xml.rels');
    const rels = new Map();
    if (relsText) for (const r of xml(relsText).getElementsByTagName('*')) if (r.localName === 'Relationship') rels.set(r.getAttribute('Id'), r.getAttribute('Target'));
    const sheets = [...wb.getElementsByTagName('*')].filter((e) => e.localName === 'sheet').map((s, i) => {
      let target = rels.get(s.getAttribute('r:id') || [...s.attributes].find((a) => a.localName === 'id')?.value) || `worksheets/sheet${i + 1}.xml`;
      target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
      return { name: s.getAttribute('name') || `Sheet${i + 1}`, path: 'xl/' + target };
    }).filter((s) => entries.has(s.path));
    if (!sheets.length) throw new Error('no sheets');
    const ssText = await zipText(blob, entries, 'xl/sharedStrings.xml');
    const shared = ssText ? [...xml(ssText).documentElement.children].filter((e) => e.localName === 'si')
      .map((si) => [...si.getElementsByTagName('*')].filter((e) => e.localName === 't' && e.parentNode.localName !== 'rPh').map((e) => e.textContent).join('')) : [];
    const box = document.createElement('div');
    box.className = 'office-sheet';
    const tabs = document.createElement('div');
    tabs.className = 'os-tabs';
    const wrap = document.createElement('div');
    wrap.className = 'os-wrap';
    const note = document.createElement('p');
    note.className = 'office-note';
    const show = async (k) => {
      for (const [j, b] of [...tabs.children].entries()) b.setAttribute('aria-pressed', String(j === k));
      const doc = xml(await zipText(blob, entries, sheets[k].path));
      const rows = new Map();
      let maxC = 0, maxR = 0, more = false;
      for (const row of doc.getElementsByTagName('*')) {
        if (row.localName !== 'row') continue;
        const r = (Number(row.getAttribute('r')) || rows.size + 1) - 1;
        if (r >= ROWS) { more = true; continue; }
        const cells = new Map();
        let auto = 0;
        for (const c of kids(row, 'c')) {
          const ref = /^([A-Z]+)/.exec(c.getAttribute('r') || '');
          const col = ref ? colNum(ref[1]) : auto;
          auto = col + 1;
          if (col >= COLS) { more = true; continue; }
          const type = c.getAttribute('t') || '';
          const v = kid(c, 'v')?.textContent ?? '';
          let val = v, num = false;
          if (type === 's') val = shared[Number(v)] ?? '';
          else if (type === 'inlineStr') val = [...c.getElementsByTagName('*')].filter((e) => e.localName === 't').map((e) => e.textContent).join('');
          else if (type === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
          else if (type === 'e' || type === 'str') val = v;
          else if (v !== '' && isFinite(Number(v))) { num = true; const n = Number(v); val = Math.abs(n) >= 1e15 || Number.isInteger(n) ? String(n) : String(Number(n.toPrecision(12))); }
          if (val === '') continue;
          cells.set(col, { val, num });
          maxC = Math.max(maxC, col + 1);
        }
        if (cells.size) { rows.set(r, cells); maxR = Math.max(maxR, r + 1); }
      }
      const table = document.createElement('table');
      const head = document.createElement('tr');
      head.appendChild(document.createElement('th'));
      for (let c = 0; c < maxC; c++) { const th = document.createElement('th'); th.textContent = colName(c); head.appendChild(th); }
      table.appendChild(head);
      for (let r = 0; r < maxR; r++) {
        const trEl = document.createElement('tr');
        const n = document.createElement('td');
        n.textContent = String(r + 1);
        trEl.appendChild(n);
        const cells = rows.get(r);
        for (let c = 0; c < maxC; c++) {
          const td = document.createElement('td');
          const x = cells && cells.get(c);
          if (x) { td.textContent = x.val; td.title = x.val; if (x.num) td.className = 'num'; }
          trEl.appendChild(td);
        }
        table.appendChild(trEl);
      }
      wrap.replaceChildren(table);
      note.textContent = !maxR ? tr('This sheet is empty.') : more ? tr('Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.', { rows: ROWS, cols: COLS }) : '';
      note.hidden = !note.textContent;
    };
    sheets.forEach((s, k) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = s.name;
      b.onclick = () => show(k).catch(() => {});
      tabs.appendChild(b);
    });
    tabs.hidden = sheets.length < 2;
    box.append(tabs, wrap, note);
    await show(0);
    return box;
  }

  // ---- PowerPoint (2026-12-18) ----
  const SLIDES = 60, PIC_BYTES = 80 * 1024 * 1024;
  const all = (el, name) => (el ? [...el.getElementsByTagName('*')].filter((c) => c.localName === name) : []);
  const first = (el, name) => all(el, name)[0] || null;
  // "../media/image1.png" from "ppt/slides/slide1.xml" -> "ppt/media/image1.png"
  const resolve = (from, target) => {
    if (target.startsWith('/')) return target.slice(1);
    const parts = from.split('/').slice(0, -1);
    for (const p of target.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p); }
    return parts.join('/');
  };
  async function relsOf(blob, entries, part) {
    const at = part.split('/');
    const file = at.pop();
    const text = await zipText(blob, entries, [...at, '_rels', file + '.rels'].join('/'));
    const map = new Map();
    if (text) for (const r of all(xml(text), 'Relationship')) map.set(r.getAttribute('Id'), { target: resolve(part, r.getAttribute('Target') || ''), type: r.getAttribute('Type') || '', external: r.getAttribute('TargetMode') === 'External' });
    return map;
  }
  // r:id / r:embed (a slide id also has a plain id="256": the one with a namespace is the link)
  const rid = (el, name = 'embed') => el && ([...el.attributes].find((a) => a.localName === name && a.namespaceURI) || [...el.attributes].find((a) => a.localName === name))?.value;
  const num = (v, d = 0) => (v == null || v === '' || isNaN(+v) ? d : +v);
  const srgb = (fill) => {
    const c = fill && first(fill, 'srgbClr');
    return c ? '#' + c.getAttribute('val') : '';
  };
  // A shape's place: { x, y, w, h } in EMU, from its own xfrm
  const placeOf = (el) => {
    const pr = kid(el, 'spPr') || kid(el, 'grpSpPr');
    const xf = (pr && kid(pr, 'xfrm')) || kid(el, 'xfrm');
    if (!xf) return null;
    const off = kid(xf, 'off'), ext = kid(xf, 'ext');
    if (!off || !ext) return null;
    const p = { x: num(off.getAttribute('x')), y: num(off.getAttribute('y')), w: num(ext.getAttribute('cx')), h: num(ext.getAttribute('cy')) };
    const choff = kid(xf, 'chOff'), chext = kid(xf, 'chExt');
    if (choff && chext) Object.assign(p, { cx: num(choff.getAttribute('x')), cy: num(choff.getAttribute('y')), cw: num(chext.getAttribute('cx'), 1) || 1, ch: num(chext.getAttribute('cy'), 1) || 1 });
    return p;
  };
  const phOf = (sp) => {
    const nv = kid(sp, 'nvSpPr') || kid(sp, 'nvPicPr');
    const ph = nv && first(nv, 'ph');
    return ph ? { type: ph.getAttribute('type') || 'body', idx: ph.getAttribute('idx') || '' } : null;
  };
  // The places and text sizes of a layout's or master's placeholders, by type and by idx
  async function placeholders(blob, entries, part) {
    const out = { byType: new Map(), byIdx: new Map() };
    const text = part && (await zipText(blob, entries, part));
    if (!text) return out;
    const doc = xml(text);
    for (const sp of all(doc, 'sp')) {
      const ph = phOf(sp);
      if (!ph) continue;
      const pl = placeOf(sp);
      const rPr = first(kid(sp, 'txBody'), 'defRPr') || first(kid(sp, 'txBody'), 'rPr');
      const info = { place: pl, sz: rPr ? num(rPr.getAttribute('sz')) : 0 };
      if (!out.byType.has(ph.type)) out.byType.set(ph.type, info);
      if (ph.idx && !out.byIdx.has(ph.idx)) out.byIdx.set(ph.idx, info);
    }
    // The master's text sizes for titles and body text
    const tx = first(doc, 'txStyles');
    if (tx) {
      const t1 = first(first(tx, 'titleStyle'), 'defRPr'), b1 = first(first(tx, 'bodyStyle'), 'defRPr');
      if (t1) out.titleSz = num(t1.getAttribute('sz'));
      if (b1) out.bodySz = num(b1.getAttribute('sz'));
    }
    out.bg = first(first(doc, 'bg'), 'bgPr');
    out.bgRef = first(doc, 'bg');
    return out;
  }
  async function pptx(blob, entries) {
    const pres = xml(await zipText(blob, entries, 'ppt/presentation.xml') || '<x/>');
    const sz = first(pres, 'sldSz');
    const SW = num(sz?.getAttribute('cx'), 12192000) || 12192000, SH = num(sz?.getAttribute('cy'), 6858000) || 6858000;
    const prels = await relsOf(blob, entries, 'ppt/presentation.xml');
    const ids = all(first(pres, 'sldIdLst'), 'sldId').map((s) => prels.get(rid(s, 'id'))?.target).filter(Boolean);
    const box = document.createElement('div');
    box.className = 'office-slides';
    let picBytes = 0;
    const urls = [];
    const picUrl = async (rels, id) => {
      const r = rels.get(id);
      if (!r || r.external || picBytes > PIC_BYTES) return '';
      const ext = (r.target.split('.').pop() || '').toLowerCase();
      const type = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml', webp: 'image/webp' }[ext];
      if (!type) return ''; // EMF/WMF pictures can't be shown by a browser
      const b = await zipBlob(blob, entries, r.target, type);
      if (!b) return '';
      picBytes += b.size;
      const u = URL.createObjectURL(b);
      urls.push(u);
      return u;
    };
    const cache = new Map();
    const phsOf = async (part) => { if (!cache.has(part)) cache.set(part, placeholders(blob, entries, part)); return cache.get(part); };
    const pct = (v, of) => `${((v / of) * 100).toFixed(3)}%`;
    const cq = (hundredthsPt) => `${(((hundredthsPt / 100) * 12700) / SW * 100).toFixed(3)}cqw`;
    for (let n = 0; n < Math.min(ids.length, SLIDES); n++) {
      const part = ids[n];
      const text = await zipText(blob, entries, part).catch(() => null);
      if (!text) continue;
      const doc = xml(text);
      const rels = await relsOf(blob, entries, part);
      const layoutPart = [...rels.values()].find((r) => /slideLayout$/.test(r.type))?.target;
      const layout = await phsOf(layoutPart);
      const masterPart = layoutPart ? [...(await relsOf(blob, entries, layoutPart)).values()].find((r) => /slideMaster$/.test(r.type))?.target : null;
      const master = await phsOf(masterPart);
      const slide = document.createElement('div');
      slide.className = 'ppt-slide';
      slide.style.aspectRatio = `${Math.round(SW / 9525)} / ${Math.round(SH / 9525)}`;
      // Background: the slide's own, else the layout's, else the master's (a colour or a picture)
      const bgOf = async (bgPr, relsFor) => {
        if (!bgPr) return false;
        const c = srgb(kid(bgPr, 'solidFill'));
        if (c) { slide.style.backgroundColor = c; return true; }
        const bl = first(kid(bgPr, 'blipFill'), 'blip');
        if (bl && relsFor) { const u = await picUrl(relsFor, rid(bl)); if (u) { slide.style.backgroundImage = `url("${u}")`; return true; } }
        return false;
      };
      const own = first(first(doc, 'bg'), 'bgPr');
      if (!(await bgOf(own, rels))) {
        if (!(await bgOf(layout.bg, layoutPart ? await relsOf(blob, entries, layoutPart) : null))) await bgOf(master.bg, masterPart ? await relsOf(blob, entries, masterPart) : null);
      }
      // Each shape, in order (groups placed with their own frame)
      const add = async (el, map) => {
        const name = el.localName;
        if (name === 'grpSp') {
          const g = placeOf(el);
          const inner = g && g.cw ? (p) => ({ x: g.x + (p.x - g.cx) * (g.w / g.cw), y: g.y + (p.y - g.cy) * (g.h / g.ch), w: p.w * (g.w / g.cw), h: p.h * (g.h / g.ch) }) : (p) => p;
          for (const c of el.children) await add(c, (p) => map(inner(p)));
          return;
        }
        if (!['sp', 'pic', 'graphicFrame', 'cxnSp'].includes(name)) return;
        const ph = phOf(el);
        let place = placeOf(el);
        const from = ph && (layout.byIdx.get(ph.idx) || layout.byType.get(ph.type) || master.byIdx.get(ph.idx) || master.byType.get(ph.type));
        if (!place && from) place = from.place;
        if (!place && ph && /title/i.test(ph.type)) place = { x: SW * 0.05, y: SH * 0.05, w: SW * 0.9, h: SH * 0.18 };
        if (!place && ph) place = { x: SW * 0.05, y: SH * 0.27, w: SW * 0.9, h: SH * 0.65 };
        if (!place) return;
        const p = map(place);
        const d = document.createElement('div');
        d.className = 'ppt-el';
        Object.assign(d.style, { left: pct(p.x, SW), top: pct(p.y, SH), width: pct(p.w, SW), height: pct(p.h, SH) });
        if (name === 'pic') {
          const bl = first(kid(el, 'blipFill'), 'blip');
          const u = bl && (await picUrl(rels, rid(bl)));
          if (!u) return;
          d.classList.add('ppt-pic');
          const img = document.createElement('img');
          img.alt = '';
          img.src = u;
          d.appendChild(img);
          slide.appendChild(d);
          return;
        }
        if (name === 'graphicFrame') {
          const tbl = first(el, 'tbl');
          if (!tbl) return;
          const table = document.createElement('table');
          for (const tr of all(tbl, 'tr')) {
            const row = table.insertRow();
            for (const tc of kids(tr, 'tc')) {
              const td = row.insertCell();
              td.textContent = all(tc, 't').map((x) => x.textContent).join(' ');
              const span = num(tc.getAttribute('gridSpan'), 1);
              if (span > 1) td.colSpan = span;
            }
          }
          table.style.fontSize = cq(1400);
          d.appendChild(table);
          slide.appendChild(d);
          return;
        }
        const spPr = kid(el, 'spPr');
        const fill = srgb(kid(spPr, 'solidFill'));
        if (fill) d.style.background = fill;
        const ln = kid(spPr, 'ln');
        const lc = ln && srgb(kid(ln, 'solidFill'));
        if (lc) d.style.border = `${Math.max(1, num(ln.getAttribute('w'), 12700) / 12700)}px solid ${lc}`;
        if (first(spPr, 'prstGeom')?.getAttribute('prst') === 'ellipse') d.style.borderRadius = '50%';
        else if (first(spPr, 'prstGeom')?.getAttribute('prst') === 'roundRect') d.style.borderRadius = '8%';
        const body = kid(el, 'txBody');
        if (body) {
          const bp = kid(body, 'bodyPr');
          const anchor = bp?.getAttribute('anchor') || (ph && /title/i.test(ph.type) ? 'ctr' : 't');
          d.style.justifyContent = anchor === 'ctr' ? 'center' : anchor === 'b' ? 'flex-end' : 'flex-start';
          const baseSz = (from && from.sz) || (ph && /title/i.test(ph.type) ? master.titleSz || 4400 : ph ? master.bodySz || 2800 : 1800);
          for (const para of kids(body, 'p')) {
            const pPr = kid(para, 'pPr');
            const el2 = document.createElement('p');
            el2.className = 'ppt-p';
            const algn = pPr?.getAttribute('algn') || (ph && /ctrTitle|subTitle/.test(ph.type) ? 'ctr' : '');
            if (algn) el2.style.textAlign = { ctr: 'center', r: 'right', just: 'justify' }[algn] || 'left';
            let size = 0;
            // Bullets: asked for here, or a body placeholder's (the master gives them) unless turned off
            const bullet = pPr && (first(pPr, 'buChar') || first(pPr, 'buAutoNum')) ? true : pPr && first(pPr, 'buNone') ? false : !!ph && ph.type === 'body' && !!para.textContent.trim();
            if (bullet) el2.append('• ');
            for (const r of para.children) {
              if (r.localName === 'br') { el2.append('\n'); continue; }
              if (r.localName !== 'r' && r.localName !== 'fld') continue;
              const rPr = kid(r, 'rPr');
              const span = document.createElement('span');
              span.textContent = kid(r, 't')?.textContent || '';
              const s2 = num(rPr?.getAttribute('sz'));
              if (s2) { span.style.fontSize = cq(s2); size = Math.max(size, s2); }
              if (rPr?.getAttribute('b') === '1') span.style.fontWeight = '700';
              if (rPr?.getAttribute('i') === '1') span.style.fontStyle = 'italic';
              if (rPr?.getAttribute('u') && rPr.getAttribute('u') !== 'none') span.style.textDecoration = 'underline';
              const col = srgb(kid(rPr, 'solidFill'));
              if (col) span.style.color = col;
              el2.appendChild(span);
            }
            el2.style.fontSize = cq(size || baseSz);
            d.appendChild(el2);
          }
        }
        if (!d.textContent.trim() && !fill && !lc) return;
        slide.appendChild(d);
      };
      const tree = first(first(doc, 'cSld'), 'spTree');
      if (tree) for (const c of tree.children) await add(c, (p) => p);
      const no = document.createElement('span');
      no.className = 'ppt-n';
      no.textContent = `${n + 1} / ${ids.length}`;
      slide.appendChild(no);
      box.appendChild(slide);
    }
    if (!box.children.length) {
      const p = document.createElement('p');
      p.className = 'office-note';
      p.textContent = tr('This presentation has no slides to show.');
      box.appendChild(p);
    } else if (ids.length > SLIDES) {
      const p = document.createElement('p');
      p.className = 'office-note';
      p.textContent = tr('Only the first {n} slides are shown. Download the file to see them all.', { n: SLIDES });
      box.appendChild(p);
    }
    box.pictures = urls; // object URLs, freed by whoever closes the preview (or when the page goes)
    return box;
  }

  // The preview of a .docx or .xlsx as an element, or an error
  async function render(blob, name, type) {
    if (!styled) {
      styled = true;
      const s = document.createElement('style');
      s.textContent = STYLE;
      document.head.appendChild(s);
    }
    const kind = kindOf(name || '', type || '');
    if (!kind || !can()) throw new Error('unsupported');
    const entries = await zipEntries(blob);
    return kind === 'docx' ? docx(blob, entries) : kind === 'pptx' ? pptx(blob, entries) : xlsx(blob, entries);
  }
  window.OfficePreview = Object.assign(window.OfficePreview || {}, { kindOf, can, render });
})();
