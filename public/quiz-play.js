// OmniBeam: a player's page of a live quiz, /q or /q/<code> (2027-01-01). The host (quiz.js in the app) shows the
// questions on a big screen; here the player types the code and a name, then taps an answer for each question.
// It talks to the host through the server's WebSocket (server.js onQuiz). It never introduces itself as a device,
// so nobody on the same network sees it. After a dropped connection (a locked phone) it joins again as the same
// player (pid + pkey kept for this tab). Words from the app's language files.
'use strict';
(function () {
  const $ = (s) => document.getElementById(s);
  const LANGV = (document.currentScript && document.currentScript.dataset.langv) || '1';
  const LANGS = ['ar', 'bn', 'de', 'es', 'fa', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'pl', 'pt', 'ru', 'th', 'tr', 'ur', 'vi', 'zh'];
  const COLOURS = ['#7c3aed', '#0d9488', '#ea580c', '#db2777'];
  const LETTERS = ['A', 'B', 'C', 'D'];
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
  const status = (text) => { $('qp-status').textContent = text || ''; };
  const SESSION = 'omnibeam-quiz-me';
  let ws = null;
  let me = null; // { code, pid, pkey, name }
  let wanted = null; // { code, name } while joining
  let q = null; // the question on screen: { id, s, end }
  let tick = 0;
  let retry = 0;
  try { me = JSON.parse(sessionStorage.getItem(SESSION) || 'null'); } catch {}

  function connect() {
    try { ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`); } catch { return later(); }
    ws.onopen = () => {
      retry = 0;
      if (me) ws.send(JSON.stringify({ type: 'quiz-join', code: me.code, name: me.name, pid: me.pid, pkey: me.pkey }));
      else if (wanted) ws.send(JSON.stringify({ type: 'quiz-join', code: wanted.code, name: wanted.name }));
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      if (msg.type === 'quiz') onQuiz(msg);
    };
    ws.onclose = () => { ws = null; if (me || wanted) later(); };
  }
  function later() {
    if (me) status(t('Connecting…'));
    setTimeout(() => { if (!ws) connect(); }, Math.min(8000, 1000 * 2 ** retry++));
  }
  const sendIn = (data) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'quiz-in', data })); };
  function screen(html) {
    $('qp-join').hidden = true;
    $('qp-play').hidden = false;
    $('qp-play').innerHTML = html;
  }
  function forget(text) {
    me = null;
    wanted = null;
    try { sessionStorage.removeItem(SESSION); } catch {}
    clearInterval(tick);
    $('qp-play').hidden = true;
    $('qp-join').hidden = false;
    $('qp-go').disabled = false;
    status(text);
    try { ws?.close(); } catch {}
  }
  function onQuiz(msg) {
    if (msg.ev === 'none') return forget(t('No quiz with this code. Check the code on the big screen.'));
    if (msg.ev === 'error') {
      $('qp-go').disabled = false;
      wanted = null;
      return status(msg.why === 'taken' ? t('Someone already has this name. Choose another one.') : msg.why === 'full' ? t('This quiz is full.') : t('Something went wrong. Try again.'));
    }
    if (msg.ev === 'joined') {
      me = { code: msg.code, pid: msg.pid, pkey: msg.pkey, name: msg.name };
      wanted = null;
      try { sessionStorage.setItem(SESSION, JSON.stringify(me)); localStorage.setItem('omnibeam-quiz-name', msg.name); } catch {}
      status(msg.away ? t('The host lost the connection. Waiting for it to come back…') : '');
      if (!q) screen(`<p class="qp-big">${esc(t('You are in, {name}!', { name: me.name }))}</p><p class="qp-q">${esc(t('Look at the big screen: the quiz starts soon.'))}</p>`);
      return;
    }
    if (msg.ev === 'away') return status(t('The host lost the connection. Waiting for it to come back…'));
    if (msg.ev === 'back') return status('');
    if (msg.ev === 'end') return forget(msg.why === 'kicked' ? t('You were taken out of the quiz.') : t('The quiz has ended.'));
    if (msg.ev !== 'data' || !msg.data) return;
    const d = msg.data;
    status('');
    if (d.k === 'lobby') { q = null; clearInterval(tick); screen(`<p class="qp-big" dir="auto">${esc(d.title || t('Live quiz'))}</p><p class="qp-q">${esc(t('You are in, {name}!', { name: me?.name || '' }))} ${esc(t('Look at the big screen: the quiz starts soon.'))}</p>`); }
    else if (d.k === 'q') {
      q = { id: d.id, s: d.s, end: Date.now() + d.s * 1000 };
      screen(`<p class="small" style="text-align:center">${esc(t('Question {n} of {of}', { n: d.n, of: d.of }))}</p>
        <p class="qp-q" dir="auto">${esc(d.q)}</p><div class="qp-bar"><i></i></div>
        <div class="qp-as">${d.a.map((a, i) => `<button type="button" data-i="${i}" style="background:${COLOURS[i]}"><b>${LETTERS[i]}</b><span dir="auto">${esc(a)}</span></button>`).join('')}</div>`);
      for (const b of $('qp-play').querySelectorAll('[data-i]')) {
        b.onclick = () => {
          if (!q || q.id !== d.id) return;
          sendIn({ k: 'ans', id: d.id, i: Number(b.dataset.i) });
          for (const x of $('qp-play').querySelectorAll('[data-i]')) x.disabled = true;
          b.classList.add('picked');
          q = null;
          status(t('Answer sent. Wait for the others…'));
          if (navigator.vibrate) navigator.vibrate(30);
        };
      }
      clearInterval(tick);
      const bar = $('qp-play').querySelector('.qp-bar i');
      const end = Date.now() + d.s * 1000;
      const draw = () => { if (bar) bar.style.width = `${Math.max(0, (end - Date.now()) / (d.s * 1000)) * 100}%`; };
      draw();
      tick = setInterval(draw, 250);
    } else if (d.k === 'stop') {
      clearInterval(tick);
      if (q && q.id === d.id) { q = null; for (const x of $('qp-play').querySelectorAll('[data-i]')) x.disabled = true; status(t('Time is up!')); }
    } else if (d.k === 'res') {
      q = null;
      clearInterval(tick);
      screen(`<p class="qp-big">${esc(d.ok ? t('Right!') : t('Not this time'))}</p><p class="qp-pts">${d.ok ? '+' + Number(d.pts).toLocaleString() : '0'}</p>
        <p class="qp-q">${esc(t('{points} points · place {rank} of {of}', { points: Number(d.total).toLocaleString(), rank: d.rank, of: d.of }))}</p>`);
      if (navigator.vibrate) navigator.vibrate(d.ok ? [40, 60, 40] : 120);
    } else if (d.k === 'wait') {
      screen(`<p class="qp-big">${esc(t('You are in, {name}!', { name: me?.name || '' }))}</p><p class="qp-q">${esc(t('Wait for the next question…'))}</p>`);
    } else if (d.k === 'end') {
      q = null;
      clearInterval(tick);
      screen(`<p class="qp-big">${esc(t('The quiz is over!'))}</p><p class="qp-q">${esc(t('{points} points · place {rank} of {of}', { points: Number(d.total).toLocaleString(), rank: d.rank, of: d.of }))}</p>
        <ol class="qp-top">${(d.top || []).map((p, i) => `<li><span dir="auto">${['🥇', '🥈', '🥉'][i] || ''} ${esc(p.name)}</span><span>${Number(p.score).toLocaleString()}</span></li>`).join('')}</ol>
        <p class="cta"><a class="open-app" href="/">${esc(t('Make your own quiz with OmniBeam'))}</a></p>`);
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
    document.title = `${t('Join a live quiz')} | OmniBeam`;
    const fromPath = (location.pathname.match(/^\/q\/(\d{6})/) || [])[1] || '';
    $('qp-code').value = fromPath || (me && me.code) || '';
    try { $('qp-name').value = localStorage.getItem('omnibeam-quiz-name') || ''; } catch {}
    (fromPath ? $('qp-name') : $('qp-code')).focus();
    $('qp-join').onsubmit = (e) => {
      e.preventDefault();
      const code = $('qp-code').value.replace(/\D/g, '');
      const name = $('qp-name').value.trim().slice(0, 24);
      if (code.length !== 6) return status(t('The code has 6 digits.'));
      if (!name) { $('qp-name').focus(); return status(t('Type your name first.')); }
      status(t('Connecting…'));
      $('qp-go').disabled = true;
      if (me && me.code !== code) { me = null; try { sessionStorage.removeItem(SESSION); } catch {} }
      if (me) me.name = name;
      wanted = { code, name };
      if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'quiz-join', code, name, ...(me ? { pid: me.pid, pkey: me.pkey } : {}) }));
      else if (!ws) connect();
    };
    if (me && (!fromPath || fromPath === me.code)) { status(t('Connecting…')); connect(); }
  }
  start();
})();
