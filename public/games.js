// OmniBeam: games to play with a friend in the chat with a device (2026-12-27), loaded by chat.js the first time a
// game message is shown or the chat's ⋮ → Play a game is used, and by super10.js when a move arrives.
//   - Tic-tac-toe (3 × 3, three in a row wins), Four in a row (7 × 6, discs fall to the bottom) and Draw and guess
//     (one draws and secretly types the word, the other guesses; the word itself never leaves the drawer's device,
//     only a check of it: SHA-256 of the game's id and the word, so a guess is checked on the guesser's device).
//   - A game is an ordinary chat message ("🎮 Tic-tac-toe — Let's play!…"), so notifications, older versions and the
//     TV show it as text. After the words comes U+2064 and the game's kind and id written with zero-width marks, so
//     nothing odd is seen. The one who sent it starts (✕ or red).
//   - Moves are small notes over the chat's encrypted connection: {t:'x-game', g (id), n (number of the move), m}.
//     A device that missed some asks for them ({t:'x-game', g, ask: from}). The game is played out again from its
//     moves each time it is shown, so a move out of turn or on a taken square counts for nothing.
//   - The moves are kept on this device (localStorage omnibeam-games, the newest 60 games); nothing on the server.
// Uses app.js's helpers ($, t, toast, peers, randomHex, notify, chatShowing) directly.
'use strict';
(function () {
  const MARK = '\u2064';
  const ZERO = '\u200b', ONE = '\u200c';
  const KINDS = ['ttt', 'c4', 'dg'];
  const NAMES = { ttt: 'Tic-tac-toe', c4: 'Four in a row', dg: 'Draw and guess' };
  const ICONS = { ttt: '⭕', c4: '🔴', dg: '🎨' };
  const KEY = 'omnibeam-games';
  const KEEP = 60;
  const COLS = 7, ROWS = 6;
  const PENS = ['#1d1d27', '#e5383b', '#1e6ff2', '#1a9a4b', '#f4a100'];
  const MAX_PTS = 5000;
  const DRAW = 256; // drawings are kept and sent in a 256 × 256 square

  const STYLE = `
.bubble.game { width: min(330px, 100%); }
.gm-h { display: flex; align-items: center; gap: 6px; font-weight: 700; margin: 2px 0 4px; }
.gm-who { display: block; font-size: 12px; opacity: .8; margin-bottom: 6px; }
.gm-st { display: block; font-weight: 600; margin: 8px 0 4px; min-height: 1.3em; }
.gm-st.win { color: #1a9a4b; }
.bubble.out .gm-st.win { color: inherit; }
.gm-ttt { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; width: min(100%, 240px); aspect-ratio: 1; }
.gm-ttt button { border: 0; border-radius: 12px; background: rgba(127,127,127,.16); color: inherit; font-size: 34px; font-weight: 800; line-height: 1; cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; }
.bubble.out .gm-ttt button { background: rgba(255,255,255,.2); }
.gm-ttt button:disabled { cursor: default; }
.gm-ttt button.x { color: #e5383b; } .gm-ttt button.o { color: #1e6ff2; }
.bubble.out .gm-ttt button.x, .bubble.out .gm-ttt button.o { color: #fff; }
.gm-ttt button.hit, .gm-c4 i.hit { box-shadow: 0 0 0 3px #f4c430 inset; }
.gm-c4 { display: grid; grid-template-columns: repeat(${COLS}, 1fr); gap: 4px; padding: 6px; border-radius: 14px; background: #2f5fd0; width: min(100%, 300px); }
.gm-c4 button { border: 0; padding: 0; background: none; display: flex; flex-direction: column; gap: 4px; cursor: pointer; border-radius: 10px; }
.gm-c4 button:disabled { cursor: default; }
.gm-c4 button:not(:disabled):hover { background: rgba(255,255,255,.15); }
.gm-c4 i { display: block; width: 100%; aspect-ratio: 1; border-radius: 50%; background: #e9edf7; }
.gm-c4 i.r { background: #e5383b; } .gm-c4 i.y { background: #f4c430; }
.gm-c4 i.new { animation: gm-drop .35s ease-in; }
@keyframes gm-drop { from { transform: translateY(-60px); opacity: .4; } }
@media (prefers-reduced-motion: reduce) { .gm-c4 i.new { animation: none; } }
.gm-pic { display: block; width: min(100%, 240px); aspect-ratio: 1; border-radius: 12px; background: #fff; box-shadow: 0 0 0 1px rgba(127,127,127,.3); }
.gm-wait { display: flex; align-items: center; justify-content: center; width: min(100%, 240px); aspect-ratio: 1; border-radius: 12px; background: rgba(127,127,127,.14); font-size: 13px; text-align: center; padding: 10px; box-sizing: border-box; }
.gm-row { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 6px; }
.gm-row input { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.4); background: rgba(255,255,255,.9); color: #1d1d27; font: inherit; }
.gm-guesses { list-style: none; margin: 6px 0 0; padding: 0; font-size: 13px; max-height: 120px; overflow-y: auto; }
.gm-guesses li { padding: 1px 0; overflow-wrap: anywhere; }
.gm-word { display: block; font-size: 12.5px; opacity: .85; margin-top: 6px; }
.gm-btn { border: 0; border-radius: 999px; padding: 7px 14px; font: inherit; font-weight: 600; cursor: pointer; background: var(--accent, #5248e8); color: #fff; }
.bubble.out .gm-btn { background: #fff; color: #5248e8; }
.gm-btn.ghost { background: rgba(127,127,127,.18); color: inherit; }
.games-dialog { width: min(420px, 94vw); }
.games-dialog .gm-pick { display: flex; flex-direction: column; gap: 8px; margin: 12px 0; }
.games-dialog .gm-pick button { display: flex; gap: 12px; align-items: center; text-align: start; padding: 12px 14px; border-radius: 14px; border: 1px solid rgba(127,127,127,.3); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.games-dialog .gm-pick button:hover, .games-dialog .gm-pick button:focus-visible { background: rgba(108,92,231,.1); outline: none; border-color: var(--accent, #5248e8); }
.games-dialog .gm-pick b { display: block; }
.games-dialog .gm-pick small { display: block; opacity: .75; }
.games-dialog .gm-pick .ic { font-size: 30px; line-height: 1; }
.games-dialog .gm-draw { display: flex; flex-direction: column; gap: 8px; margin: 10px 0; }
.games-dialog .gm-draw input[type=text] { padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(127,127,127,.4); background: transparent; color: inherit; font: inherit; }
.games-dialog canvas { width: min(100%, 320px, 46vh); aspect-ratio: 1; align-self: center; border-radius: 14px; background: #fff; box-shadow: 0 0 0 1px rgba(127,127,127,.35); touch-action: none; cursor: crosshair; }
.games-dialog .gm-pens { display: flex; gap: 6px; justify-content: center; align-items: center; flex-wrap: wrap; }
.games-dialog .gm-pens [data-pen] { width: 30px; height: 30px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; padding: 0; }
.games-dialog .gm-pens [data-pen][aria-pressed="true"] { border-color: var(--accent, #5248e8); box-shadow: 0 0 0 2px #fff inset; }
.games-dialog [hidden] { display: none !important; }
`;
  let styled = false;
  function addStyle() {
    if (styled) return;
    styled = true;
    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: STYLE }));
  }

  // ---- The game message ----
  const hexBits = (hex) => [...hex].map((h) => parseInt(h, 16).toString(2).padStart(4, '0')).join('');
  function tag(kind, gid) {
    const bits = KINDS.indexOf(kind).toString(2).padStart(2, '0') + hexBits(gid);
    return MARK + [...bits].map((b) => (b === '1' ? ONE : ZERO)).join('');
  }
  // { kind, gid } of a game message, or null
  function parse(text) {
    if (typeof text !== 'string' || text.length > 400) return null;
    const m = /\u2064([\u200b\u200c]{34})$/.exec(text);
    if (!m) return null;
    const bits = [...m[1]].map((c) => (c === ONE ? '1' : '0')).join('');
    const kind = KINDS[parseInt(bits.slice(0, 2), 2)];
    if (!kind) return null;
    let gid = '';
    for (let i = 2; i < 34; i += 4) gid += parseInt(bits.slice(i, i + 4), 2).toString(16);
    return { kind, gid };
  }
  const messageOf = (kind, gid) => `${ICONS[kind]} ${t(NAMES[kind])} — ${t('Let\'s play! Open this chat in OmniBeam.')}${tag(kind, gid)}`;

  // ---- Kept moves ----
  const all = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { return {}; } };
  const of = (gid) => all()[gid] || { moves: [] };
  function save(gid, g) {
    const a = all();
    a[gid] = { ...g, at: Date.now() };
    const ids = Object.keys(a).sort((x, y) => (a[y].at || 0) - (a[x].at || 0));
    for (const id of ids.slice(KEEP)) delete a[id];
    for (let tries = 0; tries < 5; tries++) {
      try { localStorage.setItem(KEY, JSON.stringify(a)); return; } catch {
        // Full: the drawings of the oldest games go first
        const old = ids.reverse().find((id) => a[id]?.moves?.some((mv) => mv.m?.d));
        if (!old) return;
        for (const mv of a[old].moves) if (mv.m?.d) mv.m.d = [];
      }
    }
  }
  const okGid = (g) => typeof g === 'string' && /^[0-9a-f]{8}$/.test(g);
  // A move is kept only as plain data of the right shape
  function okMove(m) {
    if (Number.isInteger(m) && m >= 0 && m < 9 * COLS) return m;
    if (!m || typeof m !== 'object') return null;
    if (typeof m.g === 'string') return { g: m.g.slice(0, 60) };
    if (m.giveup) return { giveup: 1 };
    if (typeof m.w === 'string') return { w: m.w.slice(0, 60) };
    if (typeof m.h === 'string' && /^[0-9a-f]{16}$/.test(m.h) && Array.isArray(m.d)) {
      let n = 0;
      const d = [];
      for (const s of m.d.slice(0, 400)) {
        if (!Array.isArray(s) || s.length < 3) continue;
        const pts = s.slice(1, 1 + (MAX_PTS - n) * 2).map((v) => Math.max(0, Math.min(DRAW - 1, Math.round(Number(v) || 0))));
        if (pts.length % 2) pts.pop();
        n += pts.length / 2;
        d.push([Math.max(0, Math.min(PENS.length - 1, Math.round(Number(s[0]) || 0))), ...pts]);
        if (n >= MAX_PTS) break;
      }
      return { h: m.h, d };
    }
    return null;
  }

  // ---- Cards on screen, painted again when a move comes ----
  const cards = new Map(); // gid -> Set of { el, o }
  const askedOnce = new Set();
  function repaint(gid) {
    const set = cards.get(gid);
    if (!set) return;
    for (const c of [...set]) {
      if (!c.el.isConnected) { set.delete(c); continue; }
      paint(c.el, c.o);
    }
    if (!set.size) cards.delete(gid);
  }
  function card(el, text, o) {
    const g = parse(text);
    if (!g) return false;
    addStyle();
    el.classList.add('game');
    const oo = { ...o, ...g };
    let set = cards.get(g.gid);
    if (!set) cards.set(g.gid, (set = new Set()));
    for (const c of set) if (!c.el.isConnected) set.delete(c);
    set.add({ el, o: oo });
    paint(el, oo);
    // Moves this device may have missed (the other device answers with them)
    if (o.peer && !askedOnce.has(g.gid)) {
      askedOnce.add(g.gid);
      ask(o.peer, g.gid).catch(() => askedOnce.delete(g.gid));
    }
    return true;
  }
  async function ask(peer, gid) {
    await peer.connect();
    peer.sendJson({ t: 'x-game', g: gid, ask: of(gid).moves.length });
  }

  // ---- Playing a game out from its moves ----
  // who started: 'me' when this device sent the game message. Moves are { by: 'me' | 'them', m }.
  function playGrid(kind, starter, moves) {
    const n = kind === 'ttt' ? 9 : COLS * ROWS;
    const cells = new Array(n).fill(null);
    let turn = starter, win = null, last = -1, count = 0;
    for (const mv of moves) {
      if (win || mv.by !== turn || !Number.isInteger(mv.m)) continue;
      let at = -1;
      if (kind === 'ttt') { if (mv.m < 9 && !cells[mv.m]) at = mv.m; }
      else if (mv.m < COLS) { for (let r = ROWS - 1; r >= 0; r--) if (!cells[r * COLS + mv.m]) { at = r * COLS + mv.m; break; } }
      if (at < 0) continue;
      cells[at] = turn;
      last = at;
      count++;
      win = winOf(kind, cells, at);
      turn = turn === 'me' ? 'them' : 'me';
    }
    const full = cells.every(Boolean);
    return { cells, turn, win, last, count, draw: !win && full, over: !!win || full };
  }
  function winOf(kind, cells, at) {
    const who = cells[at];
    if (kind === 'ttt') {
      for (const l of [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]]) if (l.every((i) => cells[i] === who)) return { who, cells: l };
      return null;
    }
    const r0 = Math.floor(at / COLS), c0 = at % COLS;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const line = [at];
      for (const s of [1, -1]) {
        let r = r0 + dr * s, c = c0 + dc * s;
        while (r >= 0 && r < ROWS && c >= 0 && c < COLS && cells[r * COLS + c] === who) { line.push(r * COLS + c); r += dr * s; c += dc * s; }
      }
      if (line.length >= 4) return { who, cells: line };
    }
    return null;
  }
  // Draw and guess: the drawing, the guesses, and whether it was got or given up
  function playDraw(starter, moves, check) {
    const guesser = starter === 'me' ? 'them' : 'me';
    let pic = null, got = null, gaveUp = false, word = '';
    const guesses = [];
    for (const mv of moves) {
      const m = mv.m || {};
      if (!pic) { if (mv.by === starter && m.h && m.d) pic = m; continue; }
      if (mv.by === starter && typeof m.w === 'string') { word = m.w; continue; }
      if (got || gaveUp || mv.by !== guesser) continue;
      if (m.giveup) { gaveUp = true; continue; }
      if (typeof m.g === 'string') {
        const ok = check(m.g, pic.h);
        guesses.push({ g: m.g, ok });
        if (ok) got = m.g;
      }
    }
    return { pic, got, gaveUp, word, guesses, over: !!got || gaveUp };
  }

  // ---- The word's check ----
  const norm = (s) => String(s || '').normalize('NFKC').toLocaleLowerCase().normalize('NFD').replace(/[\u0300-\u036f\u064b-\u065f\u0670]/g, '').replace(/[\s.,!?;:'"`~()[\]{}<>\-_/\\|@#$%^&*+=،؛؟。、，！？「」]+/g, '');
  const hashes = new Map(); // "gid|word" -> hex (worked out once, then known at once)
  async function hashOf(gid, word) {
    const k = gid + '|' + norm(word);
    if (hashes.has(k)) return hashes.get(k);
    const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`omnibeam-game:${gid}:${norm(word)}`));
    const h = [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
    hashes.set(k, h);
    return h;
  }

  // ---- Painting a card ----
  function paint(el, o) {
    const g = of(o.gid);
    const starter = o.mine ? 'me' : 'them';
    const name = o.name || '';
    el.replaceChildren();
    const h = document.createElement('b');
    h.className = 'gm-h';
    h.textContent = `🎮 ${t(NAMES[o.kind])}`;
    el.appendChild(h);
    const st = document.createElement('span');
    st.className = 'gm-st';
    st.setAttribute('role', 'status');
    if (o.kind === 'dg') return paintDraw(el, o, g, starter, name, st);
    const s = playGrid(o.kind, starter, g.moves);
    const myMark = o.kind === 'ttt' ? (starter === 'me' ? '✕' : '◯') : starter === 'me' ? '🔴' : '🟡';
    const theirMark = o.kind === 'ttt' ? (starter === 'me' ? '◯' : '✕') : starter === 'me' ? '🟡' : '🔴';
    const who = document.createElement('small');
    who.className = 'gm-who';
    who.textContent = `${t('You')}: ${myMark} · ${name}: ${theirMark}`;
    el.appendChild(who);
    const canPlay = !s.over && s.turn === 'me' && !!o.peer;
    const winSet = new Set(s.win ? s.win.cells : []);
    const markOf = (c) => (c === starter ? 'x' : 'o');
    if (o.kind === 'ttt') {
      const grid = document.createElement('div');
      grid.className = 'gm-ttt';
      s.cells.forEach((c, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        if (c) { b.className = markOf(c); b.textContent = c === starter ? '✕' : '◯'; }
        if (winSet.has(i)) b.classList.add('hit');
        b.disabled = !canPlay || !!c;
        b.setAttribute('aria-label', `${i + 1}${c ? ': ' + (c === 'me' ? t('You') : name) : ''}`);
        b.onclick = (e) => { e.stopPropagation(); move(o, g.moves.length, i); };
        grid.appendChild(b);
      });
      el.appendChild(grid);
    } else {
      const grid = document.createElement('div');
      grid.className = 'gm-c4';
      for (let col = 0; col < COLS; col++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.disabled = !canPlay || !!s.cells[col];
        b.setAttribute('aria-label', t('Column {n}', { n: col + 1 }));
        for (let r = 0; r < ROWS; r++) {
          const i = document.createElement('i');
          const at = r * COLS + col, c = s.cells[at];
          if (c) i.className = c === starter ? 'r' : 'y';
          if (winSet.has(at)) i.classList.add('hit');
          if (at === s.last && o.fresh === g.moves.length) i.classList.add('new');
          b.appendChild(i);
        }
        b.onclick = (e) => { e.stopPropagation(); move(o, g.moves.length, col); };
        grid.appendChild(b);
      }
      el.appendChild(grid);
    }
    if (s.win) { st.textContent = s.win.who === 'me' ? t('You won! 🎉') : t('{name} won', { name }); st.classList.toggle('win', s.win.who === 'me'); }
    else if (s.draw) st.textContent = t('It\'s a draw');
    else st.textContent = s.turn === 'me' ? t('Your turn') : t('{name}\'s turn', { name });
    el.appendChild(st);
    if (s.over && o.send) el.appendChild(againBtn(o));
  }
  function againBtn(o, label = 'Play again') {
    const row = document.createElement('div');
    row.className = 'gm-row';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'gm-btn';
    b.textContent = t(label);
    b.onclick = (e) => { e.stopPropagation(); start(o.kind, o); };
    row.appendChild(b);
    return row;
  }
  function paintDraw(el, o, g, starter, name, st) {
    const checks = new Map();
    const s = playDraw(starter, g.moves, (guess, h) => {
      const k = o.gid + '|' + norm(guess);
      if (hashes.has(k)) return hashes.get(k) === h;
      checks.set(k, guess);
      return false;
    });
    // Some guesses not checked yet: check them, then paint again
    if (checks.size) {
      Promise.all([...checks.values()].map((w) => hashOf(o.gid, w))).then(() => { if (el.isConnected) paint(el, o); }, () => {});
    }
    if (!s.pic) {
      const w = document.createElement('div');
      w.className = 'gm-wait';
      w.textContent = starter === 'me' ? t('The drawing could not be sent. Try again.') : t('Waiting for the drawing…');
      el.appendChild(w);
    } else {
      const c = Object.assign(document.createElement('canvas'), { width: 480, height: 480, className: 'gm-pic' });
      c.setAttribute('role', 'img');
      c.setAttribute('aria-label', t('Draw and guess'));
      drawStrokes(c.getContext('2d'), s.pic.d, 480);
      el.appendChild(c);
    }
    const word = starter === 'me' ? g.word || '' : s.got || s.word;
    if (starter === 'me' && word) {
      const wd = document.createElement('small');
      wd.className = 'gm-word';
      wd.textContent = t('Only you see the word: {word}', { word });
      el.appendChild(wd);
    }
    if (s.guesses.length) {
      const ul = document.createElement('ul');
      ul.className = 'gm-guesses';
      for (const x of s.guesses) {
        const li = document.createElement('li');
        li.textContent = `${starter === 'me' ? name : t('You')}: ${x.g} ${x.ok ? '✅' : '❌'}`;
        ul.appendChild(li);
      }
      el.appendChild(ul);
      setTimeout(() => { ul.scrollTop = ul.scrollHeight; }, 0);
    }
    if (s.got) st.textContent = starter === 'me' ? t('{name} got it: {word} 🎉', { name, word: s.got }) : t('You got it! 🎉');
    else if (s.gaveUp) st.textContent = s.word ? t('The word was: {word}', { word: s.word }) : starter === 'me' ? t('{name} gave up', { name }) : t('You gave up');
    else if (!s.pic) st.textContent = '';
    else st.textContent = starter === 'me' ? t('{name} is guessing…', { name }) : t('What is it? Write your guess.');
    el.appendChild(st);
    if (starter === 'them' && s.pic && !s.over && o.peer) {
      const row = document.createElement('div');
      row.className = 'gm-row';
      row.innerHTML = '<input type="text" maxlength="60" autocomplete="off" enterkeyhint="send"><button type="button" class="gm-btn"></button><button type="button" class="gm-btn ghost"></button>';
      const [inp, go, up] = [row.querySelector('input'), ...row.querySelectorAll('button')];
      inp.placeholder = t('Your guess');
      inp.setAttribute('aria-label', t('Your guess'));
      go.textContent = t('Guess');
      up.textContent = t('Give up');
      const send = () => {
        const v = inp.value.trim();
        if (!v) return inp.focus();
        hashOf(o.gid, v).then(() => move(o, g.moves.length, { g: v }), () => {});
      };
      for (const x of [inp, go, up]) x.addEventListener('click', (e) => e.stopPropagation());
      inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); send(); } });
      go.onclick = (e) => { e.stopPropagation(); send(); };
      up.onclick = (e) => { e.stopPropagation(); move(o, g.moves.length, { giveup: 1 }); };
      el.appendChild(row);
    }
    if (s.over && o.send && starter === 'them') el.appendChild(againBtn(o, 'Your turn to draw'));
  }
  function drawStrokes(c, d, size) {
    const k = size / DRAW;
    c.fillStyle = '#fff';
    c.fillRect(0, 0, size, size);
    c.lineCap = c.lineJoin = 'round';
    c.lineWidth = 3.2 * k;
    for (const s of d || []) {
      c.strokeStyle = c.fillStyle = PENS[s[0]] || PENS[0];
      const p = s.slice(1);
      if (p.length < 2) continue;
      c.beginPath();
      if (p.length === 2) { c.arc((p[0] + 0.5) * k, (p[1] + 0.5) * k, c.lineWidth / 2, 0, Math.PI * 2); c.fill(); continue; }
      c.moveTo((p[0] + 0.5) * k, (p[1] + 0.5) * k);
      for (let i = 2; i < p.length; i += 2) c.lineTo((p[i] + 0.5) * k, (p[i + 1] + 0.5) * k);
      c.stroke();
    }
  }

  // ---- Making a move ----
  async function move(o, n, m) {
    const peer = o.peer && peers.get(o.peer.info.id);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: o.name }));
    const g = of(o.gid);
    if (g.moves.length !== n) return; // a move came in meanwhile: the card shows it now
    try {
      await peer.connect();
      peer.sendJson({ t: 'x-game', g: o.gid, n, m });
    } catch { return toast(t('{name} is not answering right now.', { name: peer.info.name })); }
    g.moves.push({ by: 'me', m });
    save(o.gid, g);
    o.fresh = g.moves.length;
    repaint(o.gid);
  }
  // A move (or a question for missed moves) from the other device
  function onMsg(peer, msg) {
    if (!okGid(msg.g)) return;
    const g = of(msg.g);
    // It asks for the moves from number `ask` on: each is sent again as it was made (by them = by me there)
    if (Number.isInteger(msg.ask)) {
      if (msg.ask >= g.moves.length || msg.ask < 0) return;
      const list = g.moves.slice(msg.ask, msg.ask + 60).map((mv, i) => ({ n: msg.ask + i, by: mv.by === 'me' ? 'them' : 'me', m: mv.m }));
      peer.sendJson({ t: 'x-game', g: msg.g, list });
      return;
    }
    const got = Array.isArray(msg.list) ? msg.list.slice(0, 60) : [{ n: msg.n, by: 'them', m: msg.m }];
    let added = 0;
    for (const x of got) {
      const m = okMove(x?.m);
      if (m == null || x.n !== g.moves.length || (x.by !== 'me' && x.by !== 'them')) continue;
      g.moves.push({ by: x.by, m });
      added++;
    }
    if (!added) {
      // A move after one this device missed: ask for what is missing
      if (Number.isInteger(msg.n) && msg.n > g.moves.length) ask(peer, msg.g).catch(() => {});
      return;
    }
    save(msg.g, g);
    for (const c of cards.get(msg.g) || []) c.o.fresh = g.moves.length;
    repaint(msg.g);
    // They gave up on my drawing: the word is shown to them now
    const last = g.moves[g.moves.length - 1];
    if (last.by === 'them' && last.m?.giveup && g.word) {
      move({ gid: msg.g, peer, name: peer.info.name }, g.moves.length, { w: g.word }).catch?.(() => {});
    }
    if (!Array.isArray(msg.list) && !(typeof chatShowing === 'function' && chatShowing(peer))) {
      const text = t('{name} played. Your turn.', { name: peer.info.name });
      toast('🎮 ' + text, 5000);
      if (document.visibilityState !== 'visible') try { notify('🎮 ' + t('Play a game'), text); } catch {}
    }
  }

  // ---- Starting a game ----
  let dlg = null;
  function dialog() {
    if (dlg) return dlg;
    addStyle();
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-games';
    dlg.className = 'games-dialog';
    dlg.setAttribute('aria-labelledby', 'gm-title');
    dlg.innerHTML = `<h3 id="gm-title"></h3>
      <div class="gm-pick">${KINDS.map((k) => `<button type="button" data-game="${k}"><span class="ic" aria-hidden="true">${ICONS[k]}</span><span><b></b><small></small></span></button>`).join('')}</div>
      <div class="gm-draw" hidden>
        <input type="text" maxlength="40" autocomplete="off">
        <canvas width="${DRAW * 2}" height="${DRAW * 2}"></canvas>
        <div class="gm-pens">${PENS.map((c, i) => `<button type="button" data-pen="${i}" style="background:${c}" aria-pressed="${!i}"></button>`).join('')}
          <button type="button" class="btn ghost small" data-act="undo"></button><button type="button" class="btn ghost small" data-act="clear"></button></div>
        <p class="small gm-say" role="status"></p>
        <div class="row"><button type="button" class="btn" data-act="send"></button></div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-act="close"></button></div>`;
    $('#gm-title', dlg).textContent = t('Play a game');
    const about = { ttt: 'Three in a row wins.', c4: 'Drop discs: four in a row wins.', dg: 'Draw something and they guess the word.' };
    for (const b of dlg.querySelectorAll('[data-game]')) {
      $('b', b).textContent = t(NAMES[b.dataset.game]);
      $('small', b).textContent = t(about[b.dataset.game]);
    }
    const inp = $('.gm-draw input', dlg);
    inp.placeholder = t('The word to guess (only you see it)');
    inp.setAttribute('aria-label', inp.placeholder);
    $('canvas', dlg).setAttribute('aria-label', t('Draw here'));
    $('[data-act=undo]', dlg).textContent = t('Undo');
    $('[data-act=clear]', dlg).textContent = t('Clear');
    $('[data-act=send]', dlg).textContent = t('Send the drawing');
    $('[data-act=close]', dlg).textContent = t('Close');
    for (const b of dlg.querySelectorAll('[data-pen]')) b.setAttribute('aria-label', t('Colour'));
    wireCanvas($('canvas', dlg));
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.game) choose(b.dataset.game);
      else if (b.dataset.pen) { pen = Number(b.dataset.pen); for (const x of dlg.querySelectorAll('[data-pen]')) x.setAttribute('aria-pressed', String(x === b)); }
      else if (b.dataset.act === 'undo') { strokes.pop(); paintPad(); }
      else if (b.dataset.act === 'clear') { strokes = []; paintPad(); }
      else if (b.dataset.act === 'send') sendDrawing();
      else if (b.dataset.act === 'close') dlg.close();
    });
    document.body.appendChild(dlg);
    return dlg;
  }
  let ctxO = null; // { peer, name, send }
  let strokes = [], pen = 0, drawing = null;
  function pick(o) {
    if (!o.peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: o.name }));
    ctxO = o;
    const d = dialog();
    $('#gm-title', d).textContent = t('Play a game');
    $('.gm-pick', d).hidden = false;
    $('.gm-draw', d).hidden = true;
    if (!d.open) d.showModal();
  }
  function choose(kind) {
    if (kind !== 'dg') { dlg.close(); start(kind, ctxO); return; }
    strokes = [];
    $('#gm-title', dlg).textContent = t('Draw and guess');
    $('.gm-pick', dlg).hidden = true;
    $('.gm-draw', dlg).hidden = false;
    $('.gm-draw input', dlg).value = '';
    $('.gm-say', dlg).textContent = '';
    paintPad();
    $('.gm-draw input', dlg).focus();
  }
  async function start(kind, o) {
    if (kind === 'dg') {
      if (!o.peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: o.name }));
      pick(o);
      return choose('dg');
    }
    const peer = o.peer && peers.get(o.peer.info.id);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: o.name }));
    const gid = randomHex(4);
    save(gid, { moves: [] });
    await o.send(messageOf(kind, gid));
    try { wsSend({ type: 'stat', kind: 'chatgame' }); } catch {}
  }
  async function sendDrawing() {
    const word = $('.gm-draw input', dlg).value.trim();
    const say = $('.gm-say', dlg);
    if (!norm(word)) { say.textContent = t('Write the word first'); return $('.gm-draw input', dlg).focus(); }
    if (!strokes.some((s) => s.length > 1)) { say.textContent = t('Draw something first'); return; }
    const o = ctxO;
    const peer = o?.peer && peers.get(o.peer.info.id);
    if (!peer) { say.textContent = t('{name} is not here right now. Open OmniBeam on it to send.', { name: o?.name || '' }); return; }
    const gid = randomHex(4);
    const h = await hashOf(gid, word);
    const d = strokes.filter((s) => s.length > 1).map((s) => [s[0], ...s.slice(1).flat()]);
    const m = okMove({ h, d });
    // Kept first, so this device's card shows the drawing at once (and can send it again if it is asked for)
    save(gid, { moves: [{ by: 'me', m }], word: word.slice(0, 40) });
    try {
      await o.send(messageOf('dg', gid));
      await peer.connect();
      peer.sendJson({ t: 'x-game', g: gid, n: 0, m });
    } catch { say.textContent = t('{name} is not answering right now.', { name: peer.info.name }); return; }
    repaint(gid);
    try { wsSend({ type: 'stat', kind: 'chatgame' }); } catch {}
    dlg.close();
  }
  // The drawing pad: strokes [[pen, [x, y], [x, y]…]] in DRAW × DRAW
  function wireCanvas(c) {
    const at = (e) => {
      const r = c.getBoundingClientRect();
      return [Math.max(0, Math.min(DRAW - 1, Math.round(((e.clientX - r.left) / r.width) * DRAW))), Math.max(0, Math.min(DRAW - 1, Math.round(((e.clientY - r.top) / r.height) * DRAW)))];
    };
    const total = () => strokes.reduce((n, s) => n + s.length - 1, 0);
    c.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { c.setPointerCapture(e.pointerId); } catch {}
      if (total() >= MAX_PTS) return;
      drawing = [pen, at(e)];
      strokes.push(drawing);
      paintPad();
    });
    c.addEventListener('pointermove', (e) => {
      if (!drawing || total() >= MAX_PTS) return;
      const p = at(e), q = drawing[drawing.length - 1];
      if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 1.5) return;
      drawing.push(p);
      paintPad();
    });
    for (const ev of ['pointerup', 'pointercancel']) c.addEventListener(ev, () => { drawing = null; });
  }
  function paintPad() {
    const c = $('canvas', dlg);
    drawStrokes(c.getContext('2d'), strokes.map((s) => [s[0], ...s.slice(1).flat()]), c.width);
  }

  window.ChatGames = { parse, card, pick, start, onMsg, messageOf, playGrid, playDraw, hashOf, norm, of, save };
})();
