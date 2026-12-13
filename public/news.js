// OmniBeam: "What's new" (2026-12-11, items 2026-12-13). A small card with the newest features, shown once after an update to people
// who used OmniBeam before (app.js decides when: NEWS_ID, NEWS_KEY), and from the ⋯ menu at any time.
// "Show me how" opens How to Use searched for that feature. Uses app.js's helpers ($, t, wsSend, NEWS_KEY…) directly.
'use strict';
(function () {
  // The newest first. `how` is the name of its tip in How to Use (parts/info.html), searched for there in the page's language
  const ITEMS = [
    { text: "Send a PDF for signature: they sign it on the link page and you get it back.", how: "Sign by link:" },
    { text: "Ask questions about a PDF or document, with private AI on your device.", how: "Ask a file:" },
    { text: "Turn a video or voice recording into subtitles, on your device.", how: "Make subtitles:" },
    { text: "Find a received photo by describing it.", how: "Find a photo by describing it:" },
    { text: "Record a video message with your face and send it as a link.", how: "Video message:" },
    { text: "Turn a folder into a live mini website with one link.", how: "Website from a folder:" },
    { text: "Print from your phone on the computer's printer.", how: "Print from the phone:" },
    { text: "Find your lost phone: its last place on a map and a message on its screen.", how: "Find my phone:" },
  ];
  let card = null;

  function seen() {
    try { localStorage.setItem(NEWS_KEY, NEWS_ID); } catch {}
  }
  function close() {
    seen();
    card?.remove();
    card = null;
  }
  // auto: shown by itself after an update. It waits while a window is open (Accept, a lock, a chat…), up to a minute.
  function show(auto, tries = 0) {
    if (card) return;
    if (auto && (document.querySelector('dialog[open]') || document.hidden || !$('#menu').hidden)) {
      if (tries < 12) setTimeout(() => show(auto, tries + 1), 5000);
      return;
    }
    card = document.createElement('section');
    card.className = 'news-card';
    card.id = 'news-card';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-labelledby', 'news-title');
    card.innerHTML = '<div class="news-head"><h2 id="news-title"></h2><button type="button" class="news-x"><span aria-hidden="true">×</span></button></div><ul class="news-list"></ul><div class="news-actions"><button type="button" class="btn news-ok"></button></div>';
    $('#news-title', card).textContent = t("What's new");
    $('.news-x', card).setAttribute('aria-label', t('Close'));
    $('.news-ok', card).textContent = t('Got it');
    const list = $('.news-list', card);
    for (const it of ITEMS) {
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = t(it.text);
      li.appendChild(span);
      if (it.how) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'news-how';
        b.textContent = t('Show me how');
        b.onclick = () => { close(); Find.openHow(t(it.how)); };
        li.appendChild(b);
      } else {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'news-how';
        b.textContent = t('Try it');
        b.onclick = (e) => { e.stopPropagation(); close(); setMenu(true); $('#menu-find')?.focus(); };
        li.appendChild(b);
      }
      list.appendChild(li);
    }
    $('.news-x', card).onclick = close;
    $('.news-ok', card).onclick = close;
    card.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
    document.body.appendChild(card);
    wsSend({ type: 'stat', kind: 'news' });
    // Shown is enough: it doesn't come back by itself, whether or not it is closed
    seen();
    if (!auto) $('.news-ok', card).focus();
  }

  window.News = { show, close, items: ITEMS };
})();
