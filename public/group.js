// OmniBeam: the group chat of a room, loaded by app.js when it is first opened (the "Group chat" button above the
// devices, shown once three devices or more are in the same public room or team room). What is written goes to
// every device of the room that is here now, each over its own encrypted connection; voice messages too (voice.js).
// It looks like the chat with one device (chat.js gives its styles), with the sender's name over each message.
// Who is in the room and the messages kept on this device: Groups in app.js.
// 2026-11-29: Create a poll (the 📊 button at the top; votes with everyone's name, chatplus.js), and the words of a
// voice message under it when it was recorded with "Voice messages with text".
// 2026-11-29c: @mentions (type @ for the list of who is here; @everyone too: the device mentioned gets a notification
// even while it is busy, see Groups.mentions in app.js), text styles (*bold* _italic_ ~strike~ `code`), and group
// voice and video calls (the phone and camera buttons at the top, gcall.js).
'use strict';
(function () {
  const STYLE = `
.group-dialog .chat-who small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.group-dialog .g-from { display: block; font-size: 12px; font-weight: 700; margin-bottom: 1px; }
.group-dialog .avatar.g { background: linear-gradient(145deg, #8f84ff, #5248e8); font-size: 20px; }

.group-dialog .g-mention { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 12px; border-top: 1px solid var(--border, rgba(127,127,127,.25)); }
.group-dialog .g-mention[hidden] { display: none; }
.group-dialog .g-mention button { border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; border-radius: 999px; padding: 6px 12px; font: inherit; font-size: 14px; cursor: pointer; }
.group-dialog .g-mention button:hover, .group-dialog .g-mention button:focus-visible { background: rgba(127,127,127,.15); }
.group-dialog .g-callbar { display: flex; align-items: center; gap: 10px; padding: 8px 12px; background: rgba(47,191,113,.14); border-bottom: 1px solid var(--border, rgba(127,127,127,.25)); }
.group-dialog .g-callbar[hidden] { display: none; }
.group-dialog .g-callbar span { flex: 1; min-width: 0; }
`;
  let styled = false;
  let current = null; // { gid, dlg }
  const timeOf = (at) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  // Each sender's name in its own colour
  const nameColor = (name) => {
    let h = 0;
    for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h} 70% ${document.documentElement.dataset.theme === 'dark' || matchMedia('(prefers-color-scheme: dark)').matches ? 72 : 38}%)`;
  };
  function dialog() {
    let dlg = document.getElementById('dlg-group');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-group';
    dlg.className = 'chat-dialog group-dialog';
    dlg.setAttribute('aria-labelledby', 'group-title');
    dlg.innerHTML = `
      <div class="chat-head">
        <div class="avatar g" aria-hidden="true">👥</div>
        <div class="chat-who"><b id="group-title"></b><small class="g-members"></small></div>
        <button type="button" class="icon-btn" data-act="gcall-voice" title="${escapeHtml(t('Group voice call'))}" aria-label="${escapeHtml(t('Group voice call'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.5c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg></button>
        <button type="button" class="icon-btn" data-act="gcall-video" title="${escapeHtml(t('Group video call'))}" aria-label="${escapeHtml(t('Group video call'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m23 7-7 5 7 5zM1 5h15v14H1z"/></svg></button>
        <button type="button" class="icon-btn" data-act="poll" title="${escapeHtml(t('Create a poll'))}" aria-label="${escapeHtml(t('Create a poll'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg></button>
        <button type="button" class="icon-btn" data-act="close" title="${escapeHtml(t('Close'))}" aria-label="${escapeHtml(t('Close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </div>
      <div class="g-callbar" hidden><span></span><button type="button" class="btn small" data-act="gcall-join"></button></div>
      <div class="chat-thread" role="log" aria-live="polite" tabindex="0"></div>
      <p class="chat-note"></p>
      <div class="g-mention" hidden role="listbox" aria-label="${escapeHtml(t('Mention someone'))}"></div>
      <div class="chat-compose">
        <button type="button" class="icon-btn" data-act="gfile" title="${escapeHtml(t('Send photos or files'))}" aria-label="${escapeHtml(t('Send photos or files'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/></svg></button>
        <input type="file" multiple hidden class="g-file-input">
        <textarea rows="1" maxlength="5000" aria-label="${escapeHtml(t('Message'))}" placeholder="${escapeHtml(t('Message'))}"></textarea>
        <button type="button" class="icon-btn" data-act="voice" title="${escapeHtml(t('Record a voice message'))}" aria-label="${escapeHtml(t('Record a voice message'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/></svg></button>
        <button type="button" class="icon-btn round" data-act="send" title="${escapeHtml(t('Send'))}" aria-label="${escapeHtml(t('Send'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg></button>
      </div>`;
    document.body.appendChild(dlg);
    return dlg;
  }
  function render(keepScroll) {
    if (!current) return;
    const { gid, dlg } = current;
    const g = Groups.mine.get(gid);
    const members = Groups.members(gid);
    $('#group-title').textContent = g ? g.name : t('Group chat');
    $('.g-members', dlg).textContent = [t('You'), ...members.map((p) => p.info.name)].join(', ');
    const thread = $('.chat-thread', dlg);
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
    thread.innerHTML = '';
    const items = Groups.items(gid);
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'chat-empty';
      empty.textContent = t('Write to everyone in this room at once. Devices that are away get it when they come back while you are here.');
      thread.appendChild(empty);
    }
    items.forEach((m, i) => {
      const prev = items[i - 1];
      const next = items[i + 1];
      const same = (x) => x && !!x.mine === !!m.mine && x.from === m.from && Math.abs(x.at - m.at) < 120000;
      const b = document.createElement('div');
      b.className = `bubble text ${m.mine ? 'out' : 'in'}`;
      if (same(prev)) b.classList.add('grp');
      if (same(next)) b.classList.add('more-next'); else b.classList.add('tail');
      if (m.men) b.classList.add('mentioned');
      if (!m.mine && !same(prev)) {
        const from = document.createElement('span');
        from.className = 'g-from';
        from.textContent = m.from;
        from.style.color = nameColor(m.from);
        b.appendChild(from);
      }
      if (m.gf) fileBubble(b, m);
      else if (m.voice && window.Voice) {
        b.classList.add('voice');
        b.appendChild(window.Voice.player({ id: m.id, ms: m.voice.ms, load: () => VoiceStore.get(m.id, m.voice.mime) }));
        if (m.voice.tx && window.Voice.textBox) b.appendChild(window.Voice.textBox(m.voice.tx));
        else if (window.Voice.aiBox) b.appendChild(window.Voice.aiBox(m.id, () => VoiceStore.get(m.id, m.voice.mime)));
      } else if (window.ChatPlus && m.id && window.ChatPlus.parsePoll(m.text)) {
        window.ChatPlus.pollCard(b, window.ChatPlus.parsePoll(m.text), { id: m.id, group: true, vote: members.length ? (v) => vote(m.id, v) : null });
      } else if (window.ChatPlus && window.ChatPlus.parseSticker(m.text) >= 0) {
        window.ChatPlus.stickerBubble(b, window.ChatPlus.parseSticker(m.text));
      } else {
        const p = document.createElement('div');
        p.className = 'msg-text';
        p.innerHTML = typeof fmtText === 'function' ? fmtText(m.text) : linkify(m.text);
        markMentions(p, members);
        b.appendChild(p);
      }
      const foot = document.createElement('div');
      foot.className = 'chat-foot';
      const meta = document.createElement('div');
      meta.className = 'chat-meta';
      const got = m.mine && m.got ? m.got.length : m.to;
      meta.textContent = timeOf(m.at) + (m.mine && got ? ' · ' + t('{n} devices', { n: got }) : '') + (m.late ? ' · ' + t('arrived later') : '');
      foot.appendChild(meta);
      b.appendChild(foot);
      thread.appendChild(b);
    });
    const note = $('.chat-note', dlg);
    note.hidden = members.length > 0;
    note.textContent = t('Nobody else in this room is here right now.');
    for (const el of dlg.querySelectorAll('.chat-compose textarea, .chat-compose button')) el.disabled = !members.length;
    $('[data-act=poll]', dlg).hidden = !members.length || !window.ChatPlus;
    const canCall = !!navigator.mediaDevices?.getUserMedia && 'RTCPeerConnection' in window && !IS_TV;
    $('[data-act=gcall-voice]', dlg).hidden = $('[data-act=gcall-video]', dlg).hidden = !members.length || !canCall;
    paintCallBar();
    paintSend();
    if (!keepScroll || atEnd) thread.scrollTop = thread.scrollHeight;
    Groups.read(gid);
  }
  function paintSend() {
    const dlg = current.dlg;
    const has = !!$('textarea', dlg).value.trim();
    $('[data-act=send]', dlg).hidden = !has && !!window.Voice?.can();
    $('[data-act=voice]', dlg).hidden = has || !window.Voice?.can();
  }
  // To each device of the room here now, over its own connection
  async function sendText(given) {
    const ta = $('.chat-compose textarea', current.dlg);
    const text = typeof given === 'string' ? given : ta.value.trim();
    if (!text) return ta.focus();
    const { gid } = current;
    const members = Groups.members(gid);
    if (!members.length) return toast(t('Nobody else in this room is here right now.'));
    if (typeof given !== 'string') {
      ta.value = '';
      ta.style.height = '';
      paintSend();
    }
    const id = randomHex(8);
    Groups.add(gid, { id, text, mine: 1, from: me.name, at: Date.now(), to: members.length });
    const results = await Promise.all(members.map(async (p) => {
      try {
        await p.connect();
        p.sendJson({ t: 'gtext', g: gid, id, text });
        return true;
      } catch { return false; }
    }));
    const failed = members.filter((p, i) => !results[i]).map((p) => p.info.name);
    window.Super10?.markGot(gid, id, members.filter((p, i) => results[i]).map((p) => p.info.name));
    if (failed.length) toast(t('Not delivered to {names}', { names: failed.join(', ') }), 5000);
    ta.focus();
  }
  // A vote in a poll: to everyone here now
  async function vote(id, v) {
    if (!current) return;
    const { gid } = current;
    const members = Groups.members(gid);
    if (!members.length) return toast(t('Nobody else in this room is here right now.'));
    Polls.set(id, 'me', v);
    render(true);
    await Promise.all(members.map(async (p) => { try { await p.connect(); p.sendJson({ t: 'gvote', g: gid, id, v }); } catch {} }));
  }
  async function sendVoice(blob, ms, tx) {
    if (!current) return;
    const { gid } = current;
    const members = Groups.members(gid);
    if (!members.length) return;
    const id = randomHex(8);
    await VoiceStore.put(id, blob);
    Groups.add(gid, { id, text: voiceLabel(ms), voice: { ms: Math.round(ms), mime: blob.type, ...(tx ? { tx: tx.slice(0, VOICE_TX_MAX) } : {}) }, mine: 1, from: me.name, at: Date.now(), to: members.length });
    const results = await Promise.all(members.map((p) => p.sendVoice(blob, ms, { id, g: gid, ...(tx ? { tx } : {}) })));
    const failed = members.filter((p, i) => !results[i]).map((p) => p.info.name);
    window.Super10?.markGot(gid, id, members.filter((p, i) => results[i]).map((p) => p.info.name));
    if (failed.length) toast(t('Not delivered to {names}', { names: failed.join(', ') }), 5000);
    wsSend({ type: 'stat', kind: 'voice' });
  }
  function open(gid) {
    window.Chat?.style?.();
    if (!styled) {
      styled = true;
      const s = document.createElement('style');
      s.textContent = STYLE;
      document.head.appendChild(s);
    }
    const dlg = dialog();
    current = { gid, dlg };
    const ta = $('textarea', dlg);
    ta.value = '';
    ta.oninput = () => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(140, ta.scrollHeight + 2) + 'px';
      paintSend();
      paintMention();
    };
    ta.onkeydown = (e) => {
      const box = $('.g-mention', dlg);
      if (!box.hidden && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) && box.firstElementChild) { e.preventDefault(); return pickMention(box.firstElementChild.dataset.mention); }
      if (!box.hidden && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box.hidden = true; return; }
      if (e.key === 'Enter' && !e.shiftKey && !isPhone && !e.isComposing) { e.preventDefault(); sendText(); }
    };
    $('.g-mention', dlg).hidden = true;
    const mic = $('[data-act=voice]', dlg);
    if (window.Voice && !mic.wired) {
      mic.wired = true;
      window.Voice.wire(mic, $('.chat-compose', dlg), {
        allowed: () => !!current && Groups.members(current.gid).length > 0,
        send: (blob, ms, tx) => sendVoice(blob, ms, tx),
      });
    }
    dlg.onclick = (e) => {
      const men = e.target.closest('[data-mention]');
      if (men) return pickMention(men.dataset.mention);
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'gcall-voice' || act === 'gcall-video') groupCalls('start')(current.gid, act === 'gcall-video').catch(() => {});
      else if (act === 'gcall-join') groupCalls('join')(current.gid).catch(() => {});
      else if (act === 'send') sendText();
      else if (act === 'gfile') $('.g-file-input', dlg).click();
      else if (act === 'poll') window.ChatPlus?.composePoll((text) => { if (current) sendText(text); });
    };
    const fin = $('.g-file-input', dlg);
    fin.onchange = () => {
      const files = [...fin.files];
      fin.value = '';
      if (files.length && current) s10().then(() => window.Super10.sendFiles(current.gid, files)).catch(() => toast(t('Connection lost')));
    };
    s10().catch(() => {});
    dlg.onclose = () => { if (current && !dlg.open) current = null; };
    render();
    if (!dlg.open) dlg.showModal();
    if (!isPhone) ta.focus();
  }
  const s10 = () => loadScript('/super10.js?v=2');
  // A photo or file sent in the group (2026-12-19, super10.js): its picture, name and size; tap to open, Save
  function fileBubble(b, m) {
    const gf = m.gf;
    const load = () => s10().then(() => window.Super10.getFile(m.id));
    const f = { name: gf.name, size: gf.size, mime: gf.mime };
    if (gf.th) {
      const img = document.createElement('img');
      img.src = gf.th;
      img.alt = gf.name;
      img.className = 'g-pic';
      img.style.cssText = 'display: block; max-width: 240px; max-height: 240px; border-radius: 12px; cursor: zoom-in';
      img.onclick = () => load().then((blob) => { if (blob) media('preview')({ ...f, blob }, null, null); else toast(t('This file is no longer on this device')); });
      b.appendChild(img);
    }
    const row = document.createElement('div');
    row.className = 'g-file';
    row.style.cssText = 'display: flex; align-items: center; gap: 8px; margin-top: 4px';
    const name = document.createElement('span');
    name.style.cssText = 'flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap';
    name.textContent = (gf.th ? '' : '📎 ') + gf.name + ' · ' + formatSize(gf.size);
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn ghost small';
    save.textContent = t('Save');
    save.onclick = () => load().then((blob) => { if (blob) downloadBlob({ name: gf.name, blob }); else toast(t('This file is no longer on this device')); });
    row.append(name, save);
    b.appendChild(row);
  }
  // @Name of someone in the room (or @everyone, or this device's own name): shown in bold colour
  function markMentions(el, members) {
    if (!/@/.test(el.textContent)) return;
    const names = [...new Set([...members.map((p) => p.info.name), me.name, customName(), 'everyone', 'all'].filter(Boolean))].sort((a, b) => b.length - a.length);
    const lower = names.map((n) => '@' + n.toLowerCase());
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walk.nextNode()) if (walk.currentNode.nodeValue.includes('@') && !walk.currentNode.parentElement.closest('a, code, pre')) nodes.push(walk.currentNode);
    for (const node of nodes) {
      const text = node.nodeValue;
      const low = text.toLowerCase();
      const frag = document.createDocumentFragment();
      let at = 0;
      for (let i = low.indexOf('@'); i >= 0; i = low.indexOf('@', i + 1)) {
        if (i < at || (i && !/[\s(\[]/.test(text[i - 1]))) continue;
        const k = lower.findIndex((n) => low.startsWith(n, i) && !/[\p{L}\p{N}_]/u.test(text[i + n.length] || ''));
        if (k < 0) continue;
        frag.append(text.slice(at, i));
        const span = document.createElement('span');
        span.className = 'mention';
        span.textContent = text.slice(i, i + lower[k].length);
        frag.append(span);
        at = i + lower[k].length;
      }
      if (!at) continue;
      frag.append(text.slice(at));
      node.replaceWith(frag);
    }
  }
  // Typing @: the people here (and everyone) to pick from, above the box
  function paintMention() {
    const dlg = current.dlg;
    const ta = $('textarea', dlg);
    const box = $('.g-mention', dlg);
    const upto = ta.value.slice(0, ta.selectionStart ?? ta.value.length);
    const m = /(^|\s)@([^\s@]{0,30})$/.exec(upto);
    if (!m) { box.hidden = true; return; }
    const q = m[2].toLowerCase();
    const list = [...Groups.members(current.gid).map((p) => p.info.name), 'everyone'].filter((n) => n.toLowerCase().startsWith(q) || n.toLowerCase().includes(' ' + q));
    if (!list.length) { box.hidden = true; return; }
    box.replaceChildren(...list.slice(0, 8).map((n) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.dataset.mention = n;
      b.textContent = '@' + n;
      if (n === 'everyone') b.title = t('Everyone in this room');
      return b;
    }));
    box.hidden = false;
  }
  function pickMention(name) {
    const ta = $('textarea', current.dlg);
    const pos = ta.selectionStart ?? ta.value.length;
    const upto = ta.value.slice(0, pos);
    const start = upto.lastIndexOf('@');
    if (start < 0) return;
    const ins = '@' + name + ' ';
    ta.value = ta.value.slice(0, start) + ins + ta.value.slice(pos);
    const at = start + ins.length;
    ta.setSelectionRange(at, at);
    $('.g-mention', current.dlg).hidden = true;
    ta.focus();
    paintSend();
  }
  // A group call going on in this room (gcall.js): Join
  function paintCallBar() {
    if (!current) return;
    const bar = $('.g-callbar', current.dlg);
    const info = window.GroupCalls?.info(current.gid);
    bar.hidden = !info || info.joined;
    if (bar.hidden) return;
    $('span', bar).textContent = t('A group call is on: {names}', { names: info.names.join(', ') || '…' });
    $('button', bar).textContent = t('Join');
  }
  window.Group = {
    open,
    callBar: () => paintCallBar(),
    refresh: () => render(true),
    showing: (gid) => !!current && current.gid === gid && current.dlg.open && document.visibilityState === 'visible',
  };
})();
