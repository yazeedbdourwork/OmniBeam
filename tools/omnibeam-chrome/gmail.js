// OmniBeam in Gmail (2026-12-16 b): an "OmniBeam link" button in each email being written. It opens OmniBeam's
// Share by link window in a small window; pick a file of any size up to the link limit, it is encrypted on this
// computer and uploaded, and the link goes into the email where the cursor was. Gmail itself never gets the file.
'use strict';
(function () {
  const msg = (key) => chrome.i18n.getMessage(key) || key;
  const BODY = 'div[contenteditable="true"][g_editable="true"], div[contenteditable="true"][role="textbox"][aria-multiline="true"]';
  let target = null;   // the email body the button was pressed in
  let saved = null;    // where the cursor was in it
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const size = (b) => { const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return (i ? b.toFixed(b < 10 ? 1 : 0) : b) + ' ' + u[i]; };

  function button(body) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'omnibeam-gm';
    b.title = msg('gmailTip');
    b.setAttribute('aria-label', msg('gmailBtn'));
    b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="currentColor" d="M10.6 13.4a1 1 0 0 1 0-1.4l3-3a3 3 0 1 1 4.2 4.2l-2.3 2.3a1 1 0 1 1-1.4-1.4l2.3-2.3a1 1 0 0 0-1.4-1.4l-3 3a1 1 0 0 1-1.4 0zm2.8-2.8a1 1 0 0 1 0 1.4l-3 3a3 3 0 1 1-4.2-4.2l2.3-2.3a1 1 0 0 1 1.4 1.4L7.6 11.2a1 1 0 0 0 1.4 1.4l3-3a1 1 0 0 1 1.4 0z"/></svg><span></span>';
    b.querySelector('span').textContent = msg('gmailBtn');
    // Keep the cursor where it was in the email
    b.addEventListener('mousedown', (e) => e.preventDefault());
    b.addEventListener('click', () => {
      target = body;
      const sel = window.getSelection();
      saved = sel.rangeCount && body.contains(sel.getRangeAt(0).startContainer) ? sel.getRangeAt(0).cloneRange() : null;
      b.disabled = true;
      chrome.runtime.sendMessage({ cmd: 'gmailLink' }).catch(() => {}).finally(() => { setTimeout(() => { b.disabled = false; }, 1500); });
    });
    return b;
  }
  // The attach button's row in the compose window, or just above the text when it can't be found
  function place(body) {
    if (body.dataset.omnibeam) return;
    body.dataset.omnibeam = '1';
    let box = body;
    let files = null;
    for (let i = 0; i < 14 && box && !files; i++) { box = box.parentElement; files = box?.querySelector('[command="Files"]'); }
    const b = button(body);
    const cell = files?.closest('td');
    if (cell && cell.parentElement) {
      const td = document.createElement('td');
      td.className = 'omnibeam-gm-td';
      td.appendChild(b);
      cell.after(td);
    } else {
      b.classList.add('omnibeam-gm-bar');
      body.before(b);
    }
  }
  const scan = () => { for (const body of document.querySelectorAll(BODY)) place(body); };
  let queued = false;
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    setTimeout(() => { queued = false; scan(); }, 400);
  }).observe(document.body, { childList: true, subtree: true });
  scan();

  chrome.runtime.onMessage.addListener((m) => {
    if (m.cmd !== 'insertLink' || !m.link) return;
    const body = target && document.contains(target) ? target : document.querySelector(BODY);
    if (!body) return;
    const l = m.link;
    const until = l.expires ? new Date(l.expires).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const text = `${l.names}${l.size ? ' (' + size(l.size) + ')' : ''}`;
    const html = `<div>📎 <a href="${esc(l.url)}">${esc(text)}</a>${until ? ' · ' + esc(msg('gmailUntil').replace('{date}', until)) : ''}</div><div><br></div>`;
    body.focus();
    const sel = window.getSelection();
    sel.removeAllRanges();
    if (saved && body.contains(saved.startContainer)) sel.addRange(saved);
    else { const r = document.createRange(); r.selectNodeContents(body); r.collapse(false); sel.addRange(r); }
    if (!document.execCommand('insertHTML', false, html)) body.insertAdjacentHTML('beforeend', html);
    body.dispatchEvent(new Event('input', { bubbles: true }));
    target = saved = null;
  });
})();
