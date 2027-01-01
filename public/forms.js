// OmniBeam: sign-up and RSVP forms (2027-01-01), ⋯ menu > More ways to share > Sign-up or RSVP form. Loaded by
// app.js the first time it is opened (and for /?forms=1).
//   - Make a form from a ready start (RSVP for an event, a sign-up sheet, or empty): a title, a note, when and where,
//     and questions (short or long answer, one or several choices, a number, yes/no/maybe). Optional: how many
//     answers it takes (places), and how long it stays open.
//   - The questions are encrypted here (AES-GCM, the key goes after # in the /f/<id># link and never reaches the
//     server). The answering page (formpage.js) seals each answer for this device alone: ECDH P-256 with this
//     form's own key pair, whose private half stays in this browser (localStorage omnibeam-forms). So only this
//     device can read the answers, not the server and not other people who have the link.
//   - Answers: a count per choice, totals for numbers, everyone's answers in a table, Save as Excel or CSV, Copy
//     link, QR code, close or open again, delete.
// Uses app.js's helpers ($, t, toast, escapeHtml, loadScript, loadQr, wsSend) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-forms';
  const MAX_QS = 20;
  const esc = (s) => escapeHtml(String(s ?? ''));
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const b64u = (u8) => b64(u8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const KINDS = [['short', 'Short answer'], ['long', 'Long answer'], ['one', 'One choice'], ['many', 'Several choices'], ['num', 'A number'], ['yn', 'Yes, no or maybe']];
  const STARTS = {
    rsvp: () => ({ title: t('You are invited'), qs: [
      { k: 'short', label: t('Your name'), req: true },
      { k: 'yn', label: t('Will you come?'), req: true },
      { k: 'num', label: t('How many people are coming with you?') },
      { k: 'long', label: t('A message (if you like)') }] }),
    signup: () => ({ title: t('Sign-up sheet'), qs: [
      { k: 'short', label: t('Your name'), req: true },
      { k: 'short', label: t('Phone or email') },
      { k: 'one', label: t('Pick one'), opts: [1, 2, 3].map((n) => t('Option {n}', { n })) }] }),
    empty: () => ({ title: '', qs: [{ k: 'short', label: t('Your name'), req: true }] }),
  };
  const YN = () => [t('Yes'), t('No'), t('Maybe')];
  const list = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((f) => f && f.id && f.expires > Date.now()); } catch { return []; } };
  const keep = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, 50))); } catch {} };
  const linkOf = (f) => `${location.origin}/f/${f.id}#${f.key}`;
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

  const STYLE = `
.forms-dialog { width: min(640px, 96vw); }
.fm-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.fm-starts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 8px 0; }
.fm-starts button { padding: 12px 8px; border-radius: 12px; border: 1px solid rgba(127,127,127,.3); background: rgba(127,127,127,.08); color: inherit; font: inherit; cursor: pointer; display: flex; flex-direction: column; align-items: center; gap: 4px; }
.fm-starts button b { font-size: 22px; }
.fm-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.fm-grid label, .fm-one label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; }
.forms-dialog input[type=text], .forms-dialog input[type=number], .forms-dialog textarea, .forms-dialog select { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; width: 100%; min-width: 0; }
.fm-q { position: relative; padding: 10px; padding-inline-end: 40px; border-radius: 12px; background: rgba(127,127,127,.08); margin: 6px 0; display: grid; grid-template-columns: 1fr 180px; gap: 6px; }
.fm-q textarea { grid-column: 1 / -1; }
.fm-q .fm-req { grid-column: 1 / -1; display: flex; gap: 6px; align-items: center; font-size: 13px; }
.fm-q [data-fm=del] { position: absolute; top: 6px; inset-inline-end: 6px; border: 0; background: none; color: inherit; font-size: 18px; cursor: pointer; opacity: .7; }
.fm-list { list-style: none; padding: 0; margin: 6px 0; }
.fm-list li { display: flex; gap: 8px; align-items: center; justify-content: space-between; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.08); margin: 4px 0; }
.fm-list li span { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.fm-link { overflow-wrap: anywhere; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.12); font-size: 14px; user-select: all; }
.fm-qr { display: block; width: 180px; height: 180px; margin: 8px auto; image-rendering: pixelated; background: #fff; border-radius: 8px; }
.fm-sum { display: grid; gap: 10px; margin: 10px 0; }
.fm-sum h5 { margin: 0 0 4px; font-size: 14px; }
.fm-bar { display: grid; grid-template-columns: minmax(70px, 30%) 1fr 48px; gap: 8px; align-items: center; font-size: 13px; margin: 3px 0; }
.fm-bar i { display: block; height: 12px; border-radius: 6px; background: var(--accent, #5248e8); min-width: 2px; }
.fm-table { overflow: auto; max-height: 320px; border-radius: 10px; border: 1px solid rgba(127,127,127,.25); }
.fm-table table { border-collapse: collapse; font-size: 13px; width: 100%; }
.fm-table th, .fm-table td { padding: 6px 8px; border-bottom: 1px solid rgba(127,127,127,.18); text-align: start; vertical-align: top; white-space: pre-wrap; }
.fm-table th { position: sticky; top: 0; background: var(--card, #fff); }
.forms-dialog [hidden] { display: none !important; }
@media (max-width: 560px) { .fm-grid, .fm-q { grid-template-columns: 1fr; } .fm-starts { grid-template-columns: 1fr; } }
`;
  let dlg = null;
  let view = 'list';
  let edit = null; // the form being made: { title, note, when, where, qs, max, hours, from }
  let open = null; // the form whose answers are shown: { rec, def, answers: [{ at, a }] }

  // ---------- Crypto ----------
  async function seal(def) {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    const priv = await crypto.subtle.exportKey('jwk', pair.privateKey);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify({ ...def, v: 1, pub: b64(pub) }));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
    const body = new Uint8Array(12 + ct.length);
    body.set(iv);
    body.set(ct, 12);
    return { body, key: b64u(raw), priv };
  }
  async function openAnswer(priv, a) {
    const mine = await crypto.subtle.importKey('jwk', priv, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
    const theirs = await crypto.subtle.importKey('raw', unb64(a.e), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const key = await crypto.subtle.deriveKey({ name: 'ECDH', public: theirs }, mine, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(a.iv) }, key, unb64(a.c));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function readForm(rec, b64body) {
    const bytes = unb64(b64body);
    const key = await crypto.subtle.importKey('raw', unb64(rec.key), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }

  // ---------- Server ----------
  async function publish(e) {
    const def = {
      title: e.title.trim().slice(0, 140), note: e.note.trim().slice(0, 2000), when: e.when.trim().slice(0, 140), where: e.where.trim().slice(0, 300),
      from: e.from.trim().slice(0, 80),
      qs: e.qs.filter((q) => q.label.trim()).slice(0, MAX_QS).map((q, i) => ({
        id: 'q' + (i + 1), k: q.k, label: q.label.trim().slice(0, 300), req: !!q.req,
        ...(q.k === 'one' || q.k === 'many' ? { opts: q.opts.map((o) => o.trim().slice(0, 120)).filter(Boolean).slice(0, 30) } : {}),
        ...(q.k === 'yn' ? { opts: YN() } : {}),
      })),
    };
    if (!def.title) throw Object.assign(new Error(t('Give the form a title')), { mine: 1 });
    if (!def.qs.length) throw Object.assign(new Error(t('Add at least one question')), { mine: 1 });
    if (def.qs.some((q) => (q.k === 'one' || q.k === 'many') && q.opts.length < 2)) throw Object.assign(new Error(t('A choice question needs at least two choices (one per line)')), { mine: 1 });
    const { body, key, priv } = await seal(def);
    const r = await fetch('/api/form', { method: 'POST', body, headers: { 'X-Form-Hours': String(e.hours), 'X-Form-Max': String(e.max || 0) } });
    if (r.status === 429) throw Object.assign(new Error(t('Too many attempts. Wait a few minutes and try again.')), { mine: 1 });
    if (!r.ok) throw new Error('form ' + r.status);
    const j = await r.json();
    const rec = { id: j.id, token: j.token, key, priv, title: def.title, made: Date.now(), expires: j.expires, max: e.max || 0, seen: 0 };
    keep([rec, ...list()]);
    return rec;
  }
  async function loadAnswers(rec) {
    const [fr, ar] = await Promise.all([
      fetch(`/api/form/${rec.id}`, { cache: 'no-store' }),
      fetch(`/api/form/${rec.id}/a`, { cache: 'no-store', headers: { 'X-Form-Token': rec.token } }),
    ]);
    if (fr.status === 404 || ar.status === 404) { keep(list().filter((f) => f.id !== rec.id)); throw Object.assign(new Error(t('This form doesn\'t exist or has expired.')), { mine: 1 }); }
    if (!fr.ok || !ar.ok) throw new Error('answers');
    const def = await readForm(rec, (await fr.json()).form);
    const aj = await ar.json();
    const answers = [];
    for (const a of aj.answers) { try { answers.push({ at: a.at, a: (await openAnswer(rec.priv, a)).a || {} }); } catch {} }
    const l = list();
    const mine = l.find((f) => f.id === rec.id);
    if (mine) { mine.seen = answers.length; keep(l); }
    return { rec, def, answers, state: aj };
  }
  // A cell of the table: an answer as text
  const cell = (q, v) => (v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v));
  function rowsOf(o) {
    const head = [t('When'), ...o.def.qs.map((q) => q.label)];
    return [head, ...o.answers.map((x) => [new Date(x.at).toLocaleString(), ...o.def.qs.map((q) => cell(q, x.a[q.id]))])];
  }
  // Counts per choice and totals of numbers
  function summary(o) {
    const out = [];
    for (const q of o.def.qs) {
      if (q.opts) {
        const n = Object.fromEntries(q.opts.map((x) => [x, 0]));
        for (const x of o.answers) for (const v of [].concat(x.a[q.id] ?? [])) if (v in n) n[v]++;
        out.push({ q, bars: Object.entries(n) });
      } else if (q.k === 'num') {
        let sum = 0, k = 0;
        for (const x of o.answers) { const v = Number(x.a[q.id]); if (Number.isFinite(v)) { sum += v; k++; } }
        out.push({ q, total: sum, k });
      }
    }
    return out;
  }
  function csvOf(rows) {
    const q = (s) => (/[",\n\r;]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
    return '\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n');
  }
  const fileName = (title, ext) => `${String(title || 'form').replace(/[\\/:*?"<>|]+/g, '-').trim().slice(0, 60) || 'form'} answers.${ext}`;

  // ---------- Window ----------
  function dialog() {
    if (dlg) return dlg;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-forms';
    dlg.className = 'forms-dialog';
    dlg.setAttribute('aria-labelledby', 'fm-title');
    dlg.innerHTML = `<h3 id="fm-title"></h3>
      <div data-v="list">
        <p class="muted small">${esc(t('Make a form people fill in from a link: an RSVP for a party or a wedding, a sign-up sheet, a quick question. Only this device can read the answers: they are end-to-end encrypted.'))}</p>
        <div class="fm-starts">
          <button type="button" data-fm="start" data-s="rsvp"><b>🎉</b>${esc(t('RSVP for an event'))}</button>
          <button type="button" data-fm="start" data-s="signup"><b>📋</b>${esc(t('Sign-up sheet'))}</button>
          <button type="button" data-fm="start" data-s="empty"><b>📝</b>${esc(t('Empty form'))}</button>
        </div>
        <h4>${esc(t('Your forms'))}</h4>
        <p class="muted small fm-none">${esc(t('None yet.'))}</p>
        <ul class="fm-list"></ul>
      </div>
      <div data-v="edit" hidden>
        <div class="fm-grid">
          <label class="fm-wide"><span>${esc(t('Title'))}</span><input type="text" data-e="title" maxlength="140" dir="auto"></label>
          <label><span>${esc(t('Your name (they see it)'))}</span><input type="text" data-e="from" maxlength="80" dir="auto" autocomplete="name"></label>
          <label><span>${esc(t('When (if it is an event)'))}</span><input type="text" data-e="when" maxlength="140" dir="auto"></label>
          <label><span>${esc(t('Where'))}</span><input type="text" data-e="where" maxlength="300" dir="auto"></label>
        </div>
        <div class="fm-one"><label><span>${esc(t('A note for people (if you like)'))}</span><textarea data-e="note" rows="2" maxlength="2000" dir="auto"></textarea></label></div>
        <h4>${esc(t('Questions'))}</h4>
        <div class="fm-qs"></div>
        <div class="fm-row"><button type="button" class="btn ghost" data-fm="addq">＋ ${esc(t('Add a question'))}</button></div>
        <div class="fm-grid">
          <label><span>${esc(t('Most answers (places); empty = no limit'))}</span><input type="number" data-e="max" min="0" max="1000" step="1" inputmode="numeric"></label>
          <label><span>${esc(t('Keep it open for'))}</span><select data-e="hours"><option value="24">${esc(t('1 day'))}</option><option value="72">${esc(t('3 days'))}</option><option value="168">${esc(t('7 days'))}</option><option value="720" selected>${esc(t('30 days'))}</option><option value="2160">${esc(t('90 days'))}</option></select></label>
        </div>
        <div class="fm-row"><button type="button" class="btn" data-fm="make">${esc(t('Make the form link'))}</button><button type="button" class="btn ghost" data-fm="back">${esc(t('Back'))}</button></div>
      </div>
      <div data-v="show" hidden>
        <h4 class="fm-name" dir="auto"></h4>
        <p class="fm-link"></p>
        <div class="fm-row"><button type="button" class="btn" data-fm="copy">${esc(t('Copy link'))}</button><button type="button" class="btn ghost" data-fm="share" hidden>${esc(t('Share'))}</button><button type="button" class="btn ghost" data-fm="qr">${esc(t('QR code'))}</button><button type="button" class="btn ghost" data-fm="invite">${esc(t('Make an invitation card'))}</button></div>
        <canvas class="fm-qr" hidden width="1" height="1"></canvas>
        <p class="small fm-count" role="status"></p>
        <div class="fm-sum"></div>
        <div class="fm-table"></div>
        <div class="fm-row"><button type="button" class="btn ghost" data-fm="refresh">${esc(t('Refresh'))}</button><button type="button" class="btn ghost" data-fm="xlsx">${esc(t('Save as Excel'))}</button><button type="button" class="btn ghost" data-fm="csv">${esc(t('Save as CSV'))}</button></div>
        <div class="fm-row"><button type="button" class="btn ghost" data-fm="close-form"></button><button type="button" class="btn ghost" data-fm="delete">${esc(t('Delete'))}</button><button type="button" class="btn ghost" data-fm="back">${esc(t('Back'))}</button></div>
      </div>
      <p class="small fm-say" role="status"></p>
      <div class="row"><button type="button" class="btn ghost" data-fm="x">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('input', (e) => { if (e.target.closest('.fm-q, [data-e]')) readEdit(); });
    dlg.addEventListener('change', (e) => { if (e.target.matches('[data-q=k]')) { readEdit(); paintQs(); } });
    return dlg;
  }
  const say = (s) => { $('.fm-say', dlg).textContent = s || ''; };
  function show(v) {
    view = v;
    for (const el of dlg.querySelectorAll('[data-v]')) el.hidden = el.dataset.v !== v;
    $('#fm-title', dlg).textContent = v === 'edit' ? t('New form') : t('Sign-up or RSVP form');
    say('');
  }
  function paintList() {
    const l = list();
    $('.fm-none', dlg).hidden = l.length > 0;
    $('.fm-list', dlg).innerHTML = l.map((f) => `<li><span dir="auto">${esc(f.title)}</span><span class="muted small">${esc(t('Open until {date}', { date: when(f.expires) }))}</span><button type="button" class="btn ghost small" data-fm="open" data-id="${esc(f.id)}">${esc(t('Answers'))}</button></li>`).join('');
  }
  // ---------- Making ----------
  function startEdit(kind) {
    const s = (STARTS[kind] || STARTS.empty)();
    let from = '';
    try { from = localStorage.getItem('omnibeam-name') || ''; } catch {}
    edit = { title: s.title, note: '', when: '', where: '', from, qs: s.qs.map((q) => ({ req: false, opts: [], ...q })), max: '', hours: 720 };
    for (const k of ['title', 'note', 'when', 'where', 'from', 'max']) $(`[data-e=${k}]`, dlg).value = edit[k];
    $('[data-e=hours]', dlg).value = '720';
    paintQs();
    show('edit');
    $('[data-e=title]', dlg).focus();
  }
  function paintQs() {
    $('.fm-qs', dlg).innerHTML = edit.qs.map((q, i) => `<div class="fm-q" data-i="${i}">
      <input type="text" data-q="label" maxlength="300" dir="auto" value="${esc(q.label)}" placeholder="${esc(t('Question'))}" aria-label="${esc(t('Question'))}">
      <select data-q="k" aria-label="${esc(t('Kind of answer'))}">${KINDS.map(([k, l]) => `<option value="${k}"${q.k === k ? ' selected' : ''}>${esc(t(l))}</option>`).join('')}</select>
      ${q.k === 'one' || q.k === 'many' ? `<textarea data-q="opts" rows="3" dir="auto" placeholder="${esc(t('The choices, one per line'))}" aria-label="${esc(t('The choices, one per line'))}">${esc(q.opts.join('\n'))}</textarea>` : ''}
      <label class="fm-req"><input type="checkbox" data-q="req"${q.req ? ' checked' : ''}> ${esc(t('Must be answered'))}</label>
      <button type="button" data-fm="del" aria-label="${esc(t('Remove'))}">✕</button></div>`).join('');
    $('[data-fm=addq]', dlg).disabled = edit.qs.length >= MAX_QS;
  }
  function readEdit() {
    if (!edit) return;
    for (const k of ['title', 'note', 'when', 'where', 'from', 'max']) edit[k] = $(`[data-e=${k}]`, dlg).value;
    edit.hours = Number($('[data-e=hours]', dlg).value) || 720;
    for (const div of dlg.querySelectorAll('.fm-q')) {
      const q = edit.qs[Number(div.dataset.i)];
      if (!q) continue;
      q.label = $('[data-q=label]', div).value;
      q.k = $('[data-q=k]', div).value;
      q.req = $('[data-q=req]', div).checked;
      const o = $('[data-q=opts]', div);
      if (o) q.opts = o.value.split('\n');
    }
  }
  // ---------- Answers ----------
  async function showForm(rec) {
    show('show');
    $('.fm-name', dlg).textContent = rec.title;
    $('.fm-link', dlg).textContent = linkOf(rec);
    $('[data-fm=share]', dlg).hidden = !navigator.share;
    $('.fm-qr', dlg).hidden = true;
    $('.fm-count', dlg).textContent = t('Loading…');
    $('.fm-sum', dlg).innerHTML = '';
    $('.fm-table', dlg).innerHTML = '';
    open = { rec, def: null, answers: [] };
    try {
      const o = await loadAnswers(rec);
      if (open?.rec !== rec) return;
      open = o;
      paintAnswers();
    } catch (err) {
      $('.fm-count', dlg).textContent = err.mine ? err.message : t('Check the internet connection.');
      if (err.mine) paintList();
    }
  }
  function paintAnswers() {
    const o = open;
    const st = o.state;
    const n = o.answers.length;
    let line = t('{n} answers', { n });
    if (st.max) line += ' · ' + t('{n} places left', { n: st.left });
    if (st.closed) line += ' · ' + t('Closed: no more answers');
    $('.fm-count', dlg).textContent = line;
    $('[data-fm=close-form]', dlg).textContent = st.closed && !(st.max && st.n >= st.max) ? t('Open it again') : t('Close it (no more answers)');
    $('.fm-sum', dlg).innerHTML = summary(o).map((s) => {
      if (s.bars) {
        const top = Math.max(1, ...s.bars.map((b) => b[1]));
        return `<div><h5 dir="auto">${esc(s.q.label)}</h5>${s.bars.map(([k, v]) => `<div class="fm-bar"><span dir="auto">${esc(k)}</span><i style="width:${Math.round((v / top) * 100)}%"></i><b>${v}</b></div>`).join('')}</div>`;
      }
      return `<div><h5 dir="auto">${esc(s.q.label)}</h5><p class="small">${esc(t('Total: {n}', { n: s.total.toLocaleString() }))}</p></div>`;
    }).join('');
    const rows = rowsOf(o);
    $('.fm-table', dlg).innerHTML = n ? `<table><tr>${rows[0].map((h) => `<th dir="auto">${esc(h)}</th>`).join('')}</tr>${rows.slice(1).reverse().map((r) => `<tr>${r.map((c) => `<td dir="auto">${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : '';
  }
  async function saveRows(kind) {
    if (!open?.def) return;
    const rows = rowsOf(open);
    let file;
    if (kind === 'csv') file = new File([csvOf(rows)], fileName(open.rec.title, 'csv'), { type: 'text/csv' });
    else {
      await loadScript('/super9.js?v=2');
      const blob = await window.Super9.xlsx([{ name: t('Answers'), rows }]);
      file = new File([blob], fileName(open.rec.title, 'xlsx'), { type: blob.type });
    }
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(file), download: file.name });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  async function paintQr(text) {
    await loadQr();
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount(), cell = 6, m = 3;
    const c = $('.fm-qr', dlg);
    c.width = c.height = (n + m * 2) * cell;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.isDark(r, k)) g.fillRect((k + m) * cell, (r + m) * cell, cell, cell);
    c.hidden = false;
  }
  async function onClick(e) {
    const b = e.target.closest('[data-fm]');
    if (!b) return;
    const act = b.dataset.fm;
    try {
      if (act === 'x') dlg.close();
      else if (act === 'start') startEdit(b.dataset.s);
      else if (act === 'back') { show('list'); paintList(); }
      else if (act === 'addq') { readEdit(); edit.qs.push({ k: 'short', label: '', req: false, opts: [] }); paintQs(); $('.fm-q:last-child [data-q=label]', dlg)?.focus(); }
      else if (act === 'del') { readEdit(); edit.qs.splice(Number(b.closest('.fm-q').dataset.i), 1); paintQs(); }
      else if (act === 'make') {
        readEdit();
        b.disabled = true;
        say(t('Making the link…'));
        try {
          const rec = await publish({ ...edit, max: Math.max(0, Math.min(1000, Math.floor(Number(edit.max) || 0))) });
          edit = null;
          await showForm(rec);
          say(t('Done. Send the link to the people you want to answer.'));
        } finally { b.disabled = false; }
      } else if (act === 'open') { const rec = list().find((f) => f.id === b.dataset.id); if (rec) showForm(rec); }
      else if (act === 'refresh') { if (open?.rec) showForm(open.rec); }
      else if (act === 'copy') { try { await navigator.clipboard.writeText(linkOf(open.rec)); toast(t('Link copied')); } catch { toast(linkOf(open.rec)); } }
      else if (act === 'share') navigator.share({ title: open.rec.title, url: linkOf(open.rec) }).catch(() => {});
      else if (act === 'qr') await paintQr(linkOf(open.rec));
      else if (act === 'invite') {
        // The invitation card maker (File tools), with this form's QR code on it
        window.obInviteLink = { url: linkOf(open.rec), title: open.rec.title };
        dlg.close();
        loadFileTools().then(() => window.FileTools.openTab('invite'), (err) => toast(err.message));
      } else if (act === 'xlsx' || act === 'csv') await saveRows(act);
      else if (act === 'close-form') {
        const st = open?.state;
        if (!st) return;
        const closed = !(st.closed && !(st.max && st.n >= st.max));
        const r = await fetch(`/api/form/${open.rec.id}/close`, { method: 'POST', headers: { 'X-Form-Token': open.rec.token }, body: JSON.stringify({ closed }) });
        if (!r.ok) throw new Error('close');
        open.state = await r.json();
        paintAnswers();
      } else if (act === 'delete') {
        if (!confirm(t('Delete this form and all its answers?'))) return;
        await fetch(`/api/form/${open.rec.id}`, { method: 'DELETE', headers: { 'X-Form-Token': open.rec.token } }).catch(() => {});
        keep(list().filter((f) => f.id !== open.rec.id));
        open = null;
        show('list');
        paintList();
      }
    } catch (err) {
      if (!err?.mine) console.warn('forms', err);
      say(err?.mine ? err.message : t('Something went wrong. Try again.'));
    }
  }
  function openForms(id) {
    dialog();
    show('list');
    paintList();
    if (!dlg.open) dlg.showModal();
    const rec = id && list().find((f) => f.id === id);
    if (rec) showForm(rec);
  }
  // Forms whose answers this device hasn't seen yet (for the ⋯ menu dot): checked when asked
  async function newAnswers() {
    let n = 0;
    for (const f of list().slice(0, 10)) {
      try {
        const r = await fetch(`/api/form/${f.id}`, { cache: 'no-store' });
        if (r.ok) n += Math.max(0, (await r.json()).n - (f.seen || 0));
      } catch {}
    }
    return n;
  }
  window.Forms = { open: openForms, list, seal, openAnswer, readForm, summary, rowsOf, csvOf, newAnswers, STARTS };
})();
