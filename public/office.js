// OmniBeam: a preview of Word (.docx) and Excel (.xlsx) files, made in this browser (2026-11-29). Used by the share
// link page (get.js: Preview before downloading) and by Preview of a received file (media.js). Loaded on first use.
// A .docx or .xlsx is a ZIP of XML files: the ZIP is read here (its list at the end, each file inflated with the
// browser's DecompressionStream), then
//   - Word: the text of word/document.xml with headings, bold, italic, underline, lists, line breaks and tables
//     (no pictures, fonts or page layout);
//   - Excel: each sheet as a table (its first 500 rows and 50 columns), the values as saved in the file (the results
//     of formulas, not the formulas), with a button per sheet.
// Nothing is uploaded and no script in the file can run: only the text is read.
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
`;
  let styled = false;
  // The page's own translator: the share link page sets OfficePreview.t (get.js); the app's t (app.js) otherwise
  const tr = (s, v) => {
    const fn = window.OfficePreview.t || (typeof t === 'function' ? t : null);
    return fn ? fn(s, v) : s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m));
  };
  const kindOf = (name, type = '') => (/\.docx$/i.test(name) || /wordprocessingml\.document/.test(type) ? 'docx'
    : /\.xlsx$/i.test(name) || /spreadsheetml\.sheet/.test(type) ? 'xlsx' : '');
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
  const xml = (text) => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('xml');
    return doc;
  };
  // Elements by their name without the namespace prefix (w:p -> p)
  const kids = (el, name) => [...el.children].filter((c) => c.localName === name);
  const kid = (el, name) => [...el.children].find((c) => c.localName === name) || null;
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
    return kind === 'docx' ? docx(blob, entries) : xlsx(blob, entries);
  }
  window.OfficePreview = Object.assign(window.OfficePreview || {}, { kindOf, can, render });
})();
