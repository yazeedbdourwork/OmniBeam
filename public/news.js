// OmniBeam: "What's new" (2026-12-11, items 2027-01-02). A small card with the newest features, shown once after an update to people
// who used OmniBeam before (app.js decides when: NEWS_ID, NEWS_KEY), and from the ⋯ menu at any time.
// "Show me how" opens How to Use searched for that feature. Uses app.js's helpers ($, t, wsSend, NEWS_KEY…) directly.
'use strict';
(function () {
  // The newest first. `how` is the name of its tip in How to Use (parts/info.html), searched for there in the page's language
  const ITEMS = [
    { text: "Live Photos play, photos keep the day they were taken, what arrives can go straight to the clipboard, a drop bubble and right-click sending on every computer, and your phone's recent calls on the computer.", how: "Live Photos:" },
    { text: "Make a sign-up or RSVP form people fill in from a link, play a live quiz with a room full of phones, and three new tools: certificates, badges and labels from a list, a YouTube thumbnail maker and invitation cards.", how: "Sign-up or RSVP form:" },
    { text: "Seven new tools: a meme maker, a signature maker, images from a PDF, photo info (and removing it), a barcode maker, a voice recorder and a word counter.", how: "Meme maker:" },
    { text: "Play tic-tac-toe, four in a row or draw and guess in a chat, send reactions and raise your hand in group calls, make a mind map on the whiteboard, and two new tools: CV maker and Password maker.", how: "Games in a chat:" },
    { text: "Six more tools: a video converter (MOV to MP4), an invoice maker, favicon and app icons, a colour picker, the speed and pitch of a song, and PDF to Markdown. Links now take up to 2 GB.", how: "Video converter:" },
    { text: "Six new tools: make a sound or video louder, text or a logo on a video, sound to video, crop a PDF, CSV and Excel, and adjust a photo. Remove the background can blur it now, and Resize pictures has exact sizes for posts and Status.", how: "Make it louder:" },
    { text: "Blur your background in video calls, voice effects, a barcode scanner, a teleprompter, LocalSend in the computer apps, and three new tools: join sounds, change sound format and mark up a picture.", how: "Background in video calls:" },
    { text: "Four new tools: iPhone photos (HEIC) to JPG, a file hash checker, My IP and WebRTC test, and one-tap text clean-up.", how: "Photo, hash, IP and text tools:" },
    { text: "Delete for everyone in chats, and photos and files in group chats, with catch-up for devices that were away.", how: "Delete for everyone:" },
    { text: "Calls: share your screen, keep talking in a small window, Recent calls, and call links anyone can open.", how: "Recent calls and call links:" },
    { text: "Private vault, team room manager, received files by date or type, and six new tools: MP3, ringtones, karaoke, reverse video, music on videos and PDF to Word.", how: "Private vault:" },
    { text: "Change the files of a link you already sent, see who downloaded it, pause it or change its PIN.", how: "Manage a link:" },
    { text: "Save the photos and videos of a link straight to Photos on iPhone.", how: "Save to Photos from a link:" },
    { text: "Event albums: a slideshow for the TV, a video of the album, hearts, and approving photos first.", how: "Album slideshow and video:" },
    { text: "Go to the next or previous file in Preview with the arrows or a swipe.", how: "Next and previous in Preview:" },
    { text: "iPhone photos (HEIC) now open and edit on any computer or phone.", how: "iPhone photos everywhere:" },
    { text: "Drop or paste files onto any File tool.", how: "Drop files on a tool:" },
    { text: "Use what one tool made in another tool, or share it by link or as one ZIP.", how: "One tool after another:" },
    { text: "Edit any photo, PDF, video or song you got with File tools, from Preview.", how: "Edit from Preview:" },
    { text: "Edit a PDF: change words, add text, pictures and white boxes.", how: "Edit a PDF:" },
    { text: "Turn any voice message into text, on your device.", how: "Voice messages as text:" },
    { text: "Write subtitles onto a video for Status and Reels.", how: "Subtitles on the video:" },
    { text: "Turn the tables in a PDF into an Excel file.", how: "PDF table to Excel:" },
    { text: "Bring colour to black-and-white photos.", how: "Colour old photos:" },
    { text: "Cut a photo into an Instagram grid or carousel.", how: "Instagram grid:" },
    { text: "Turn a logo or drawing into a sharp SVG.", how: "Picture to SVG:" },
    { text: "Cut the pauses out of a video or recording.", how: "Remove silences:" },
    { text: "Magic eraser: rub people or things out of a photo.", how: "Magic eraser:" },
    { text: "Make WhatsApp stickers from your photos.", how: "Sticker maker:" },
    { text: "Meeting notes: a summary and the to-dos from a recording.", how: "Meeting notes:" },
    { text: "Compare two versions of a file and see what changed.", how: "Compare two files:" },
    { text: "Save a business card as a contact from a photo.", how: "Business card to contact:" },
    { text: "Turn photos into a cartoon, a comic or a pencil sketch.", how: "Photo to cartoon:" },
    { text: "Put screenshots in a phone or laptop frame.", how: "Screenshot in a frame:" },
    { text: "See PowerPoint slides before you download them.", how: "PowerPoint previews:" },
    { text: "Pick the same files again to finish a link upload that stopped.", how: "Continue a stopped link upload:" },
    { text: "Check a file on a share link for viruses, by its fingerprint only.", how: "Virus check on a link:" },
    { text: "Take a selfie in an event album to see only the photos you are in.", how: "Find me in an event album:" },
    { text: "See where your photos were taken, on a map.", how: "Photos on a map:" },
    { text: "Links with songs play them all, with covers, next and shuffle.", how: "Play all songs on a link:" },
    { text: "Preview camera RAW photos and 3D models.", how: "Preview camera RAW photos:" },
    { text: "Folder websites now show a preview of every file, with a search box and one ZIP of everything.", how: "Website from a folder:" },
    { text: "Crop a video to tall 9:16 or square for Status, Reels and TikTok.", how: "Crop a video:" },
    { text: "Send a big file from Gmail as an OmniBeam link, with the Chrome extension.", how: "OmniBeam link in Gmail:" },
    { text: "Send a short text to a device nearby by sound, with no internet.", how: "Send text by sound:" },
    { text: "Share a file from a terminal with one curl command.", how: "Share from a terminal:" },
    { text: "Make a photo smaller than 50 KB, or exactly 600 × 600 pixels, for forms.", how: "Photo to an exact size:" },
    { text: "Black out ID numbers and addresses in a PDF or a photo before you send it.", how: "Black out private parts:" },
    { text: "Put a password on a PDF, or take one off.", how: "Lock or unlock a PDF:" },
    { text: "Join screenshots into one long picture.", how: "Long screenshot:" },
    { text: "Move your contacts between iPhone and Android, without duplicates.", how: "Move contacts:" },
    { text: "Read an exported WhatsApp chat with its photos and voice messages.", how: "WhatsApp chat viewer:" },
    { text: "Send a password or a secret as a link that can be read only once.", how: "Secret note:" },
    { text: "Copy the front and back of an ID card onto one page, ready to print.", how: "ID card copy:" },
    { text: "Sending a folder again only sends the files that are new.", how: "Skip files you already have:" },
    { text: "Open RAR, 7z and TAR files and take out what is inside.", how: "Open RAR, 7z and TAR files:" },
    { text: "Cut a long video into parts for WhatsApp Status or Stories in one tap.", how: "Split a video for Status:" },
    { text: "Find duplicate and blurry photos and keep the best one of each.", how: "Find duplicate photos:" },
    { text: "Make a passport or ID photo, with a sheet of copies to print.", how: "Passport photo:" },
    { text: "Read EPUB e-books in Preview, on link pages and on your TV.", how: "Read e-books:" },
    { text: "Make a link only one person can open, with a code sent to their email.", how: "Only one person can open it:" },
    { text: "Show photos and videos on your TV from Chrome.", how: "Show on TV:" },
    { text: "Photos and videos you send no longer give away where they were taken.", how: "Photo location:" },
    { text: "Play videos and songs from your computer on your phone, without copying them.", how: "Play from a shared folder:" },
    { text: "Blur faces and number plates in a photo with one tap.", how: "Blur faces and number plates:" },
    { text: "Make small or blurry photos sharper and bigger with AI on your device.", how: "Sharpen and enlarge a photo:" },
    { text: "Clean the background noise out of a recording or a video.", how: "Clean up the sound:" },
    { text: "Send text or a small file with no internet at all, by QR codes.", how: "Send with no internet:" },
    { text: "Take a photo with another phone's camera, from your phone or computer.", how: "Take a photo with another phone:" },
    { text: "Get your own permanent link, like omnibeam.site/@yourname.", how: "My permanent link:" },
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
