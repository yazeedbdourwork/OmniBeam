// OmniBeam: Live quiz (2027-01-01), ⋯ menu > Tools > Live quiz. Loaded by app.js the first time it is opened.
// This device (a computer, or a TV / big screen) is the host: it shows the questions, the time and the scores.
// People join on their phones at omnibeam.site/q with the 6-digit code (or by the QR code) and tap an answer
// (quiz.html + quiz-play.js). The server passes the messages between the host and the players (server.js onQuiz) and
// keeps nothing. Right answers score 500 to 1000 points, more for faster answers.
// Quizzes are kept on this device (localStorage omnibeam-quizzes). Questions can be typed one by one or pasted as
// text: a question on one line, its answers on the next lines, the right one starting with *, a blank line between.
// Host -> players: { k: 'lobby', title } | { k: 'q', id, n, of, q, a, s } | { k: 'stop', id } | { k: 'res', ok, pts,
// total, rank, of } (to one player) | { k: 'end', rank, total, of, top }. Players -> host: { k: 'ans', id, i }.
// Uses app.js's helpers ($, t, toast, escapeHtml, loadScript, loadQr, wsSend) directly.
'use strict';
(function () {
  const KEY = 'omnibeam-quizzes';
  const MAX_QS = 50;
  const COLOURS = ['#7c3aed', '#0d9488', '#ea580c', '#db2777'];
  const LETTERS = ['A', 'B', 'C', 'D'];
  const esc = (s) => escapeHtml(String(s ?? ''));
  const list = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]').filter((q) => q && q.id); } catch { return []; } };
  const keep = (l) => { try { localStorage.setItem(KEY, JSON.stringify(l.slice(0, 40))); } catch {} };
  const joinUrl = (code) => `${location.origin}/q/${code}`;
  const STYLE = `
.quiz-dialog { width: min(760px, 96vw); }
.quiz-dialog.qz-big { width: 100vw; max-width: 100vw; height: 100vh; max-height: 100vh; margin: 0; border-radius: 0; box-sizing: border-box; display: flex; flex-direction: column; }
.quiz-dialog [hidden] { display: none !important; }
.qz-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin: 8px 0; }
.qz-list { list-style: none; padding: 0; margin: 6px 0; }
.qz-list li { display: flex; gap: 8px; align-items: center; padding: 8px 10px; border-radius: 10px; background: rgba(127,127,127,.08); margin: 4px 0; }
.qz-list li span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.quiz-dialog input[type=text], .quiz-dialog textarea, .quiz-dialog select { padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; width: 100%; min-width: 0; }
.qz-q { position: relative; padding: 10px; padding-inline-end: 40px; border-radius: 12px; background: rgba(127,127,127,.08); margin: 6px 0; display: grid; gap: 6px; }
.qz-q .qz-as { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.qz-q .qz-a { display: flex; gap: 6px; align-items: center; }
.qz-q .qz-a input[type=radio] { width: 20px; height: 20px; flex: none; }
.qz-q [data-qz=del] { position: absolute; top: 6px; inset-inline-end: 6px; border: 0; background: none; color: inherit; font-size: 18px; cursor: pointer; opacity: .7; }
.qz-stage { flex: 1; display: flex; flex-direction: column; gap: 2vh; min-height: 0; }
.qz-code { text-align: center; }
.qz-code b { display: block; font-size: clamp(48px, 11vw, 140px); letter-spacing: .08em; line-height: 1.1; font-variant-numeric: tabular-nums; }
.qz-join { display: flex; gap: 3vw; align-items: center; justify-content: center; flex-wrap: wrap; }
.qz-qr { width: clamp(140px, 24vh, 300px); height: auto; image-rendering: pixelated; background: #fff; border-radius: 10px; padding: 6px; }
.qz-people { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.qz-people span { padding: 6px 12px; border-radius: 999px; background: rgba(127,127,127,.14); font-weight: 600; }
.qz-people span.off { opacity: .45; }
.qz-text { font-size: clamp(22px, 4.2vw, 54px); font-weight: 800; text-align: center; overflow-wrap: anywhere; margin: 0; }
.qz-top { display: flex; justify-content: space-between; align-items: center; font-weight: 700; font-size: clamp(14px, 2vw, 22px); }
.qz-time { font-size: clamp(28px, 5vw, 64px); font-weight: 800; font-variant-numeric: tabular-nums; min-width: 2ch; text-align: center; }
.qz-bar { height: 8px; border-radius: 4px; background: rgba(127,127,127,.2); overflow: hidden; }
.qz-bar i { display: block; height: 100%; background: currentColor; transition: width .25s linear; }
.qz-tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 1.6vh; flex: 1; min-height: 0; }
.qz-tile { border-radius: 16px; color: #fff; display: flex; align-items: center; gap: 14px; padding: 2vh 2vw; font-size: clamp(16px, 2.8vw, 34px); font-weight: 700; overflow-wrap: anywhere; position: relative; }
.qz-tile b { flex: none; width: 1.6em; height: 1.6em; border-radius: 50%; background: rgba(255,255,255,.25); display: grid; place-items: center; }
.qz-tile.dim { opacity: .3; }
.qz-tile .n { margin-inline-start: auto; font-size: .9em; }
.qz-board { list-style: none; padding: 0; margin: 0 auto; width: min(640px, 100%); display: grid; gap: 8px; }
.qz-board li { display: flex; justify-content: space-between; gap: 12px; padding: 12px 18px; border-radius: 12px; background: rgba(127,127,127,.12); font-size: clamp(16px, 2.6vw, 30px); font-weight: 700; }
.qz-board li:first-child { background: #f5c542; color: #222; }
.qz-h { text-align: center; font-size: clamp(20px, 3.4vw, 44px); margin: 0; }
@media (max-width: 560px) { .qz-q .qz-as { grid-template-columns: 1fr; } }
`;
  let dlg = null;
  let edit = null;
  // The running quiz: { quiz, code, key, players: Map pid -> { name, score, on, last }, n (question number, -1 lobby),
  //   phase: 'lobby'|'q'|'res'|'board'|'end', startAt, answers: Map pid -> { i, ms }, timer }
  let run = null;

  // Paste format: question, then its answers (* = right), blank line between questions
  function parse(text) {
    const out = [];
    for (const block of String(text).replace(/\r/g, '').split(/\n\s*\n/)) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length < 3) continue;
      const q = lines[0].replace(/^\d+[.)]\s*/, '');
      const as = lines.slice(1, 5);
      let ok = as.findIndex((a) => /^\*/.test(a));
      const a = as.map((x) => x.replace(/^\*\s*/, '').replace(/^[A-Da-d][.)]\s+/, ''));
      if (ok < 0) ok = 0;
      out.push({ q: q.slice(0, 300), a: a.map((x) => x.slice(0, 120)), ok, s: 20 });
    }
    return out.slice(0, MAX_QS);
  }
  const score = (ms, s) => Math.round(500 + 500 * Math.max(0, 1 - ms / (s * 1000)));

  function dialog() {
    if (dlg) return dlg;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-quiz';
    dlg.className = 'quiz-dialog';
    dlg.setAttribute('aria-labelledby', 'qz-title');
    dlg.innerHTML = `<h3 id="qz-title"></h3>
      <div data-v="list">
        <p class="muted small">${esc(t('Play a quiz with a room full of people, like a game show: the questions are on this screen (or a TV), and everyone answers on their own phone. No app or sign-up for them: they open omnibeam.site/q and type the code.'))}</p>
        <div class="qz-row"><button type="button" class="btn" data-qz="new">＋ ${esc(t('New quiz'))}</button></div>
        <h4>${esc(t('Your quizzes'))}</h4>
        <p class="muted small qz-none">${esc(t('None yet.'))}</p>
        <ul class="qz-list"></ul>
      </div>
      <div data-v="edit" hidden>
        <label class="small">${esc(t('Title'))}<input type="text" data-e="title" maxlength="120" dir="auto"></label>
        <div class="qz-qs"></div>
        <div class="qz-row"><button type="button" class="btn ghost" data-qz="addq">＋ ${esc(t('Add a question'))}</button><button type="button" class="btn ghost" data-qz="paste">${esc(t('Paste questions'))}</button></div>
        <div class="qz-paste" hidden>
          <p class="muted small">${esc(t('One question per line, its answers on the next lines (up to 4), the right one starting with *, and an empty line before the next question.'))}</p>
          <textarea data-e="paste" rows="7" dir="auto" placeholder="${esc('What is the capital of Japan?\n*Tokyo\nKyoto\nOsaka')}"></textarea>
          <div class="qz-row"><button type="button" class="btn ghost" data-qz="add-paste">${esc(t('Add these questions'))}</button></div>
        </div>
        <div class="qz-row"><button type="button" class="btn" data-qz="save">${esc(t('Save'))}</button><button type="button" class="btn ghost" data-qz="back">${esc(t('Back'))}</button></div>
      </div>
      <div data-v="play" class="qz-stage" hidden></div>
      <p class="small qz-say" role="status"></p>
      <div class="qz-row qz-foot"><button type="button" class="btn ghost" data-qz="big">${esc(t('Full screen'))}</button><button type="button" class="btn ghost" data-qz="stop" hidden>${esc(t('End the quiz'))}</button><button type="button" class="btn ghost" data-qz="x">${esc(t('Close'))}</button></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('input', (e) => { if (e.target.closest('.qz-q, [data-e=title]')) readEdit(); });
    dlg.addEventListener('cancel', (e) => { if (run) e.preventDefault(); });
    return dlg;
  }
  const say = (s) => { $('.qz-say', dlg).textContent = s || ''; };
  function show(v) {
    for (const el of dlg.querySelectorAll('[data-v]')) el.hidden = el.dataset.v !== v;
    $('#qz-title', dlg).textContent = v === 'edit' ? t('Questions') : t('Live quiz');
    $('#qz-title', dlg).hidden = v === 'play';
    $('[data-qz=stop]', dlg).hidden = v !== 'play';
    $('[data-qz=x]', dlg).hidden = v === 'play';
    say('');
  }
  function paintList() {
    const l = list();
    $('.qz-none', dlg).hidden = l.length > 0;
    $('.qz-list', dlg).innerHTML = l.map((q) => `<li><span dir="auto">${esc(q.title || t('Live quiz'))} · ${esc(t('{n} questions', { n: q.qs.length }))}</span>
      <button type="button" class="btn small" data-qz="start" data-id="${esc(q.id)}">${esc(t('Start'))}</button>
      <button type="button" class="btn ghost small" data-qz="edit" data-id="${esc(q.id)}">${esc(t('Edit'))}</button>
      <button type="button" class="btn ghost small" data-qz="rm" data-id="${esc(q.id)}" aria-label="${esc(t('Delete'))}">✕</button></li>`).join('');
  }
  // ---------- Making ----------
  function startEdit(q) {
    edit = q ? JSON.parse(JSON.stringify(q)) : { id: Math.random().toString(36).slice(2, 10), title: '', qs: [{ q: '', a: ['', '', '', ''], ok: 0, s: 20 }] };
    $('[data-e=title]', dlg).value = edit.title;
    $('.qz-paste', dlg).hidden = true;
    paintQs();
    show('edit');
  }
  function paintQs() {
    $('.qz-qs', dlg).innerHTML = edit.qs.map((q, i) => `<div class="qz-q" data-i="${i}">
      <input type="text" data-q="q" maxlength="300" dir="auto" value="${esc(q.q)}" placeholder="${esc(t('Question {n}', { n: i + 1 }))}" aria-label="${esc(t('Question {n}', { n: i + 1 }))}">
      <div class="qz-as">${[0, 1, 2, 3].map((k) => `<label class="qz-a"><input type="radio" name="qz-ok-${i}" value="${k}"${q.ok === k ? ' checked' : ''} aria-label="${esc(t('The right answer'))}"><input type="text" data-a="${k}" maxlength="120" dir="auto" value="${esc(q.a[k] || '')}" placeholder="${esc(t('Answer {x}', { x: LETTERS[k] }))}" style="border-inline-start: 6px solid ${COLOURS[k]}"></label>`).join('')}</div>
      <label class="small">${esc(t('Time'))} <select data-q="s">${[10, 20, 30, 60].map((s) => `<option value="${s}"${q.s === s ? ' selected' : ''}>${esc(t('{n} seconds', { n: s }))}</option>`).join('')}</select></label>
      <button type="button" data-qz="del" aria-label="${esc(t('Remove'))}">✕</button></div>`).join('');
    $('[data-qz=addq]', dlg).disabled = edit.qs.length >= MAX_QS;
  }
  function readEdit() {
    if (!edit) return;
    edit.title = $('[data-e=title]', dlg).value;
    for (const div of dlg.querySelectorAll('.qz-q')) {
      const q = edit.qs[Number(div.dataset.i)];
      if (!q) continue;
      q.q = $('[data-q=q]', div).value;
      q.a = [0, 1, 2, 3].map((k) => $(`[data-a="${k}"]`, div).value);
      q.ok = Number(div.querySelector('input[type=radio]:checked')?.value || 0);
      q.s = Number($('[data-q=s]', div).value) || 20;
    }
  }
  // A question is ready with its text and 2 to 4 answers, the right one among them
  function clean(quiz) {
    const qs = [];
    for (const q of quiz.qs) {
      const a = [], map = [];
      q.a.forEach((x, k) => { if (String(x).trim()) { map[k] = a.length; a.push(String(x).trim()); } });
      if (!String(q.q).trim() || a.length < 2 || map[q.ok] == null) continue;
      qs.push({ q: String(q.q).trim(), a, ok: map[q.ok], s: q.s || 20 });
    }
    return { ...quiz, title: String(quiz.title || '').trim(), qs };
  }

  // ---------- Playing ----------
  const send = (data, to) => wsSend({ type: 'quiz-out', data, ...(to ? { to } : {}) });
  function begin(quiz) {
    const q = clean(quiz);
    if (!q.qs.length) { say(t('Add at least one question with two answers and the right one ticked.')); return; }
    run = { quiz: q, code: '', key: '', players: new Map(), n: -1, phase: 'lobby', answers: new Map(), timer: 0 };
    window.Quiz.live = true;
    show('play');
    paintPlay();
    wsSend({ type: 'quiz-host' });
  }
  function finish(tell = true) {
    if (!run) return;
    clearInterval(run.timer);
    if (tell) wsSend({ type: 'quiz-end' });
    run = null;
    window.Quiz.live = false;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    dlg.classList.remove('qz-big');
    show('list');
    paintList();
  }
  const ranked = () => [...run.players.entries()].sort((a, b) => b[1].score - a[1].score);
  const rankOf = (pid) => ranked().findIndex(([id]) => id === pid) + 1;
  // What a player who joins (or comes back) now should see
  function stateFor(pid) {
    if (run.phase === 'lobby') send({ k: 'lobby', title: run.quiz.title }, pid);
    else if (run.phase === 'q' && !run.answers.has(pid)) {
      const q = run.quiz.qs[run.n];
      const left = Math.max(1, q.s - Math.floor((Date.now() - run.startAt) / 1000));
      send({ k: 'q', id: run.n, n: run.n + 1, of: run.quiz.qs.length, q: q.q, a: q.a, s: left }, pid);
    } else if (run.phase === 'end') send(endFor(pid), pid);
    else send({ k: 'wait' }, pid);
  }
  function ask(n) {
    run.n = n;
    run.phase = 'q';
    run.answers = new Map();
    run.startAt = Date.now();
    const q = run.quiz.qs[n];
    send({ k: 'q', id: n, n: n + 1, of: run.quiz.qs.length, q: q.q, a: q.a, s: q.s });
    clearInterval(run.timer);
    run.timer = setInterval(() => {
      if (!run || run.phase !== 'q') return;
      const on = [...run.players.values()].filter((p) => p.on).length;
      if (Date.now() - run.startAt >= q.s * 1000 || (on && run.answers.size >= on)) reveal();
      else paintPlay();
    }, 250);
    paintPlay();
  }
  function reveal() {
    clearInterval(run.timer);
    run.phase = 'res';
    const q = run.quiz.qs[run.n];
    send({ k: 'stop', id: run.n });
    for (const [pid, p] of run.players) {
      const a = run.answers.get(pid);
      const ok = !!a && a.i === q.ok;
      const pts = ok ? score(a.ms, q.s) : 0;
      p.score += pts;
      p.last = pts;
    }
    for (const [pid, p] of run.players) if (p.on) send({ k: 'res', ok: p.last > 0, pts: p.last, total: p.score, rank: rankOf(pid), of: run.players.size }, pid);
    paintPlay();
  }
  function endFor(pid) {
    const top = ranked().slice(0, 3).map(([, p]) => ({ name: p.name, score: p.score }));
    const p = run.players.get(pid);
    return { k: 'end', rank: rankOf(pid), total: p ? p.score : 0, of: run.players.size, top };
  }
  function next() {
    if (run.phase === 'lobby') {
      if (!run.players.size) { say(t('Wait for people to join first.')); return; }
      return ask(0);
    }
    if (run.phase === 'q') return reveal();
    if (run.phase === 'res') { run.phase = 'board'; return paintPlay(); }
    if (run.phase === 'board') {
      if (run.n + 1 < run.quiz.qs.length) return ask(run.n + 1);
      run.phase = 'end';
      for (const [pid, p] of run.players) if (p.on) send(endFor(pid), pid);
      return paintPlay();
    }
  }
  async function qrInto(img, text) {
    await loadQr();
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    img.src = q.createDataURL(8, 2);
  }
  function paintPlay() {
    if (!run) return;
    const stage = $('[data-v=play]', dlg);
    const q = run.quiz.qs[run.n];
    const button = (label) => `<div class="qz-row" style="justify-content:center"><button type="button" class="btn" data-qz="next">${esc(label)}</button></div>`;
    const people = [...run.players.values()];
    if (run.phase === 'lobby') {
      const url = run.code ? joinUrl(run.code) : '';
      stage.innerHTML = `<p class="qz-h" dir="auto">${esc(run.quiz.title || t('Live quiz'))}</p>
        <div class="qz-join"><div class="qz-code"><span>${esc(t('Join at {site} with the code', { site: `${location.host}/q` }))}</span><b>${esc(run.code || '······')}</b></div>${url ? '<img class="qz-qr" alt="">' : ''}</div>
        <p class="qz-h" style="font-size:clamp(16px,2.2vw,26px)">${esc(t('{n} players', { n: people.length }))}</p>
        <div class="qz-people">${people.map((p) => `<span class="${p.on ? '' : 'off'}" dir="auto">${esc(p.name)}</span>`).join('')}</div>
        ${button(t('Start'))}`;
      if (url) qrInto($('.qz-qr', stage), url).then(() => { $('.qz-qr', stage).alt = url; }, () => {});
      return;
    }
    if (run.phase === 'q' || run.phase === 'res') {
      const left = run.phase === 'q' ? Math.max(0, q.s - (Date.now() - run.startAt) / 1000) : 0;
      const counts = q.a.map((_, k) => [...run.answers.values()].filter((a) => a.i === k).length);
      const on = people.filter((p) => p.on).length;
      stage.innerHTML = `<div class="qz-top"><span>${esc(t('Question {n} of {of}', { n: run.n + 1, of: run.quiz.qs.length }))}</span><span class="qz-time">${Math.ceil(left)}</span><span>${esc(t('{n} of {of} answered', { n: run.answers.size, of: on }))}</span></div>
        <div class="qz-bar"><i style="width:${(left / q.s) * 100}%"></i></div>
        <p class="qz-text" dir="auto">${esc(q.q)}</p>
        <div class="qz-tiles">${q.a.map((a, k) => `<div class="qz-tile${run.phase === 'res' && k !== q.ok ? ' dim' : ''}" style="background:${COLOURS[k]}"><b>${LETTERS[k]}</b><span dir="auto">${esc(a)}</span>${run.phase === 'res' ? `<span class="n">${k === q.ok ? '✓ ' : ''}${counts[k]}</span>` : ''}</div>`).join('')}</div>
        ${button(run.phase === 'q' ? t('Show the answer') : t('Scores'))}`;
      return;
    }
    if (run.phase === 'board' || run.phase === 'end') {
      const top = ranked().slice(0, run.phase === 'end' ? 10 : 5);
      const last = run.n + 1 >= run.quiz.qs.length;
      stage.innerHTML = `<p class="qz-h">${esc(run.phase === 'end' ? t('The winners') : t('Scores'))}</p>
        <ol class="qz-board">${top.map(([, p], i) => `<li><span dir="auto">${run.phase === 'end' ? ['🥇', '🥈', '🥉'][i] || `${i + 1}.` : `${i + 1}.`} ${esc(p.name)}</span><span>${p.score.toLocaleString()}</span></li>`).join('')}</ol>
        ${run.phase === 'board' ? button(last ? t('The winners') : t('Next question')) : `<div class="qz-row" style="justify-content:center"><button type="button" class="btn ghost" data-qz="scores">${esc(t('Save the scores (Excel)'))}</button><button type="button" class="btn" data-qz="again">${esc(t('Play again'))}</button></div>`}`;
    }
  }
  async function saveScores() {
    const rows = [[t('Place'), t('Name'), t('Points')], ...ranked().map(([, p], i) => [i + 1, p.name, p.score])];
    await loadScript('/super9.js?v=2');
    const blob = await window.Super9.xlsx([{ name: t('Scores'), rows }]);
    const name = `${String(run.quiz.title || 'Quiz').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60)} scores.xlsx`;
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  // Messages from the server (app.js forwards every { type: 'quiz' })
  function onServer(msg) {
    if (!run) return;
    if (msg.ev === 'made') {
      run.code = msg.code;
      run.key = msg.key;
      if (msg.back) {
        for (const p of msg.players || []) { const x = run.players.get(p.pid); if (x) x.on = p.on; else run.players.set(p.pid, { name: p.name, score: 0, on: p.on, last: 0 }); }
        for (const [pid, p] of run.players) if (p.on) stateFor(pid);
      }
      paintPlay();
    } else if (msg.ev === 'join') {
      const p = run.players.get(msg.pid);
      if (p) p.on = true; else run.players.set(msg.pid, { name: msg.name, score: 0, on: true, last: 0 });
      stateFor(msg.pid);
      paintPlay();
    } else if (msg.ev === 'leave') {
      const p = run.players.get(msg.pid);
      if (p) p.on = false;
      paintPlay();
    } else if (msg.ev === 'data') {
      const d = msg.data || {};
      if (d.k === 'ans' && run.phase === 'q' && d.id === run.n && !run.answers.has(msg.pid) && run.players.has(msg.pid)) {
        const i = Number(d.i);
        if (Number.isInteger(i) && i >= 0 && i < run.quiz.qs[run.n].a.length) run.answers.set(msg.pid, { i, ms: Date.now() - run.startAt });
      }
    } else if (msg.ev === 'ended') {
      if (msg.why !== 'host') { toast(t('The quiz has ended.')); finish(false); }
    } else if (msg.ev === 'error') {
      say(msg.why === 'too-many' ? t('Too many attempts. Wait a few minutes and try again.') : t('Something went wrong. Try again.'));
    }
  }
  // The connection to the server came back: take the same quiz (code and players) again
  function onHello() {
    if (run && run.code && run.key) wsSend({ type: 'quiz-host', code: run.code, key: run.key });
    else if (run && !run.code) wsSend({ type: 'quiz-host' });
  }
  function onClick(e) {
    const b = e.target.closest('[data-qz]');
    if (!b) return;
    const act = b.dataset.qz;
    if (act === 'x') dlg.close();
    else if (act === 'new') startEdit(null);
    else if (act === 'edit') startEdit(list().find((q) => q.id === b.dataset.id));
    else if (act === 'rm') { if (confirm(t('Delete this quiz?'))) { keep(list().filter((q) => q.id !== b.dataset.id)); paintList(); } }
    else if (act === 'back') { show('list'); paintList(); }
    else if (act === 'addq') { readEdit(); edit.qs.push({ q: '', a: ['', '', '', ''], ok: 0, s: 20 }); paintQs(); $('.qz-q:last-child [data-q=q]', dlg)?.focus(); }
    else if (act === 'del') { readEdit(); edit.qs.splice(Number(b.closest('.qz-q').dataset.i), 1); paintQs(); }
    else if (act === 'paste') { $('.qz-paste', dlg).hidden = false; $('[data-e=paste]', dlg).focus(); }
    else if (act === 'add-paste') {
      readEdit();
      const more = parse($('[data-e=paste]', dlg).value);
      if (!more.length) { say(t('No questions found: check that each one has at least two answers.')); return; }
      edit.qs = edit.qs.filter((q) => q.q.trim() || q.a.some((a) => a.trim())).concat(more.map((q) => ({ ...q, a: [0, 1, 2, 3].map((k) => q.a[k] || '') }))).slice(0, MAX_QS);
      $('[data-e=paste]', dlg).value = '';
      $('.qz-paste', dlg).hidden = true;
      paintQs();
      say(t('{n} questions added', { n: more.length }));
    } else if (act === 'save') {
      readEdit();
      const c = clean(edit);
      if (!c.qs.length) { say(t('Add at least one question with two answers and the right one ticked.')); return; }
      keep([edit, ...list().filter((q) => q.id !== edit.id)]);
      show('list');
      paintList();
    } else if (act === 'start') { const q = list().find((x) => x.id === b.dataset.id); if (q) begin(q); }
    else if (act === 'next') next();
    else if (act === 'again') { const q = run.quiz; for (const p of run.players.values()) { p.score = 0; p.last = 0; } run.quiz = q; run.phase = 'lobby'; run.n = -1; send({ k: 'lobby', title: q.title }); paintPlay(); }
    else if (act === 'scores') saveScores().catch(() => say(t('Something went wrong. Try again.')));
    else if (act === 'stop') { if (confirm(t('End the quiz for everyone?'))) finish(true); }
    else if (act === 'big') {
      dlg.classList.toggle('qz-big');
      if (dlg.classList.contains('qz-big')) dlg.requestFullscreen?.().catch(() => {});
      else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    }
  }
  function open() {
    dialog();
    if (!run) { show('list'); paintList(); }
    if (!dlg.open) dlg.showModal();
  }
  window.Quiz = { open, onServer, onHello, parse, score, clean, live: false, state: () => run };
})();
