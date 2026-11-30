// OmniBeam: more for the chat with one device (2026-11-30), loaded by app.js together with chat.js:
//   - Calendar event (⋮ → Send an event): a title, a day, a start and end time (or all day) and a place. It goes as an
//     ordinary message ("📅 title", "🕒 2026-12-05 18:00–20:00 (UTC+03:00)", "📍 place"), so older versions,
//     notifications and the TV show it as text. OmniBeam shows it as a card, in the reader's own time zone, with
//     Add to calendar (an .ics file: the iPhone, Android and computers open it in their calendar) and Google Calendar.
//   - Remind me (a message's menu): in 20 minutes, 1 hour, 3 hours, this evening, tomorrow morning or at a time
//     picked. Reminders (app.js) shows it then, with the message, and opens the chat at it.
// It uses app.js's helpers ($, t, toast, escapeHtml, Reminders…) directly.
'use strict';
(function () {
  const STYLE = `
.bubble.event { width: min(300px, 100%); }
.ev-head { display: flex; gap: 10px; align-items: center; margin: 2px 0 6px; }
.ev-cal { flex: none; width: 44px; border-radius: 10px; overflow: hidden; text-align: center; background: #fff; color: #222; box-shadow: 0 1px 3px rgba(0,0,0,.25); line-height: 1.1; }
.ev-cal small { display: block; background: #e74c3c; color: #fff; font-size: 10.5px; font-weight: 700; padding: 2px 0; text-transform: uppercase; }
.ev-cal b { display: block; font-size: 19px; padding: 3px 0 4px; }
.ev-info { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ev-info b { overflow-wrap: anywhere; }
.ev-info small { opacity: .85; overflow-wrap: anywhere; }
.bubble.event .chat-acts { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 6px; }
.bubble.out.event .btn { background: rgba(255,255,255,.22); color: inherit; }
.chat-event-dlg .ev-form { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; align-items: center; margin: 10px 0; }
.chat-event-dlg .ev-form input { width: 100%; min-width: 0; padding: 8px 12px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; }
.chat-event-dlg .ev-form input[type=checkbox] { width: auto; }
.chat-event-dlg .ev-msg { color: var(--danger, #c0392b); min-height: 1.2em; margin: 0; }
.chat-remind-dlg input[type=datetime-local] { width: 100%; padding: 9px 12px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; margin: 4px 0 8px; }
.chat-meta .msg-remind { margin-inline-end: 3px; }
`;
  let styled = false;
  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const pad = (n) => String(n).padStart(2, '0');
  const lang = () => document.documentElement.lang || [];
  const dayStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // This device's offset from UTC now, as "+03:00"
  function offsetOf(d) {
    const m = -d.getTimezoneOffset();
    return (m < 0 ? '-' : '+') + pad(Math.floor(Math.abs(m) / 60)) + ':' + pad(Math.abs(m) % 60);
  }

  // ---- Calendar event ----
  // { title, day: 'YYYY-MM-DD', start?: Date, end?: Date, place }
  const WHEN_RE = /^🕒 (\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2})(?:–(\d{2}):(\d{2}))? \(UTC([+-])(\d{2}):(\d{2})\))?$/;
  function eventOf(text) {
    if (typeof text !== 'string' || !text.startsWith('📅 ') || text.length > 800) return null;
    const lines = text.split('\n');
    const title = lines[0].slice(3).trim();
    const w = WHEN_RE.exec(lines[1] || '');
    if (!title || !w) return null;
    let place = '';
    for (const l of lines.slice(2)) {
      if (l.startsWith('📍 ') && !place) place = l.slice(3).trim();
      else return null;
    }
    const [, y, mo, d, h1, m1, h2, m2, sign, oh, om] = w;
    const ev = { title, day: `${y}-${mo}-${d}`, place };
    if (h1) {
      const off = (sign === '-' ? -1 : 1) * (Number(oh) * 60 + Number(om));
      const at = (h, m) => new Date(Date.UTC(+y, +mo - 1, +d, +h, +m) - off * 60000);
      ev.start = at(h1, m1);
      if (h2) {
        ev.end = at(h2, m2);
        if (ev.end <= ev.start) ev.end = new Date(ev.end.getTime() + 86400000); // ends after midnight
      }
      if (isNaN(ev.start)) return null;
    }
    return ev;
  }
  function eventText({ title, day, start, end, place }) {
    let when = '🕒 ' + day;
    if (start) when += ` ${hm(start)}${end ? '–' + hm(end) : ''} (UTC${offsetOf(start)})`;
    return ['📅 ' + title.replace(/\s+/g, ' ').trim().slice(0, 120), when, ...(place ? ['📍 ' + place.replace(/\s+/g, ' ').trim().slice(0, 200)] : [])].join('\n');
  }
  const icsDate = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const icsDay = (s) => s.replace(/-/g, '');
  function nextDay(day) {
    const [y, m, d] = day.split('-').map(Number);
    return dayStr(new Date(y, m - 1, d + 1));
  }
  const icsEsc = (x) => String(x).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  function icsOf(ev) {
    const end = ev.start ? ev.end || new Date(ev.start.getTime() + 3600000) : null;
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//OmniBeam//Chat event//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
      `UID:${randomHex(12)}@omnibeam.site`, `DTSTAMP:${icsDate(new Date())}`,
      ...(ev.start ? [`DTSTART:${icsDate(ev.start)}`, `DTEND:${icsDate(end)}`] : [`DTSTART;VALUE=DATE:${icsDay(ev.day)}`, `DTEND;VALUE=DATE:${icsDay(nextDay(ev.day))}`]),
      `SUMMARY:${icsEsc(ev.title)}`, ...(ev.place ? [`LOCATION:${icsEsc(ev.place)}`] : []), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
  }
  function googleUrl(ev) {
    const dates = ev.start ? `${icsDate(ev.start)}/${icsDate(ev.end || new Date(ev.start.getTime() + 3600000))}` : `${icsDay(ev.day)}/${icsDay(nextDay(ev.day))}`;
    const q = new URLSearchParams({ action: 'TEMPLATE', text: ev.title, dates, ...(ev.place ? { location: ev.place } : {}), details: t('Sent with OmniBeam') });
    return 'https://calendar.google.com/calendar/render?' + q.toString();
  }
  function saveIcs(ev) {
    const url = URL.createObjectURL(new Blob([icsOf(ev)], { type: 'text/calendar' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ev.title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'event'}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  // When, in the reader's time zone and language
  function whenLabel(ev) {
    const dayOf = (d) => d.toLocaleDateString(lang(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    const tm = (d) => d.toLocaleTimeString(lang(), { hour: '2-digit', minute: '2-digit' });
    if (!ev.start) {
      const [y, m, d] = ev.day.split('-').map(Number);
      return dayOf(new Date(y, m - 1, d)) + ' · ' + t('All day');
    }
    let s = dayOf(ev.start) + ' · ' + tm(ev.start);
    if (ev.end) s += ' – ' + (dayStr(ev.end) === dayStr(ev.start) ? tm(ev.end) : dayOf(ev.end) + ' ' + tm(ev.end));
    return s;
  }
  function eventCard(el, ev) {
    addStyle();
    const first = ev.start || (() => { const [y, m, d] = ev.day.split('-').map(Number); return new Date(y, m - 1, d); })();
    const head = document.createElement('div');
    head.className = 'ev-head';
    head.innerHTML = '<span class="ev-cal" aria-hidden="true"><small></small><b></b></span><div class="ev-info"><b class="ev-title"></b><small class="ev-when"></small><small class="ev-place" hidden></small></div>';
    $('.ev-cal small', head).textContent = first.toLocaleDateString(lang(), { month: 'short' });
    $('.ev-cal b', head).textContent = String(first.getDate());
    $('.ev-title', head).textContent = ev.title;
    $('.ev-when', head).textContent = '🕒 ' + whenLabel(ev);
    if (ev.place) { $('.ev-place', head).hidden = false; $('.ev-place', head).textContent = '📍 ' + ev.place; }
    el.appendChild(head);
    const acts = document.createElement('div');
    acts.className = 'chat-acts';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn small';
    add.dataset.ev = 'ics';
    add.textContent = t('Add to calendar');
    add.onclick = (e) => { e.stopPropagation(); saveIcs(ev); };
    const g = document.createElement('a');
    g.className = 'link-btn';
    g.href = googleUrl(ev);
    g.target = '_blank';
    g.rel = 'noopener noreferrer';
    g.textContent = t('Google Calendar');
    g.onclick = (e) => e.stopPropagation();
    acts.append(add, g);
    el.appendChild(acts);
  }
  function composeEvent(send) {
    addStyle();
    let dlg = document.getElementById('dlg-chat-event');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-event';
      dlg.className = 'chat-event-dlg';
      dlg.setAttribute('aria-labelledby', 'chat-event-title');
      dlg.innerHTML = '<h3 id="chat-event-title"></h3>'
        + '<div class="ev-form"><label for="ev-title"></label><input id="ev-title" maxlength="120" autocomplete="off">'
        + '<label for="ev-day"></label><input id="ev-day" type="date">'
        + '<span></span><label class="ev-allday"><input id="ev-all" type="checkbox"> <span></span></label>'
        + '<label for="ev-start" class="ev-t"></label><input id="ev-start" type="time" class="ev-t">'
        + '<label for="ev-end" class="ev-t"></label><input id="ev-end" type="time" class="ev-t">'
        + '<label for="ev-place"></label><input id="ev-place" maxlength="200" autocomplete="off"></div>'
        + '<p class="small ev-msg" role="alert"></p>'
        + '<div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Send an event');
    $('[for=ev-title]', dlg).textContent = t('What');
    $('#ev-title', dlg).placeholder = t('Dinner, meeting, birthday…');
    $('[for=ev-day]', dlg).textContent = t('Day');
    $('.ev-allday span', dlg).textContent = t('All day');
    $('[for=ev-start]', dlg).textContent = t('Starts');
    $('[for=ev-end]', dlg).textContent = t('Ends (optional)');
    $('[for=ev-place]', dlg).textContent = t('Where (optional)');
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=yes]', dlg).textContent = t('Send');
    $('.ev-msg', dlg).textContent = '';
    // Tomorrow at the next whole hour by default
    const now = new Date();
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, Math.min(23, now.getHours() + 1));
    $('#ev-title', dlg).value = '';
    $('#ev-place', dlg).value = '';
    $('#ev-day', dlg).value = dayStr(d);
    $('#ev-start', dlg).value = hm(d);
    $('#ev-end', dlg).value = '';
    $('#ev-all', dlg).checked = false;
    const paint = () => { for (const x of dlg.querySelectorAll('.ev-t')) x.hidden = $('#ev-all', dlg).checked; };
    $('#ev-all', dlg).onchange = paint;
    paint();
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'no') return dlg.close();
      if (act !== 'yes') return;
      const title = $('#ev-title', dlg).value.trim();
      const day = $('#ev-day', dlg).value;
      const all = $('#ev-all', dlg).checked;
      const st = $('#ev-start', dlg).value, en = $('#ev-end', dlg).value;
      const msg = (s) => { $('.ev-msg', dlg).textContent = s; };
      if (!title) return msg(t('Write what it is.'));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return msg(t('Choose the day.'));
      const ev = { title, day, place: $('#ev-place', dlg).value.trim() };
      if (!all) {
        if (!/^\d{2}:\d{2}$/.test(st)) return msg(t('Choose when it starts, or tick All day.'));
        const [y, m, dd] = day.split('-').map(Number);
        ev.start = new Date(y, m - 1, dd, ...st.split(':').map(Number));
        if (/^\d{2}:\d{2}$/.test(en)) ev.end = new Date(y, m - 1, dd, ...en.split(':').map(Number));
      }
      dlg.close();
      send(eventText(ev));
    };
    dlg.showModal();
    $('#ev-title', dlg).focus();
  }

  // ---- Remind me ----
  // pick(at): the time chosen (ms), or 0 to cancel the reminder already set (had: its time)
  function pickRemind(had, pick) {
    addStyle();
    let dlg = document.getElementById('dlg-chat-remind');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-remind';
      dlg.className = 'chat-remind-dlg';
      dlg.setAttribute('aria-labelledby', 'chat-remind-title');
      dlg.innerHTML = '<h3 id="chat-remind-title"></h3><p class="muted small rm-had" hidden></p><div class="chat-pick-list"></div>'
        + '<label for="rm-at" class="small"></label><input id="rm-at" type="datetime-local">'
        + '<p class="muted small rm-note"></p>'
        + '<div class="row"><button type="button" class="btn ghost danger" data-act="off" hidden></button><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="set"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Remind me');
    const had_ = $('.rm-had', dlg);
    had_.hidden = !had;
    if (had) had_.textContent = t('Reminder set for {time}', { time: new Date(had).toLocaleString(lang(), { weekday: 'short', hour: '2-digit', minute: '2-digit' }) });
    $('[for=rm-at]', dlg).textContent = t('Or pick a day and time');
    $('.rm-note', dlg).textContent = t('It shows while OmniBeam is open on this device, or as soon as you open it.');
    $('[data-act=off]', dlg).textContent = t('Cancel reminder');
    $('[data-act=off]', dlg).hidden = !had;
    $('[data-act=no]', dlg).textContent = t('Close');
    $('[data-act=set]', dlg).textContent = t('Set');
    const now = new Date();
    const at = (h, m = 0, plusDays = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + plusDays, h, m).getTime();
    const choices = [[t('In 20 minutes'), Date.now() + 20 * 60000], [t('In 1 hour'), Date.now() + 3600000], [t('In 3 hours'), Date.now() + 3 * 3600000]];
    if (now.getHours() < 17 || (now.getHours() === 17 && now.getMinutes() < 30)) choices.push([t('This evening (18:00)'), at(18)]);
    choices.push([t('Tomorrow morning (09:00)'), at(9, 0, 1)]);
    const list = $('.chat-pick-list', dlg);
    list.innerHTML = '';
    for (const [label, when] of choices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.at = String(when);
      b.textContent = '⏰ ' + label;
      list.appendChild(b);
    }
    const inp = $('#rm-at', dlg);
    const later = new Date(Date.now() + 2 * 3600000);
    inp.value = `${dayStr(later)}T${hm(later)}`;
    inp.min = `${dayStr(now)}T${hm(now)}`;
    dlg.onclick = (e) => {
      const b = e.target.closest('[data-at], [data-act]');
      if (!b) return;
      if (b.dataset.at) { dlg.close(); return pick(Number(b.dataset.at)); }
      const act = b.dataset.act;
      if (act === 'no') dlg.close();
      else if (act === 'off') { dlg.close(); pick(0); }
      else if (act === 'set') {
        const when = new Date(inp.value).getTime();
        if (!when || when < Date.now() + 30000) return toast(t('Pick a time later than now'));
        dlg.close();
        pick(when);
      }
    };
    dlg.showModal();
  }

  window.ChatMore = { eventOf, eventText, eventCard, composeEvent, icsOf, googleUrl, pickRemind, style: addStyle };
})();
