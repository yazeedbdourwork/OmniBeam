// OmniBeam: more for the chats (2026-11-29), loaded by app.js together with chat.js (the chat with one device) and
// group.js (the group chat of a room):
//   - Polls: ⋮ → Create a poll (a question and 2 to 6 answers). Everyone taps an answer; the bars show the votes on
//     every device, and a vote can be changed or taken back. The poll itself is an ordinary message ("📊 question"
//     and one "○ answer" line each), so older versions, notifications and the TV show it as text; the votes are
//     small notes ({t:'vote'} with one device, {t:'gvote'} in a group) kept in Polls (app.js).
//   - Stickers: a Stickers tab in the emoji panel, 16 big animated stickers drawn here (no pictures downloaded).
//     A sticker is a message too: an invisible mark (U+2063), its emoji and its words in the sender's language;
//     OmniBeam shows it as a sticker with the words in the reader's language, older versions as the emoji and words.
//     GIF sends a GIF (or any picture) from this device; it plays in its bubble.
//   - Export chat: ⋮ → Export chat saves the chat as a text file, as a web page with its photos, or prints it (Save
//     as PDF in the print window). Made on this device from what it keeps; nothing is uploaded.
// It uses app.js's helpers ($, t, toast, escapeHtml, formatSize, Polls…) directly.
'use strict';
(function () {
  const STYLE = `
.bubble.poll { width: min(320px, 100%); }
.poll-q { display: block; font-weight: 700; margin: 2px 0 2px; overflow-wrap: anywhere; }
.poll-hint { display: block; font-size: 12px; opacity: .75; margin-bottom: 6px; }
.poll-opt { position: relative; display: flex; align-items: center; gap: 8px; width: 100%; margin: 4px 0; padding: 8px 10px; border: 1px solid rgba(127,127,127,.35); border-radius: 12px; background: transparent; color: inherit; font: inherit; text-align: start; cursor: pointer; overflow: hidden; }
.bubble.out .poll-opt { border-color: rgba(255,255,255,.45); }
.poll-opt .poll-bar { position: absolute; inset: 0 auto 0 0; background: rgba(108,92,231,.18); transition: width .3s; pointer-events: none; }
[dir=rtl] .poll-opt .poll-bar { inset: 0 0 0 auto; }
.bubble.out .poll-opt .poll-bar { background: rgba(255,255,255,.22); }
.poll-opt .poll-t { position: relative; flex: 1; min-width: 0; overflow-wrap: anywhere; }
.poll-opt .poll-n { position: relative; font-weight: 700; font-variant-numeric: tabular-nums; }
.poll-opt .poll-ck { position: relative; width: 18px; height: 18px; flex: none; border-radius: 50%; border: 2px solid currentColor; opacity: .6; display: flex; align-items: center; justify-content: center; font-size: 11px; }
.poll-opt.mine .poll-ck { opacity: 1; background: var(--accent, #6c5ce7); border-color: var(--accent, #6c5ce7); color: #fff; }
.bubble.out .poll-opt.mine .poll-ck { background: #fff; border-color: #fff; color: #6c5ce7; }
.poll-opt:disabled { cursor: default; }
.poll-who { display: block; font-size: 11.5px; opacity: .75; margin: -2px 0 4px; padding-inline-start: 4px; overflow-wrap: anywhere; }
.chat-poll-dlg .poll-form { display: flex; flex-direction: column; gap: 8px; margin: 10px 0; }
.chat-poll-dlg .poll-form input { width: 100%; min-width: 0; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; }
.chat-poll-dlg .poll-form .poll-qi { font-weight: 600; }
.bubble.sticker { background: none !important; box-shadow: none; padding: 0 2px; }
.bubble.sticker::after { display: none; }
.bubble.sticker .chat-meta { background: rgba(0,0,0,.35); color: #fff; padding: 1px 6px; border-radius: 8px; opacity: 1; }
.stk { position: relative; width: 132px; height: 132px; display: flex; flex-direction: column; align-items: center; justify-content: center; border-radius: 34px; color: #fff; box-shadow: 0 3px 10px rgba(0,0,0,.18); user-select: none; }
.stk .stk-e { font-size: 58px; line-height: 1; animation: stk-bob 1.6s ease-in-out infinite; filter: drop-shadow(0 3px 2px rgba(0,0,0,.2)); }
.stk .stk-c { margin-top: 8px; padding: 0 8px; font-weight: 800; font-size: 15px; text-align: center; line-height: 1.15; text-shadow: 0 1px 2px rgba(0,0,0,.35); overflow-wrap: anywhere; }
.stk.a1 .stk-e { animation-name: stk-wiggle; } .stk.a2 .stk-e { animation-name: stk-pulse; } .stk.a3 .stk-e { animation-name: stk-spin; animation-duration: 2.4s; }
@keyframes stk-bob { 50% { transform: translateY(-7px); } }
@keyframes stk-wiggle { 25% { transform: rotate(-12deg); } 75% { transform: rotate(12deg); } }
@keyframes stk-pulse { 50% { transform: scale(1.16); } }
@keyframes stk-spin { 0%, 70% { transform: rotate(0); } 100% { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .stk .stk-e { animation: none !important; } }
.chat-emoji .emo-tabs { grid-column: 1 / -1; display: flex; gap: 6px; padding: 2px 0 4px; position: sticky; top: -6px; background: var(--card, inherit); z-index: 1; }
.chat-emoji .emo-tabs button { font-size: 13px !important; font-weight: 600; padding: 4px 12px !important; border-radius: 999px !important; border: 1px solid rgba(127,127,127,.35) !important; }
.chat-emoji .emo-tabs button[aria-selected="true"] { background: var(--accent, #6c5ce7) !important; color: #fff; border-color: transparent !important; }
.chat-emoji .stk-grid { grid-column: 1 / -1; display: grid; grid-template-columns: repeat(auto-fill, minmax(74px, 1fr)); gap: 6px; }
.chat-emoji .stk-grid button { padding: 0 !important; display: flex; justify-content: center; }
.chat-emoji .stk-grid .stk { width: 70px; height: 70px; border-radius: 18px; box-shadow: none; }
.chat-emoji .stk-grid .stk .stk-e { font-size: 30px; animation: none; }
.chat-emoji .stk-grid .stk .stk-c { font-size: 9.5px; margin-top: 3px; }
.chat-emoji .stk-grid .stk-gif { width: 70px; height: 70px; border-radius: 18px; border: 2px dashed rgba(127,127,127,.5); display: flex; align-items: center; justify-content: center; font-weight: 800; font-size: 15px; color: inherit; }
.chat-emoji.stk-on > [data-emoji] { display: none; }
.chat-emoji:not(.stk-on) > .stk-grid { display: none; }
.chat-export-dlg .chat-pick-list small { display: block; font-weight: 400; opacity: .75; }
`;
  let styled = false;
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }

  // ---------- Polls ----------
  const Q = '📊 ';
  const O = '○ ';
  function parsePoll(text) {
    if (typeof text !== 'string' || !text.startsWith(Q) || text.length > 1200) return null;
    const lines = text.split('\n');
    const q = lines[0].slice(Q.length).trim();
    const opts = lines.slice(1).map((l) => (l.startsWith(O) ? l.slice(O.length).trim() : null));
    if (!q || opts.length < 2 || opts.length > POLL_MAX || opts.some((o) => !o)) return null;
    return { q, opts };
  }
  const pollText = (q, opts) => [Q + q, ...opts.map((o) => O + o)].join('\n');
  // The card. o: { id, mine (this device sent it), group (names of voters shown), vote(v) }
  function pollCard(el, poll, o) {
    addStyle();
    el.classList.add('poll');
    const votes = Polls.of(o.id);
    const counts = poll.opts.map(() => 0);
    const names = poll.opts.map(() => []);
    for (const [who, v] of Object.entries(votes.by)) if (counts[v] !== undefined) { counts[v]++; names[v].push(who === 'them' ? '' : who); }
    if (counts[votes.me] !== undefined) { counts[votes.me]++; names[votes.me].unshift(t('You')); }
    const total = counts.reduce((a, b) => a + b, 0);
    const q = document.createElement('b');
    q.className = 'poll-q';
    q.textContent = '📊 ' + poll.q;
    el.appendChild(q);
    const hint = document.createElement('small');
    hint.className = 'poll-hint';
    hint.textContent = (votes.me < 0 ? t('Tap an answer to vote') : t('Tap your answer again to take your vote back')) + ' · ' + (total === 1 ? t('1 vote') : t('{n} votes', { n: total }));
    el.appendChild(hint);
    poll.opts.forEach((text, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'poll-opt' + (votes.me === i ? ' mine' : '');
      b.setAttribute('aria-pressed', String(votes.me === i));
      b.innerHTML = '<span class="poll-bar"></span><span class="poll-ck" aria-hidden="true"></span><span class="poll-t"></span><span class="poll-n"></span>';
      $('.poll-bar', b).style.width = total ? `${Math.round((counts[i] / total) * 100)}%` : '0';
      $('.poll-ck', b).textContent = votes.me === i ? '✓' : '';
      $('.poll-t', b).textContent = text;
      $('.poll-n', b).textContent = String(counts[i]);
      b.disabled = !o.vote;
      b.onclick = (e) => { e.stopPropagation(); o.vote?.(votes.me === i ? -1 : i); };
      el.appendChild(b);
      if (o.group && names[i].filter(Boolean).length) {
        const who = document.createElement('small');
        who.className = 'poll-who';
        who.textContent = names[i].filter(Boolean).join(', ');
        el.appendChild(who);
      }
    });
  }
  // ⋮ → Create a poll: the question and two to six answers, then send(text)
  function composePoll(send) {
    addStyle();
    let dlg = document.getElementById('dlg-chat-poll');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-poll';
      dlg.className = 'chat-poll-dlg';
      dlg.setAttribute('aria-labelledby', 'chat-poll-title');
      dlg.innerHTML = '<h3 id="chat-poll-title"></h3><div class="poll-form"><input class="poll-qi" maxlength="200" autocomplete="off"><div class="poll-os"></div>'
        + '<button type="button" class="btn ghost small" data-act="add"></button></div>'
        + '<div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Create a poll');
    const qi = $('.poll-qi', dlg);
    qi.value = '';
    qi.placeholder = t('Ask a question');
    qi.setAttribute('aria-label', t('Ask a question'));
    const os = $('.poll-os', dlg);
    os.innerHTML = '';
    const addOpt = () => {
      if (os.children.length >= POLL_MAX) return;
      const i = document.createElement('input');
      i.maxLength = 80;
      i.autocomplete = 'off';
      const n = os.children.length + 1;
      i.placeholder = t('Answer {n}', { n });
      i.setAttribute('aria-label', t('Answer {n}', { n }));
      os.appendChild(i);
      $('[data-act=add]', dlg).hidden = os.children.length >= POLL_MAX;
      return i;
    };
    addOpt();
    addOpt();
    $('[data-act=add]', dlg).textContent = '+ ' + t('Add an answer');
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=yes]', dlg).textContent = t('Send');
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'no') return dlg.close();
      if (act === 'add') { addOpt()?.focus(); return; }
      if (act !== 'yes') return;
      const one = (s) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
      const q = one(qi.value);
      const opts = [...os.children].map((i) => one(i.value)).filter(Boolean);
      if (!q) { qi.focus(); return toast(t('Write the question first.')); }
      if (opts.length < 2) return toast(t('A poll needs at least two answers.'));
      dlg.close();
      send(pollText(q, opts));
    };
    dlg.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (e.target === os.lastElementChild && os.children.length < POLL_MAX && e.target.value.trim()) addOpt().focus(); else $('[data-act=yes]', dlg).click(); } };
    dlg.showModal();
    qi.focus();
  }

  // ---------- Stickers ----------
  const MARK = '⁣';
  const STICKERS = [
    ['👍', 'Got it', '#22a06b', '#0e7a4f', 0], ['😂', 'LOL', '#ffb020', '#f0700a', 1], ['❤️', 'Love it', '#ff5c8a', '#d61f69', 2],
    ['🎉', 'Congrats!', '#8f84ff', '#5248e8', 3], ['🙏', 'Thank you', '#36b3f0', '#1673c9', 0], ['👋', 'Hi!', '#ffa94d', '#e8590c', 1],
    ['☕', 'Good morning', '#c08457', '#8a5530', 0], ['😴', 'Good night', '#5c6ac4', '#2b2f77', 0], ['🚗', 'On my way', '#20c997', '#0b8a6b', 1],
    ['⏳', 'One moment', '#868e96', '#495057', 3], ['😮', 'Wow', '#f783ac', '#c2255c', 2], ['😢', 'Oh no', '#74c0fc', '#1c7ed6', 0],
    ['🔥', 'Amazing', '#ff922b', '#e03131', 2], ['🤔', 'Hmm…', '#a9e34b', '#5c940d', 1], ['✅', 'Done', '#38d9a9', '#087f5b', 2],
    ['🎂', 'Happy birthday!', '#e599f7', '#ae3ec9', 1],
  ];
  const stickerText = (i) => `${MARK}${STICKERS[i][0]} ${t(STICKERS[i][1])}`;
  function parseSticker(text) {
    if (typeof text !== 'string' || text[0] !== MARK || text.length > 80) return -1;
    return STICKERS.findIndex((s) => text.startsWith(MARK + s[0] + ' '));
  }
  function stickerEl(i) {
    const [e, words, c1, c2, anim] = STICKERS[i];
    const d = document.createElement('div');
    d.className = `stk a${anim}`;
    d.style.background = `linear-gradient(145deg, ${c1}, ${c2})`;
    d.innerHTML = '<span class="stk-e" aria-hidden="true"></span><span class="stk-c"></span>';
    $('.stk-e', d).textContent = e;
    $('.stk-c', d).textContent = t(words);
    d.setAttribute('role', 'img');
    d.setAttribute('aria-label', `${e} ${t(words)}`);
    return d;
  }
  function stickerBubble(el, i) {
    addStyle();
    el.classList.add('sticker');
    el.appendChild(stickerEl(i));
  }
  // The emoji panel gets two tabs, Emoji and Stickers. opts: { send(text), gif() | null }
  function wirePanel(panel, opts) {
    addStyle();
    if (!panel.querySelector('.emo-tabs')) {
      const tabs = document.createElement('div');
      tabs.className = 'emo-tabs';
      tabs.setAttribute('role', 'tablist');
      tabs.innerHTML = '<button type="button" role="tab" data-etab="emoji" aria-selected="true"></button><button type="button" role="tab" data-etab="stk" aria-selected="false"></button>';
      panel.prepend(tabs);
      const grid = document.createElement('div');
      grid.className = 'stk-grid';
      STICKERS.forEach((s, i) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.sticker = String(i);
        b.appendChild(stickerEl(i));
        grid.appendChild(b);
      });
      const gif = document.createElement('button');
      gif.type = 'button';
      gif.dataset.gif = '1';
      gif.innerHTML = '<span class="stk-gif">GIF</span>';
      grid.appendChild(gif);
      panel.appendChild(grid);
    }
    $('[data-etab=emoji]', panel).textContent = t('Emoji');
    $('[data-etab=stk]', panel).textContent = t('Stickers');
    const gif = $('[data-gif]', panel);
    gif.hidden = !opts.gif;
    gif.title = t('Send a GIF from this device');
    gif.setAttribute('aria-label', t('Send a GIF from this device'));
    for (const b of panel.querySelectorAll('[data-sticker]')) b.title = t(STICKERS[Number(b.dataset.sticker)][1]);
    panel.addEventListener('click', (e) => {
      const tab = e.target.closest('[data-etab]');
      if (tab) {
        e.stopPropagation();
        const stk = tab.dataset.etab === 'stk';
        panel.classList.toggle('stk-on', stk);
        for (const b of panel.querySelectorAll('[data-etab]')) b.setAttribute('aria-selected', String((b.dataset.etab === 'stk') === stk));
        return;
      }
      const st = e.target.closest('[data-sticker]');
      if (st) { e.stopPropagation(); opts.send(stickerText(Number(st.dataset.sticker))); return; }
      if (e.target.closest('[data-gif]') && opts.gif) {
        e.stopPropagation();
        const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: 'image/gif,image/webp,image/png,image/*' });
        input.onchange = () => { const fs = [...input.files]; input.remove(); if (fs.length) opts.gif(fs); };
        input.click();
      }
    }, true);
  }

  // ---------- Export chat ----------
  // items: [{ at, mine, from, text, file: { name, size, image, load() } }]
  const dt = (at) => new Date(at).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  const fname = (title, ext) => `OmniBeam chat - ${String(title).replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'chat'} - ${new Date().toISOString().slice(0, 10)}.${ext}`;
  function lineOf(it) {
    const who = it.mine ? t('You') : it.from;
    const st = parseSticker(it.text);
    const body = it.file ? `📎 ${it.file.name} (${formatSize(it.file.size || 0)})` : st >= 0 ? `[${t('Sticker')}] ${STICKERS[st][0]} ${t(STICKERS[st][1])}` : String(it.text || '').replace(MARK, '');
    return `[${dt(it.at)}] ${who}: ${body}`;
  }
  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  async function small(blob) {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(bmp.width * k));
      c.height = Math.max(1, Math.round(bmp.height * k));
      c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close?.();
      return c.toDataURL('image/jpeg', 0.78);
    } catch { return ''; }
  }
  async function htmlOf(title, items, photos, forPrint) {
    const esc = escapeHtml;
    const root = document.documentElement;
    let n = 0;
    const rows = [];
    for (const it of items) {
      const st = parseSticker(it.text);
      let body;
      if (it.file) {
        let pic = '';
        if (photos && it.file.image && n < 200) {
          const blob = await it.file.load().catch(() => null);
          const d = blob ? await small(blob) : '';
          if (d) { n++; pic = `<img src="${d}" alt="${esc(it.file.name)}">`; }
        }
        body = `${pic}<span class="f">📎 ${esc(it.file.name)} · ${esc(formatSize(it.file.size || 0))}</span>`;
      } else if (st >= 0) body = `<span class="s">${STICKERS[st][0]}</span><span>${esc(t(STICKERS[st][1]))}</span>`;
      else body = `<span class="t">${esc(String(it.text || ''))}</span>`;
      rows.push(`<div class="m ${it.mine ? 'o' : 'i'}"><small>${esc(it.mine ? t('You') : it.from)} · ${esc(dt(it.at))}</small>${body}</div>`);
    }
    return `<!doctype html><html lang="${esc(root.lang || 'en')}" dir="${esc(root.dir || 'ltr')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">`
      + `<title>${esc(title)} | OmniBeam</title><style>body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f2f1f8;color:#111;margin:0;padding:16px}`
      + 'h1{font-size:20px;margin:0 0 2px}header p{margin:0 0 14px;color:#555;font-size:13px}.m{max-width:min(78%,520px);margin:6px 0;padding:8px 12px;border-radius:16px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.12);overflow-wrap:anywhere}'
      + '.m.o{margin-inline-start:auto;background:#6c5ce7;color:#fff}.m small{display:block;font-size:11px;opacity:.7;margin-bottom:2px}.t{white-space:pre-wrap}.m img{display:block;max-width:100%;border-radius:10px;margin:4px 0}.s{font-size:40px;display:block}.f{font-size:13px}'
      + '@media print{body{background:#fff;padding:0}.m{box-shadow:none;border:1px solid #ccc;break-inside:avoid}.m.o{background:#eeeafd;color:#111}}</style></head><body>'
      + `<header><h1>${esc(title)}</h1><p>${esc(t('Exported from OmniBeam on {date}', { date: dt(Date.now()) }))} · ${esc(items.length === 1 ? t('1 message') : t('{n} messages', { n: items.length }))}</p></header>`
      + rows.join('') + (forPrint ? '' : '') + '</body></html>';
  }
  async function run(kind, title, items) {
    if (!items.length) return toast(t('There is nothing in this chat to export yet.'));
    if (kind === 'txt') {
      const text = `${title}\n${t('Exported from OmniBeam on {date}', { date: dt(Date.now()) })}\n\n${items.map(lineOf).join('\n')}\n`;
      download(new Blob([text], { type: 'text/plain;charset=utf-8' }), fname(title, 'txt'));
      return toast(t('Chat saved as a text file'));
    }
    if (kind === 'html') {
      toast(t('Getting the chat ready…'));
      const html = await htmlOf(title, items, true, false);
      download(new Blob([html], { type: 'text/html;charset=utf-8' }), fname(title, 'html'));
      return toast(t('Chat saved as a web page'));
    }
    // Print (Save as PDF in the print window). The window is opened at once (a tap), then filled in.
    let w = null;
    try { w = window.open('', '_blank'); } catch {}
    const html = await htmlOf(title, items, true, true);
    if (w && w.document) {
      w.document.open();
      w.document.write(html);
      w.document.close();
      setTimeout(() => { try { w.focus(); w.print(); } catch {} }, 500);
      return;
    }
    download(new Blob([html], { type: 'text/html;charset=utf-8' }), fname(title, 'html'));
    toast(t('Your browser blocked the print window, so the chat was saved as a web page. Open it and print it.'), 6000);
  }
  function exportChat(title, items) {
    addStyle();
    let dlg = document.getElementById('dlg-chat-export');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-export';
      dlg.className = 'chat-export-dlg';
      dlg.setAttribute('aria-labelledby', 'chat-export-title');
      dlg.innerHTML = '<h3 id="chat-export-title"></h3><p class="muted"></p><div class="chat-pick-list"></div><div class="row"><button type="button" class="btn ghost" data-act="no"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Export chat');
    $('p', dlg).textContent = t('Made on this device from what it keeps. Nothing is uploaded.');
    $('[data-act=no]', dlg).textContent = t('Cancel');
    const list = $('.chat-pick-list', dlg);
    list.innerHTML = '';
    for (const [kind, label, sub] of [['txt', t('Text file (.txt)'), t('Messages and file names')], ['html', t('Web page with photos (.html)'), t('Opens in any browser')], ['print', t('Print or save as PDF'), t('Choose Save as PDF in the print window')]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.kind = kind;
      b.innerHTML = '<span></span><small></small>';
      b.firstChild.textContent = label;
      $('small', b).textContent = sub;
      b.onclick = () => { dlg.close(); run(kind, title, items).catch((err) => toast(err.message || t('Something went wrong. Try again.'))); };
      list.appendChild(b);
    }
    dlg.onclick = (e) => { if (e.target.closest('[data-act=no]')) dlg.close(); };
    dlg.showModal();
  }

  window.ChatPlus = { style: addStyle, parsePoll, pollCard, composePoll, parseSticker, stickerBubble, wirePanel, exportChat, lineOf };
})();
