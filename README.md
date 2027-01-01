# OmniBeam

**Send files, photos and text from any device to any device, right in the browser.**
iPhone, Android, Windows, Mac, Linux and Chromebook. Encrypted end to end, free, no app and no sign-up.
A free, open-source **AirDrop alternative for every platform**, and a modern alternative to Snapdrop, PairDrop, LocalSend and WeTransfer.
Also: share links for people who are offline, chat and calls, your phone as a webcam, mouse or remote, and 60+ private PDF, photo and video tools that run on your device. In 20 languages.

**👉 Use it now: [omnibeam.site](https://omnibeam.site)** (nothing to install)

[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue)](LICENSE)
[![Website](https://img.shields.io/badge/web-omnibeam.site-7b61ff)](https://omnibeam.site)
[![npm](https://img.shields.io/npm/v/omnibeam?label=npx%20omnibeam)](https://www.npmjs.com/package/omnibeam)
[![Chrome Web Store](https://img.shields.io/badge/Chrome-extension-4285F4?logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/dgcknmaoidknhocfgdoglmmpophmilki)
[![Firefox add-on](https://img.shields.io/badge/Firefox-add--on-FF7139?logo=firefoxbrowser&logoColor=white)](https://addons.mozilla.org/en-US/firefox/addon/omnibeam-send-to-your-devices/)
[![Microsoft Store](https://img.shields.io/badge/Windows-Microsoft%20Store-0078D4)](https://apps.microsoft.com/detail/9PLR2PMX3SQZ)
[![20 languages](https://img.shields.io/badge/languages-20-success)](#languages)

<p align="center">
  <a href="https://omnibeam.site"><img src="docs/demo.gif" alt="OmniBeam sending three photos from a laptop to an iPhone in the browser: tap the device, the iPhone accepts, and the photos arrive in full quality" width="800"></a>
</p>

If OmniBeam saves you a cable or an email to yourself, **a ⭐ star on GitHub** helps other people find it.

### What you can do with it

| You want to… | With OmniBeam |
|---|---|
| Send photos from an **iPhone to a Windows PC** (AirDrop for Windows) | Open omnibeam.site on both and tap the PC. Full quality; HEIC can be saved as JPG |
| Move files between **Android and iPhone or Mac** | The same page on both devices, no app to install |
| Send a **large file** to someone who isn't online | Share by link: encrypted in the browser, kept up to 7 days (30 optional) |
| Collect photos from guests at a **wedding or party** | Event photo album with one QR code |
| Use your **phone as a webcam** for OBS, Zoom or Teams | Phone as webcam/mic over encrypted WebRTC |
| Send from a **terminal** | `npx omnibeam send file.zip` |
| Convert a **PDF to Word**, make a **passport photo** or a **ringtone**, nothing uploaded | 60+ free [File tools](https://omnibeam.site/file-tools) in the browser |
| Use your **phone as a mouse, keyboard or remote** for the PC | Phone and computer together |
| **Self-host** your own copy | `node server.js`, nothing to `npm install` ([how](#run-it-locally)) |

### Compared with similar tools

| | OmniBeam | AirDrop | Snapdrop | PairDrop | LocalSend | WeTransfer |
|---|---|---|---|---|---|---|
| iPhone, Android, Windows, Mac and Linux | ✅ | Apple only | ✅ | ✅ | ✅ | ✅ |
| Nothing to install | ✅ | built in | ✅ | ✅ | ❌ app | ✅ |
| Devices on different networks | ✅ | ❌ | ❌ | ✅ | ❌ | ✅ |
| Share by link when the other device is off | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ |
| Encrypted end to end | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |
| Chat, TV mode, photo album, phone webcam | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Calls, group chat and call links | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| 60+ free PDF, photo and video tools on the device | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Use the phone from the computer (notifications, mouse, webcam) | ✅ | Apple only | ❌ | ❌ | ❌ | ❌ |
| Open source | ✅ GPL-3.0 | ❌ | ✅ | ✅ | ✅ | ❌ |

Longer comparisons: [vs AirDrop](https://omnibeam.site/omnibeam-vs-airdrop) · [vs Snapdrop](https://omnibeam.site/omnibeam-vs-snapdrop) · [vs PairDrop](https://omnibeam.site/omnibeam-vs-pairdrop) · [vs LocalSend](https://omnibeam.site/omnibeam-vs-localsend) · [vs WeTransfer](https://omnibeam.site/omnibeam-vs-wetransfer) · [AirDrop for Windows](https://omnibeam.site/airdrop-for-windows)

---

## Contents

1. [What OmniBeam is](#what-omnibeam-is)
2. [How it works](#how-it-works)
3. [Features](#features)
4. [Languages](#languages)
5. [Pages and addresses](#pages-and-addresses)
6. [Apps, extensions and tools](#apps-extensions-and-tools)
7. [Privacy and security](#privacy-and-security)
8. [Project layout](#project-layout)
9. [Run it locally (self-host)](#run-it-locally)
10. [Deploy on cPanel](#deploy-on-cpanel)
11. [Environment variables](#environment-variables)
12. [Owner tools: stats, status and alerts](#owner-tools-stats-status-and-alerts)
13. [Tests](#tests)
14. [Credits](#credits)
15. [License](#license)

---

## What OmniBeam is

Most ways of moving a file between your own devices are slow or awkward: a cable that doesn't fit, an email to yourself with a size limit, or a cloud folder that has to upload everything first. OmniBeam sends files straight from one device to the other, so a photo from an iPhone lands on a Windows PC in seconds.

Because it runs in the browser, the same page works on every device. There is nothing to install and no account to create, so it also works on a friend's computer, a work laptop or a school Chromebook.

## How it works

1. **Open OmniBeam on both devices.** On the same Wi‑Fi they find each other automatically.
2. **On different networks, pair once.** Create a 6‑digit code or scan the QR code. Paired devices find each other from then on, on any network.
3. **Tap a device and choose files.** The other device accepts, and the files go straight across.

Under the hood, the browsers connect with **WebRTC** (peer to peer). The Node server only introduces the devices to each other (signaling over WebSocket, with an HTTP long‑poll fallback). When a direct connection can't be made (strict office network, VPN, symmetric NAT), traffic goes through a **TURN** server, and as a last resort through the OmniBeam server's own encrypted relay. In every case the data is encrypted end to end and nothing is stored.

## Features

Everything below runs in the browser on the free site. Most tools work on the device itself: files are not uploaded unless you choose a share link, a request link or an album.

### Sending
- Files of any type and size: photos and videos in full quality (including iPhone HEIC and 4K video), PDFs, Office documents, ZIPs and whole folders.
- No file size limit set by OmniBeam. In Chrome, Edge and Firefox large files are written straight to disk.
- Send many files at once, add more while a transfer is running, and see **every file in the list** with its own progress.
- Progress with percentage, speed, time left and the route used (direct Wi‑Fi, internet, or relay). **Pause and resume** a transfer.
- **Automatic resume**: if a connection drops mid‑transfer, it carries on where it stopped. A file-intact check (CRC) makes sure nothing changed on the way.
- **Paste to send** (Ctrl/⌘+V) on the main screen or in a chat, **drag and drop**, or **Send to everyone** at once.
- **Pick files** on Accept: untick the ones you don't want and only the rest is sent. **Bump two phones** together to pair them.
- **Original or Smaller photos** (2048 px) and **Smaller videos** (720p/480p, made with the browser's own encoder in seconds). HEIC can be saved as JPG.
- **Photo location removed** before sending by default (Settings → Privacy), so a photo doesn't tell where it was taken.
- **Skip files already in the save folder**, a **speed limit**, a **mobile data** warning, and the screen kept awake while sending.
- Every transfer must be accepted. Accept shows photo previews and **file type labels**; mark your own devices as **Always accept**.

### Chat with each device
- A **Messenger-style chat** with each paired device: ticks, typing, reactions, replies, edit, **delete for everyone**, forward, copy, pin, star, mentions and text styles.
- **Voice messages** (also turned into text on the device, with **voice effects**: deep, high, robot, echo, old radio), **video messages**, photos, files, links, location and contacts.
- **Search** one chat or **all chats**; **Media, files and links** in three tabs.
- **Drafts**, **mark as unread**, **nicknames**, **mute**, **archive**, **chat lock**, read-receipt privacy, quiet hours and **reminders**.
- **Send later**, **disappearing messages**, **view-once** photos, **auto-reply**, **saved replies** and a 24-hour **status** for your paired devices.
- **Translate** a message with the browser's own on-device translator (recent Chrome and Edge).
- A **photo editor** before sending: rotate, crop, draw, blur a face or a number.
- **Group chat** with several devices, files in groups, and catch-up for devices that were away.

### Calls
- **Voice and video calls** between devices, **group calls**, **call links** anyone can join, **screen sharing** in a call, **background blur** or your own background in video calls, a small floating call window, **Recent calls**, and a **walkie-talkie** button. Straight between the devices, encrypted, nothing recorded.
- **Ring a device** to find it (5 seconds, then Ring again).

### Connecting devices
- **Automatic discovery** on the same network (**Nearby** tag), and **Pair with a Nearby device** from its card.
- **Pair** with a 6‑digit code (pasted codes like "123 456" work), a share link or a QR code. Works on any network, and paired devices find each other from then on.
- **Safety code** to check a pairing really is your device. **Favorite devices** connect by themselves. **Trusted** devices with Auto‑accept.
- **Public rooms** (optional password) and **team rooms** with a fixed link for a family or office, with a **team room manager**.
- With the desktop app, devices also find each other on a **Wi‑Fi with no internet**.

### Share by link (when the other device isn't online)
- Files are encrypted in the browser and uploaded in parallel (up to 2 GB); the link is kept up to 7 days (30 optional), or 24 hours for links over 500 MB. **Uploads resume** after a dropped connection.
- **Whole folders** (download as one ZIP), **password or PIN**, **download limit**, **opens at a set time**, **one email address only** (6‑digit code), **view-only** links, **comments and Approve**, a **message and cover** on the link, and **your own brand**.
- **Live links** with no size limit while the sender stays online.
- **Manage a link** later: change its files, see the **download log**, pause it. Get an **email or notification when someone downloads**.
- The link page works like a file host: previews of photos, videos, PDFs, Word, PowerPoint, **RAW photos and 3D models**, **Play all**, next and previous (keys and swipe), **Save to Photos** on iPhone, ZIP of everything, fast parallel download, and a **virus check** before opening.
- **Upload from a terminal** with `curl` (`/up/`), and a **Gmail button** that turns a big attachment into a link (browser extension).
- **Secret notes** that open once (`/n/…`).

### Request files and your own @link
- **Request files**: a link (or a poster with its QR code, or a "Send me files" box for your website) that others use to upload files to you, with a message, previews and per-file progress. Uploads are sealed to your device's key.
- A **personal @link** page for receiving files from anyone.
- **Sign a PDF by link**: the other person signs in the browser, no account.

### Event photo album
- One QR code for a wedding, a party or a class (`/e/…`): guests add photos and videos with no app and see everyone's.
- The person who made it can print a poster, **approve** photos, stop new photos, delete, **keep it longer**, and **Save all**. Guests give **hearts**; the album plays as a **TV slideshow** or an **album video**.
- **Find me**: find every photo of yourself in the album from one selfie, on the device.
- Encrypted in the browser with the key after `#`; albums last 1 to 30 days.

### File tools (70+, all on the device, nothing uploaded)
Each tool takes dropped or pasted files, can pass its result to another tool, keeps a **Used lately** list, and can send the result straight to another device. The most used tools also have their own pages, for example [PDF to Word](https://omnibeam.site/pdf-to-word), [Video to MP3](https://omnibeam.site/video-to-mp3) and [Passport photo](https://omnibeam.site/passport-photo) ([all tools](https://omnibeam.site/file-tools)).

| Group | Tools |
|---|---|
| **PDF** | Merge PDFs, PDF pages (split, rotate, reorder, delete), **Edit a PDF**, Sign a PDF, **Signature maker** (drawn or typed, see-through PNG), Fill in a PDF form, Page numbers, Make a PDF smaller, Black out private parts, Lock or unlock a PDF, Photos to PDF, PDF to pictures, **Images from a PDF**, PDF to text, **PDF to Word**, **PDF table to Excel**, Text to PDF, Word and Excel to PDF, Scan to PDF (searchable), **Crop a PDF**, **PDF to Markdown**, **Invoice maker**, **CV maker** |
| **Photos** | Resize pictures, Photo to an exact size in KB, **HEIC to JPG** (iPhone photos, many at once), Remove the background, Blur faces and number plates, Sharpen and enlarge, Find duplicate photos, Passport photo, ID card copy, Photo collage, Long screenshot, Watermark, Photos on a map, **Magic eraser**, Sticker maker, Photo to cartoon, Screenshot in a frame, **Mark up a picture** (arrows, boxes, numbered steps, text, blur), Colour old photos, Instagram grid, Picture to SVG, **Adjust a photo** (light, colour, looks), **Colour picker** (palette from a photo), **Favicon and app icons**, **Meme maker**, **Photo info** (see and remove EXIF and GPS) |
| **Video and sound** | Trim a video, Split a video for Status, Crop a video (tall or square), Fit a video to a size, Join videos, Turn or mute a video, Video speed, Reverse a video, Music under a video, Video to GIF or sound, Photo from a video, Photos to a video, Trim a sound, **Voice recorder** (MP3 or WAV), **Join sounds**, **Change sound format** (MP3, M4A, WAV, FLAC, OGG), **Convert to MP3**, **Ringtone maker**, **Vocal remover**, Clean up the sound, Meeting notes, Subtitles on the video, Remove silences, **Video converter** (MOV, MKV, WebM to MP4), **Make it louder**, **Text or logo on a video**, **Sound to video**, **Song speed and pitch** |
| **Files** | ZIP and unzip (also RAR, 7z and TAR), Lock with a password (AES-GCM), **Password maker**, Rename files, Move contacts, WhatsApp chat viewer, Compare two files, Business card to contact, EPUB reader, **Clean up text** (format JSON, strip tracking from links, plain text), **File hash checker** (MD5, SHA-1, SHA-256, SHA-512), **My IP and WebRTC leak test**, **CSV and Excel** (CSV, XLSX and JSON), **Word counter** (words, reading time, change case), **Barcode maker** (Code 128, EAN-13, UPC-A, EAN-8) |

### On-device AI (nothing leaves the device)
- **Ask questions about a PDF or document**, **find a photo by describing it**, **voice messages and meetings to text**, **Find me** in an album, magic eraser, background removal, face blur, sharpening and colouring old photos. Models are self-hosted and load only when a tool is used.

### Phone and computer together
- The **phone's notifications, music, calls and screen** on the computer, calls from the computer, and phone switches such as Do Not Disturb (with the Android app).
- The phone as a **mouse and keyboard**, a **game controller**, a **speaker**, a **webcam or mic** (for OBS, Zoom, Meet, Teams), a **slide remote**, a **remote shutter** for its camera, a **barcode scanner** that types codes on the computer or builds a list for Excel, and a **teleprompter** you run from the computer.
- **Control a computer from the phone**, **Wake-on-LAN**, **My commands** (your own buttons), a tablet as a **second screen**, **print from the phone** on the computer's printer, and **Find my phone** (ring, locate, Google Maps).
- **Browse files** on a shared computer folder, play its videos and music, or turn a folder into a **small website**.
- **Photo backup** that skips repeats (automatic), **sync a folder** between two computers or with an Android phone, **auto-send a folder**, and **free up phone space** after a backup.
- **Clipboard sync**, shared **notes and to-do lists**, a shared **whiteboard**, **screen sharing**, **record the screen**, **QR maker and scanner**, **Wi‑Fi QR**, **send text by sound**, and **LocalSend** devices on the same Wi‑Fi (in the computer apps).
- Notifications on a **smartwatch** through the phone.

### TV mode
- `/tv`: a receive‑only screen with a big QR code, photo slideshow, photo wall, video controls, music, messages shown big, a screen saver, remote-control navigation and a paired phone as the remote. **Show on TV** sends photos and videos from any device.

### Received, Gallery and History
- Received files grouped by device, **Gallery** with Save all, **Preview** with next and previous, **select several** to save as ZIP, send on, share or delete.
- Searchable **History** with **Send again**, and **Favorites**.

### Privacy and personal touches
- **App lock** (PIN, fingerprint, face or Windows Hello), a **private vault**, **Keep history** timer, and **Move to a new phone** (one encrypted backup file).
- Rename each device and use an emoji or **your own photo** as its picture. Light, dark, **Time of day** and **Liquid Glass** themes, text size and contrast settings.
- **20 languages**, **What's new**, feature search with **Ctrl/⌘+K**, keyboard shortcuts, and supporter codes.
- Installable as an app (PWA); appears in the Android Share menu and the Windows right‑click Send to menu; works offline as an app shell.

## Languages

20 languages, each with its own address that is sent already translated (so search engines can index it):

| Code | Language | Address |
|---|---|---|
| en | English | `/` |
| ar | العربية (Arabic, right to left) | `/ar/` |
| fr | Français | `/fr/` |
| es | Español | `/es/` |
| tr | Türkçe | `/tr/` |
| de | Deutsch | `/de/` |
| pt | Português | `/pt/` |
| hi | हिन्दी | `/hi/` |
| id | Bahasa Indonesia | `/id/` |
| ru | Русский | `/ru/` |
| ja | 日本語 | `/ja/` |
| zh | 简体中文 | `/zh/` |
| ko | 한국어 | `/ko/` |
| it | Italiano | `/it/` |
| ur | اردو (Urdu, right to left) | `/ur/` |
| fa | فارسی (Persian, right to left) | `/fa/` |
| bn | বাংলা (Bengali) | `/bn/` |
| vi | Tiếng Việt (Vietnamese) | `/vi/` |
| th | ไทย (Thai) | `/th/` |
| pl | Polski (Polish) | `/pl/` |

The browser's language is picked automatically on the first visit and can be changed in the footer. Each home page has a one‑minute intro video in its own language.

## Pages and addresses

### Main pages
| Address | What it is |
|---|---|
| `/` and `/<lang>/` | The app (home page) |
| `/tv` | TV mode |
| `/d/…` | Download page for a shared link |
| `/r/…` | Request files (upload) page |
| `/e/…` | Event photo album (`?poster=1` prints its QR poster) |
| `/embed` | How to put a "Send me files" box on your website |
| `/status` | Sends to the admin panel's Status tab (the status page is owner‑only since 2026‑11‑12) |
| `/admin` | Owner‑only admin panel: stats and status in tabs (needs `STATS_KEY`; `/stats` opens it too) |
| `/amp/<lang>/<slug>` | AMP versions of the guide pages |
| `/sitemap.xml`, `/robots.txt`, `/llms.txt`, `/llms-full.txt` | For search engines and AI crawlers (robots.txt welcomes GPTBot, ClaudeBot, PerplexityBot, Google-Extended and others by name; llms-full.txt is every English page as Markdown) |

### Guide pages (in every language, under `/pages/<lang>/` or `/<lang>/<slug>`)
- **How to use**, About, Privacy, Terms
- Device guides: iPhone to PC, PC to iPhone, iPhone to Android, Android to iPhone, Android to PC, Android to Mac, Mac and Windows, between computers, from Mac/Linux, from the Windows tray
- Tips: large files by link, large video without WhatsApp, photos and videos in full quality, share privately, fix slow transfers on the same Wi‑Fi, Wi‑Fi transfer vs cloud
- Comparisons and alternatives: OmniBeam vs AirDrop, PairDrop, Snapdrop, LocalSend; AirDrop for Windows, AirDrop alternatives, AirDrop not working, Quick Share, SHAREit and WeTransfer alternatives
- Embed guide
- **Free File tools pages** (`/file-tools`, 32 tools such as `/merge-pdf`, `/pdf-to-word`, `/video-to-mp3`, `/heic-to-jpg`, `/what-is-my-ip`): each opens OmniBeam with that tool ready
- Phone and computer pages: Phone Link alternative, KDE Connect alternative, use your phone as a mouse, use your phone as a webcam

## Apps, extensions and tools

| Where | Link |
|---|---|
| Chrome Web Store | https://chromewebstore.google.com/detail/dgcknmaoidknhocfgdoglmmpophmilki |
| Microsoft Store (Windows app) | https://apps.microsoft.com/detail/9PLR2PMX3SQZ |
| Firefox add‑on | https://addons.mozilla.org/en-US/firefox/addon/omnibeam-send-to-your-devices/ |
| Android app (keeps OmniBeam online in the background) | https://omnibeam.site/download/android |
| Windows, Mac and Linux desktop apps (tray, Explorer "Send to", AppImage/.deb, .dmg) | https://omnibeam.site/download/windows · [/download/mac](https://omnibeam.site/download/mac) · [/download/linux](https://omnibeam.site/download/linux) |
| npm (command line) | https://www.npmjs.com/package/omnibeam |

Downloads served by the site (`public/tools/`):
- `omnibeam-windows.zip`: Windows tray app and right‑click Send to.
- `omnibeam-mac-linux.zip` and `omnibeam-send.js`: command‑line sender for Mac and Linux.
- `omnibeam-chrome.zip`: the browser extension, to install by hand.
- `omnibeam-wordpress.zip`: WordPress plugin with a shortcode and a block for the "Send me files" box.

Command line for developers (`cli/`, the npm package `omnibeam`, Node.js 22+, no dependencies):

```sh
npx omnibeam send build.zip      # to a phone or computer with OmniBeam open (or scan the QR code it prints)
npx omnibeam receive             # wait for files from another device
npx omnibeam link report.pdf     # an encrypted share link
npx omnibeam get <link>          # download a share link
```

Details in [cli/README.md](cli/README.md). It is not part of the website: the deploy only sends `server.js` and `public/`.

## Privacy and security

- Files are encrypted end to end on the sending device; only the receiving device can decrypt them.
- When devices can reach each other, files go directly between them. When they can't, the encrypted data passes through the server, which forwards it straight away and cannot read it.
- Nothing from a live transfer is saved on a server. Shared links and file requests are stored encrypted and deleted when they expire.
- Every transfer must be accepted on the receiving device.
- **App lock** (Settings → Privacy): an optional 4–8 digit PIN, and optionally fingerprint, face or Windows Hello (a passkey on that device), before OmniBeam opens; locks again after 0, 1, 5 or 15 minutes away. Only a salted PBKDF2 hash of the PIN is stored. It keeps people out of OmniBeam on a shared device; it doesn't encrypt the files stored there.
- **Move to a new phone** (Settings → Device): one backup file with the paired devices, name and picture, settings, pinned notes, chat text, clipboard history, groups and links, encrypted on the device with a PIN or password chosen for it (PBKDF2-SHA-256 600 000 rounds, AES-256-GCM). The App lock PIN is asked first when the lock is on. Open backup file on the new device merges it in and restarts. Received files aren't included.
- **Notification buttons**: Reply and Open chat on a message, Open link and Reply on a link, Save and Open chat on received files, Stop on Ring my device (Android and computers; iPhone shows none). Where the browser allows typing in the notification, the reply is sent without opening OmniBeam; elsewhere Reply opens the chat ready to type. No Reply or Save while App lock is on.
- **Keep history** (Settings → Privacy): received files and messages, the Sent list and clipboard history are deleted by themselves after 1 hour, 1 day, 7 days (default) or 30 days.
- Pairing codes are rate limited per network, and each code works for 2 devices only.
- Google Analytics loads only after the visitor presses **Allow** on the cookie banner. The Meta Pixel is off (it can be turned on with `FB_PIXEL_ID`, and then also waits for Allow).
- Visitor counting stores no IP addresses and no cookies.
- The `.htaccess` blocks every file outside `public/`, so `server.js` and the `data/` folder are never served.

## Project layout

```
OmniBeam/
├── server.js             Node server: static files, translated pages, signaling (/ws, /poll/*),
│                         relay, links, requests, stats, status, alerts, minifier
├── service-worker.js     Service worker (served as /sw.js)
├── package.json          Scripts (start, test, deploy); no runtime dependencies
├── .htaccess             cPanel/Passenger setup + blocks everything outside public/
├── vendor/               Bundled ws (WebSocket), terser (minifier) and Babel (rewrites new syntax for older browsers in the upload zip), so no npm install is needed
├── cli/                  The command-line tool (npm package "omnibeam"): send, receive, link, get
├── public/               Everything the browser loads
│   ├── index.html        The app
│   ├── app.js            Main app logic (WebRTC, pairing, transfers, UI)
│   ├── chat.js           Per‑device chat (call.js: voice and video calls; edit.js: the photo editor)
│   ├── media.js, scan.js, more.js, drop.js, get.js, put.js, request.js, share.js …
│   ├── style.css, pages.css, stats.css (admin panel)
│   ├── i18n.js + lang/   Translations (20 languages)
│   ├── pages/<lang>/     Guide pages
│   ├── media/            Intro videos and posters (videos live ONLY here)
│   ├── fonts/, store/, parts/, tools/, .well-known/
│   ├── manifest.webmanifest, icons, og.png
│   └── admin.html (admin panel; stats.html only sends old links there), drop.html, request.html, embed-box.html, 404.html
└── data/                 Created by the server at runtime (stats, links, keys). Never delete on deploy.
```

## Run it locally

Requires Node.js 18 or newer.

```bash
node server.js
# then open http://localhost:3000
```

No `npm install` is needed to run it (ws and terser are in `vendor/`). Use another port with `PORT=4556 node server.js`. Open the page in two browser windows or on two devices on the same network to try a transfer.

## Deploy on cPanel

1. Upload everything (server.js, service-worker.js, package.json, .htaccess, vendor/ and public/) into the cPanel app folder, keeping the same layout. Overwrite the old files.
2. **Do not delete the server's `data/` folder** (statistics, links and keys live there).
3. Never create a `media/` folder next to server.js: the `.htaccess` blocks it. Videos go in `public/media/`.
4. If cPanel's own `.htaccess` has different Passenger paths at the top, keep cPanel's lines.
5. **Setup Node.js App → Restart.**
6. Check: the live page shows `<meta name="omnibeam-build" content="…">` with the new build.

Cloudflare sits in front of the site. Files with `?v=` in their address are cached for a year at the edge and in the browser, so every change bumps its version number.

## Environment variables

Set these in **cPanel → Setup Node.js App → your app**. All are optional unless noted. Never put secret values in `server.js` or in this file.

### Core
| Variable | Default | Purpose |
|---|---|---|
| `PORT` | 3000 | Port to listen on (cPanel sets it) |
| `SITE_URL` | https://omnibeam.site | Canonical address |
| `DATA_DIR` | `./data` | Where stats, links and keys are kept |
| `RELAY` | on | `false` turns off the server relay fallback |
| `MINIFY` | on | `false` serves the original JS/CSS |

### Connections (TURN)
| Variable | Purpose |
|---|---|
| `CF_TURN_KEY_ID` + `CF_TURN_API_TOKEN` | Cloudflare Realtime TURN (in use) |
| `TURN_URL` + `TURN_USERNAME` + `TURN_CREDENTIAL` | Any TURN server with a fixed login |
| `TURN_URL` + `TURN_SECRET` | Own coturn with a shared secret |

### Share by link, requests and email
| Variable | Default | Purpose |
|---|---|---|
| `DROPS` | on | `false` turns off share by link |
| `DROP_MAX_MB` | 500 | Largest upload for a link kept the full time |
| `DROP_BIG_MB` + `DROP_BIG_HOURS` | 2048 + 24 | Bigger links up to this size, kept at most this many hours (`DROP_BIG_MB=0` turns them off) |
| `DROP_TOTAL_MB` | 5120 | Disk all links may use together |
| `DROP_MAX_HOURS` | 168 | Longest a link lives (720 adds a 30‑day option) |
| `REQUESTS` | on | `false` turns off Request files |
| `REQUEST_MAX_HOURS`, `REQUEST_UPLOADS_PER_LINK_DAY` | | Request limits |
| `ALBUMS` | on | `false` turns off event photo albums |
| `ALBUM_MAX_MB` | 1024 | All the photos of one album together |
| `ALBUM_TOTAL_MB` | 4096 | Disk all albums may use together |
| `ALBUM_ITEM_MB` | 60 | Largest single photo or video in an album |
| `RESEND_API_KEY` | | Resend.com key for emailing links (secret) |
| `EMAIL_FROM` | `OmniBeam <no-reply@omnibeam.site>` | Sender address |
| `EMAIL_PER_DAY`, `EMAIL_PER_IP_DAY` | | Email limits |

### Notifications
| Variable | Purpose |
|---|---|
| `PUSH` | `false` turns off web push |
| `VAPID_PUBLIC_KEY` + `VAPID_PRIVATE_KEY` | Keep the push key pair when moving servers (made automatically otherwise) |
| `VAPID_SUBJECT` | Contact address for push services |

### Owner tools and alerts
| Variable | Purpose |
|---|---|
| `STATS_KEY` | Secret that unlocks the admin panel `/admin` (secret) |
| `STATUS_KEY` | Shared secret for the uptime Worker posting to `/api/status/checks` (secret) |
| `STATUS_EVERY_MIN` | How often the server checks itself |
| `VISITS` | `false` turns off visitor counting |
| `ALERT_EMAIL` | Address for problem alerts (`''` turns email alerts off) |
| `ALERT_TELEGRAM_TOKEN` | Telegram bot token for alerts, @OmniBeam_bot (secret) |
| `ALERT_TELEGRAM_CHAT` | Chat id (found automatically otherwise) |
| `ALERT_MIN`, `ALERT_WINDOW_MIN`, `ALERT_EVERY_MIN` | Spike rules |
| `INSTANT_ALERTS` | `telegram` (default), `email`, `both` or `off` |
| `INSTANT_EVERY_MIN`, `INSTANT_MAX_DAY`, `INSTANT_GATHER_MS` | Instant alert limits |
| `WEEKLY`, `WEEKLY_TO`, `WEEKLY_DAY`, `WEEKLY_HOUR`, `WEEKLY_TZ` | Weekly summary report |

### Supporters, analytics and social
| Variable | Purpose |
|---|---|
| `SUPPORTER_KEY` | **Required for supporter codes.** Long random secret; set once and never change it, or every code stops working |
| `SUPPORT_URL` | Donation page for the ♥ Support link |
| `GA_ID` | Google Analytics ID (loads only after consent) |
| `FB_PIXEL_ID` | Meta Pixel ID, off when unset (loads only after consent) |
| `SOCIAL_X`, `SOCIAL_INSTAGRAM`, `SOCIAL_LINKEDIN`, `SOCIAL_YOUTUBE`, `SOCIAL_FACEBOOK`, `SOCIAL_TIKTOK` | Footer icons and schema `sameAs` |

## Owner tools: stats, status and alerts

- **`/admin`** (enter `STATS_KEY`; the old `/stats` address opens it too): tabs for Overview (status line, main numbers, At a glance), Visitors, Transfers, Features (one list, most used first), Problems, Status (uptime, parts and incidents plus the TURN server) and Settings (alerts, weekly summary, supporter codes, backup). Covers visits, countries, pages, referrers, transfers per day, direct vs relay, success rate, feature counts (rings, links opened, send to all, invite cards, chats and pins, scans, smaller videos, Telegram, embed box, app lock), problem reports, supporter codes. Includes Clear with Undo, Save as PDF and a JSON backup.
- **Status** (admin panel → Status; `/status` sends there, nothing is public): the server checks itself every few minutes, and a Cloudflare Worker (`omnibeam-ping`) posts outside checks.
- **Telegram alerts** through @OmniBeam_bot: spikes in problem reports, crashed tabs, stuck transfers and new script errors, plus a weekly summary.

## Tests

End‑to‑end tests use Playwright:

```bash
npm install            # installs @playwright/test (dev only)
npm run test:setup     # downloads Chromium
npm test
```

## Credits

Created by **Yazeed Bdour**. © 2026 OmniBeam.Site
Facebook: https://www.facebook.com/omnibeamsite

## License

OmniBeam is free software under the [GNU General Public License v3.0](LICENSE) (GPL-3.0-or-later). You can use, change and share it, including running your own copy; if you share a changed version, share its source under the same license. Bundled third-party code keeps its own license: ws (MIT), terser (BSD-2-Clause) and Babel standalone 7.26.10 (MIT) in `vendor/`, qrcode-generator (MIT) in `public/qrcode.js` and `cli/lib/qrcode.js`, Mediabunny 1.63.0 (MPL-2.0, unchanged, source at https://github.com/Vanilagy/mediabunny) in `public/mediabunny.js`, heic2any 0.0.4 (MIT, unchanged, source at https://github.com/alexcorvi/heic2any; it includes libheif and libde265, LGPL-3.0) in `public/heic2any.js`, and the Plus Jakarta Sans font (SIL OFL 1.1, `public/fonts/OFL.txt`).
