// OmniBeam: the page of a sign-up or RSVP form, /f/<id>#<key> (2027-01-01). Made in ⋯ menu > Sign-up or RSVP form
// (forms.js). The questions are encrypted (AES-GCM, the key is after # in the link and never reaches the server) and
// opened here. The answer is sealed for the maker alone: a new ECDH P-256 key pair on this page + the maker's public
// key (inside the encrypted form) give an AES-GCM key that only the maker's device can make again. The server keeps
// the sealed answer (server.js handleForm) and knows only how many came. Words from the app's language files.
'use strict';
(function () {
  const $ = (s) => document.getElementById(s);
  const LANGV = (document.currentScript && document.currentScript.dataset.langv) || '1';
  const LANGS = ['ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh'];
  let lang = 'en';
  try { lang = localStorage.getItem('omnibeam-lang') || ''; } catch {}
  if (!LANGS.includes(lang)) lang = (navigator.languages || [navigator.language || 'en']).map((l) => String(l).slice(0, 2).toLowerCase()).find((l) => LANGS.includes(l)) || 'en';
  let strings = {};
  const t = (s, vars) => {
    let out = strings[s] || s;
    for (const [k, v] of Object.entries(vars || {})) out = out.split(`{${k}}`).join(v);
    return out;
  };
  const loadScript = (src) => new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('load'));
    document.head.appendChild(s);
  });
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const status = (text) => { $('fp-status').textContent = text; $('fp-status').hidden = !text; };
  const unb64 = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); };
  const id = (location.pathname.match(/^\/f\/([A-Za-z0-9_-]{8,40})$/) || [])[1];
  const keyText = location.hash.slice(1);
  const DONE_KEY = 'omnibeam-answered';
  let def = null;

  async function decrypt(b64body) {
    const bytes = unb64(b64body);
    const key = await crypto.subtle.importKey('raw', unb64(keyText), 'AES-GCM', false, ['decrypt']);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function sealAnswer(a) {
    const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    const maker = await crypto.subtle.importKey('raw', unb64(def.pub), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const key = await crypto.subtle.deriveKey({ name: 'ECDH', public: maker }, pair.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify({ v: 1, a }))));
    return { e: b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))), iv: b64(iv), c: b64(c) };
  }
  function paint(st) {
    document.title = `${def.title} | OmniBeam`;
    $('fp-title').textContent = def.title;
    const meta = [];
    if (def.from) meta.push(`<span>${esc(t('From {name}', { name: def.from }))}</span>`);
    if (def.when) meta.push(`<span>🗓️ ${esc(def.when)}</span>`);
    if (def.where) meta.push(`<span>📍 ${esc(def.where)}</span>`);
    if (def.note) meta.push(`<p class="fp-note" dir="auto">${esc(def.note)}</p>`);
    if (st.max) meta.push(`<span><b>${esc(t('{n} places left', { n: st.left }))}</b></span>`);
    $('fp-meta').innerHTML = meta.join('');
    $('fp-qs').innerHTML = def.qs.map((q) => {
      const head = `<b id="l-${q.id}" dir="auto">${esc(q.label)}${q.req ? '<span class="req" aria-hidden="true">*</span>' : ''}</b>`;
      const aria = `aria-labelledby="l-${q.id}"${q.req ? ' aria-required="true"' : ''}`;
      let box = '';
      if (q.k === 'short') box = `<input type="text" name="${q.id}" maxlength="300" dir="auto" ${aria}>`;
      else if (q.k === 'long') box = `<textarea name="${q.id}" rows="3" maxlength="2000" dir="auto" ${aria}></textarea>`;
      else if (q.k === 'num') box = `<input type="number" name="${q.id}" inputmode="decimal" step="any" ${aria}>`;
      else if (q.opts) {
        const type = q.k === 'many' ? 'checkbox' : 'radio';
        box = `<div class="fp-opts${q.k === 'yn' ? ' fp-yn' : ''}" role="${type === 'radio' ? 'radiogroup' : 'group'}" ${aria}>${q.opts.map((o, i) => `<label><input type="${type}" name="${q.id}" value="${i}"><span dir="auto">${esc(o)}</span></label>`).join('')}</div>`;
      }
      return `<div class="fp-q">${head}${box}</div>`;
    }).join('');
    $('fp-form').hidden = false;
  }
  function collect() {
    const a = {};
    const form = $('fp-form');
    for (const q of def.qs) {
      let v;
      if (q.opts) {
        const picked = [...form.querySelectorAll(`[name="${q.id}"]:checked`)].map((x) => q.opts[Number(x.value)]).filter((x) => x != null);
        v = q.k === 'many' ? picked : picked[0];
        if (q.k === 'many' && !picked.length) v = undefined;
      } else {
        const el = form.querySelector(`[name="${q.id}"]`);
        v = el ? el.value.trim() : '';
        if (q.k === 'num' && v !== '') v = Number(v);
        if (v === '') v = undefined;
      }
      if (q.req && (v == null || (Array.isArray(v) && !v.length))) return { missing: q };
      if (v != null) a[q.id] = v;
    }
    return { a };
  }
  async function send(e) {
    e.preventDefault();
    const { a, missing } = collect();
    if (missing) {
      $('fp-err').textContent = t('Please answer: {q}', { q: missing.label });
      $('fp-form').querySelector(`[name="${missing.id}"]`)?.focus();
      return;
    }
    $('fp-err').textContent = '';
    $('fp-send').disabled = true;
    try {
      const body = JSON.stringify(await sealAnswer(a));
      const r = await fetch(`/api/form/${id}/a`, { method: 'POST', body, headers: { 'Content-Type': 'application/json' } });
      if (r.status === 410) { const j = await r.json().catch(() => ({})); $('fp-form').hidden = true; return status(j.error === 'full' ? t('Sorry, all the places are taken.') : t('This form is closed: it takes no more answers.')); }
      if (r.status === 429) throw Object.assign(new Error(t('Too many attempts. Wait a few minutes and try again.')), { mine: 1 });
      if (!r.ok) throw new Error('send');
      $('fp-form').hidden = true;
      $('fp-done').hidden = false;
      status('');
      try { const done = JSON.parse(localStorage.getItem(DONE_KEY) || '[]'); localStorage.setItem(DONE_KEY, JSON.stringify([id, ...done.filter((x) => x !== id)].slice(0, 100))); } catch {}
    } catch (err) {
      $('fp-err').textContent = err.mine ? err.message : t('Check the internet connection.');
    } finally { $('fp-send').disabled = false; }
  }

  async function start() {
    if (lang !== 'en') {
      try {
        await loadScript(`/lang/${lang}.js?v=${LANGV}`);
        strings = (window.OB_LANGS && window.OB_LANGS[lang] && window.OB_LANGS[lang].strings) || {};
        document.documentElement.lang = lang;
        document.documentElement.dir = ['ar', 'ur', 'fa'].includes(lang) ? 'rtl' : 'ltr';
        for (const el of document.querySelectorAll('a[href="/"]')) el.href = `/${lang}/`;
      } catch {}
    }
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    document.title = `${t('A form to fill in')} | OmniBeam`;
    $('fp-form').onsubmit = send;
    if (!id || !/^[A-Za-z0-9_-]{20,}$/.test(keyText) || !window.crypto?.subtle) return status(t('This form could not be opened: the link may be incomplete. Ask for a new one.'));
    try {
      const r = await fetch(`/api/form/${id}`, { cache: 'no-store' });
      if (!r.ok) return status(t('This form doesn\'t exist or has expired.'));
      const j = await r.json();
      try { def = await decrypt(j.form); } catch { return status(t('This form could not be opened: the link may be incomplete. Ask for a new one.')); }
      paint(j);
      let done = [];
      try { done = JSON.parse(localStorage.getItem(DONE_KEY) || '[]'); } catch {}
      if (j.closed) { $('fp-form').hidden = true; return status(j.max && j.left === 0 ? t('Sorry, all the places are taken.') : t('This form is closed: it takes no more answers.')); }
      status(done.includes(id) ? t('You already answered from this device. You can send another answer if you need to.') : '');
    } catch { status(t('Check the internet connection.')); }
  }
  start();
})();
