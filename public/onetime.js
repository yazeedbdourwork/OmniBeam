// OmniBeam: the page of a secret note, /n/<id>#<key> (2026-12-15). Someone wrote a short text (a password, a code,
// an address…) in ⋯ menu, Secret note (super5.js). It is encrypted (AES-GCM, the key is after # in the link and
// never reaches the server). Nothing is fetched until the reader taps Show the note, so a chat app's link preview
// can't use it up; then the server sends it once and deletes it (server.js handleOnce), and it is decrypted here.
// The words come from the app's own language files (public/lang/).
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
  const status = (text) => { $('on-status').textContent = text; };
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const when = (at) => new Date(at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const id = (location.pathname.match(/^\/n\/([A-Za-z0-9_-]{8,40})$/) || [])[1];
  const keyText = location.hash.slice(1);
  let text = '';

  async function decrypt(bytes) {
    const key = await crypto.subtle.importKey('raw', fromB64u(keyText), 'AES-GCM', false, ['decrypt']);
    const b = new Uint8Array(bytes);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, key, b.subarray(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  const gone = () => status(t('This note doesn\'t exist or has expired.'));
  const wasRead = (at) => status(t('This note was already read ({date}), so it was deleted. If that wasn\'t you, tell the person who sent it.', { date: when(at || Date.now()) }));

  async function show() {
    $('on-show').disabled = true;
    status(t('Opening…'));
    try {
      const r = await fetch(`/api/once/${id}/open`, { method: 'POST' });
      if (r.status === 410) { const j = await r.json().catch(() => ({})); $('on-ask').hidden = true; return wasRead(j.at); }
      if (!r.ok) { $('on-ask').hidden = true; return gone(); }
      const note = await decrypt(await r.arrayBuffer());
      text = String(note.text || '');
      $('on-text').textContent = text;
      $('on-text').hidden = false;
      $('on-done').hidden = false;
      $('on-ask').hidden = true;
      status(note.from ? t('From {name}:', { name: String(note.from).slice(0, 80) }) : '');
      // Nothing of it stays in this tab's address or history
      history.replaceState(null, '', location.pathname);
    } catch {
      $('on-ask').hidden = true;
      status(t('This note could not be opened: the link may be incomplete. Ask for a new one.'));
    }
  }

  async function start() {
    if (lang !== 'en') {
      try {
        await loadScript(`/lang/${lang}.js?v=${LANGV}`);
        strings = (window.OB_LANGS && window.OB_LANGS[lang] && window.OB_LANGS[lang].strings) || {};
        document.documentElement.lang = lang;
        document.documentElement.dir = ['ar', 'ur', 'fa'].includes(lang) ? 'rtl' : 'ltr';
        for (const a of document.querySelectorAll('a[href="/"]')) a.href = `/${lang}/`;
      } catch {}
    }
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    document.title = `${t('A secret note for you')} | OmniBeam`;
    $('on-show').onclick = show;
    $('on-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(text); $('on-copy').textContent = t('Copied'); } catch { status(t('Could not copy')); }
    };
    if (!id || !/^[A-Za-z0-9_-]{20,}$/.test(keyText) || !window.crypto?.subtle) return status(t('This note could not be opened: the link may be incomplete. Ask for a new one.'));
    try {
      const r = await fetch(`/api/once/${id}`, { cache: 'no-store' });
      if (!r.ok) return gone();
      const j = await r.json();
      if (j.state === 'read') return wasRead(j.at);
      status(t('It can be read only once: after you open it, it is deleted. Open it when you are ready.'));
      $('on-ask').hidden = false;
    } catch { status(t('Check the internet connection.')); }
  }
  start();
})();
