// OmniBeam: light file tools before sending (⋯ menu → File tools, or More… on a device → File tools).
// Loaded by app.js when first used. Everything happens in this browser: no file is uploaded anywhere.
//   - Merge PDFs: choose two or more PDFs, put them in order, get one PDF (pdf-lib, public/pdf-lib.js, MIT).
//   - Resize pictures: make photos smaller (longest side 3840 / 2560 / 1920 / 1280 / 800 px) as JPEG, WebP or the
//     same kind, with the quality you pick. The picture's rotation is kept; location and camera details are left out.
//   - Trim a video (2026-11-29): cut off the start and the end, with the video on screen to find the moments;
//     Mediabunny (public/mediabunny.js) writes the part kept as MP4, in this browser (Chrome, Edge, Safari 26+).
//   - PDF pages (2026-11-29): one PDF's pages as small pictures (PDF.js, public/pdfjs/): turn, move or take out
//     pages, then save it as a new PDF, or split it into one PDF per page (pdf-lib).
//   - Video to GIF or sound (2026-11-29): a part of a video (up to 20 s) as an animated GIF (made here: each frame
//     read from the video, its own 256 colours, LZW, see gifEncode), or only its sound as M4A (Mediabunny, the
//     sound copied as it is).
//   - Sign a PDF (2026-11-29): draw (or type) a signature, tap the page where it goes (as many places and pages as
//     needed), with the date under it if wanted; pdf-lib puts it on the pages and saves a new PDF.
//   - Make a PDF smaller (2026-11-30): first saved again more tightly (nothing changes); if that isn't enough, each
//     page drawn as a JPEG picture (PDF.js) at the strength picked and put in a new PDF (pdf-lib). The smallest
//     one wins; its text can't be selected any more when the pictures were used, and the dialog says so.
//   - Photos to PDF, PDF to pictures and Watermark (2026-12-01): photos already on the device (in the order
//     chosen) as one PDF, each photo on its own page (A4, Letter or the photo's own size); each page of a PDF as a
//     JPEG or PNG picture (PDF.js); a line of text (a name, "© …", "Sample") written on photos, in a corner, the
//     middle or across the whole photo, see-through, saved as JPEG.
//   - ZIP files, Lock with a password, Join videos, Turn or mute a video, PDF to text, Rename files (2026-12-01):
//     pack files into one ZIP or take the files out of a ZIP (DecompressionStream); lock files with a password
//     (AES-GCM, key from PBKDF2) so only this tab with the password opens them; several videos one after another
//     in one MP4 (Mediabunny, encoded again at the first one's size); a video turned or without its sound; the text
//     of a PDF (PDF.js) as a .txt and on screen to copy; new names (with numbers) before sending.
//   - Trim a sound, Video speed, Photo from a video, Photos to a video, Text to PDF (2026-12-01, third list): keep
//     a part of a song or voice note (Mediabunny, M4A); a video faster or in slow motion (each frame drawn again at
//     its new time, the sound played faster or slower too); the moment on screen of a video saved as a JPEG or PNG;
//     photos one after another in an MP4, each a few seconds, fading into the next; typed or pasted text as a PDF
//     (pdf-lib's Helvetica for Latin letters, so the text can be selected; other writing drawn as page pictures).
//   - Photo collage (2026-11-30): 2 to 9 pictures in one grid picture (square, tall or wide, with a white, black
//     or no border), each one filling its box from the middle; saved as JPEG (2048 px).
//   - 2026-12-16 (super6.js fills their panes): Photo to an exact size, Black out private parts, Lock or unlock a PDF,
//     Long screenshot, Move contacts, WhatsApp chat viewer; later that day Crop a video (tall or square).
//   - 2026-12-17 (super7.js): Photos on a map. 2026-12-18 (super8.js): Magic eraser, Sticker maker, Photo to cartoon,
//     Screenshot in a frame, Meeting notes, Compare two files, Business card to contact.
//   - 2026-12-18 b (super9.js): Edit a PDF, PDF table to Excel, Colour old photos, Instagram grid, Picture to SVG,
//     Subtitles on the video, Remove silences.
//   - 2026-12-19 c (super11.js): Convert to MP3, Ringtone maker, Vocal remover, Reverse a video, Music under a video,
//     PDF to Word.
//   - 2026-12-21 (super12.js): HEIC to JPG, File hash checker, My IP and WebRTC test, Clean up text.
//   - 2026-12-22 (super13.js): Join sounds, Change sound format, Mark up a picture.
//   - 2026-12-25 (super15.js): Make it louder, Text or logo on a video, Sound to video, Crop a PDF, CSV and Excel,
//     Adjust a photo.
//   - 2026-12-25 b (super16.js): Video converter, Invoice maker, Favicon and app icons, Colour picker, Speed and
//     pitch of a song, PDF to Markdown.
//   - 2026-12-27 (super17.js): CV maker, Password maker.
//   - 2027-01-01 b (super19.js): Certificates, badges and labels; YouTube thumbnail; Invitation card
//   - 2027-01-01 (super18.js): Meme maker, Signature maker, Images from a PDF, Photo info, Barcode maker, Voice
//     recorder, Word counter.
// The results can be sent to a device that is here (or the device it was opened from) or saved on this device.
// It uses app.js's helpers ($, t, toast, peers, formatSize…) directly.
'use strict';
(function () {
  const PASSPORT_SIZES = {
    eu: '35 × 45 mm (Europe, UK, Japan, Australia and most countries)',
    us: '2 × 2 in (USA, India)',
    ca: '50 × 70 mm (Canada)',
    cn: '33 × 48 mm (China)',
    visa: '40 × 60 mm (some visas)',
  };
  const PDFLIB = '/pdf-lib.js?v=1.17.1';
  const PDFJS = '/pdfjs/pdf.min.js?v=3.11.174';
  const PDF_WORKER = '/pdfjs/pdf.worker.min.js?v=3.11.174';
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const GIF_MAX_S = 20;
  const GIF_FPS = 10;
  const MAX_PAGES = 500;
  const MAX_FILES = 100;
  const STYLE = `
.ftools-dialog { width: min(560px, 100vw); max-width: 100vw; max-height: 100dvh; }
@media (max-width: 600px) { .ftools-dialog { width: 100vw; margin: 0; border-radius: 0; height: 100dvh; } }
.ft-cats { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 6px 0 12px; }
.ft-cats button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 10px 4px; border-radius: 16px; border: 0; background: var(--bg, transparent); box-shadow: var(--raise-sm, 0 0 0 1px rgba(127,127,127,.35)); color: inherit; font: inherit; font-size: .85rem; font-weight: 700; cursor: pointer; line-height: 1.2; text-align: center; }
.ft-cats button span { font-size: 1.35rem; line-height: 1; }
.ft-cats button[aria-pressed="true"] { background: var(--accent, #5248e8); color: #fff; box-shadow: 0 6px 16px rgba(82,72,232,.35); }
.ft-cats button:focus-visible, .ft-tabs button:focus-visible { outline: 2px solid var(--accent, #5248e8); outline-offset: 2px; }
.ft-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin: 4px 0 14px; padding-bottom: 12px; border-bottom: 1px solid var(--border, rgba(127,127,127,.2)); }
.ft-sub { grid-column: 1 / -1; margin: 8px 2px 0; font-size: .74rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; opacity: .6; }
.ft-sub:first-child { margin-top: 0; }
#ft-title:focus { outline: none; }
.ft-tabs button { display: flex; align-items: center; gap: 8px; min-height: 44px; min-width: 0; padding: 8px 10px; border-radius: 12px; border: 0; background: var(--bg, transparent); box-shadow: var(--raise-sm, 0 0 0 1px rgba(127,127,127,.35)); color: inherit; font: inherit; font-size: .86rem; font-weight: 600; line-height: 1.25; text-align: start; cursor: pointer; overflow-wrap: anywhere; }
.ft-tabs button::before { content: attr(data-ic); flex: none; width: 1.4em; text-align: center; font-size: 1.05rem; line-height: 1; }
@media (hover: hover) { .ft-tabs button:hover { color: var(--accent, #5248e8); } }
.ft-tabs button[aria-selected="true"] { color: var(--accent, #5248e8); box-shadow: var(--inset-sm, inset 0 0 0 2px #5248e8); }
@media (max-width: 340px) { .ft-tabs { grid-template-columns: 1fr; } }
.ft-pane[hidden] { display: none; }
.ft-list { list-style: none; margin: 8px 0; padding: 0; display: flex; flex-direction: column; gap: 6px; max-height: 38vh; overflow-y: auto; }
.ft-list li { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 12px; background: rgba(127,127,127,.1); }
.ft-list li .n { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; unicode-bidi: plaintext; }
.ft-list li small { opacity: .7; white-space: nowrap; }
.ft-list li button { border: 0; background: none; color: inherit; cursor: pointer; width: 32px; height: 32px; border-radius: 50%; font-size: 16px; }
.ft-list li button:hover { background: rgba(127,127,127,.18); }
.ft-list li button:disabled { opacity: .25; cursor: default; }
.ft-opts { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; align-items: center; margin: 8px 0; }
.ft-opts select, .ft-opts input[type=range] { width: 100%; }
.ft-opts select { padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ft-state { min-height: 1.4em; margin: 8px 0; }
.ft-out[hidden] { display: none; }
.ft-out h4 { margin: 12px 0 4px; }
.ft-send { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 8px; }
.ft-more { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
.ft-more[hidden], .ft-recent[hidden], .ft-held[hidden], .ft-more [hidden] { display: none; }
.ft-recent { display: flex; gap: 6px; align-items: center; overflow-x: auto; margin: 0 0 8px; padding: 3px 3px 4px; }
.ft-recent button:focus:not(:focus-visible) { outline: none; }
.ft-recent small { opacity: .7; white-space: nowrap; }
.ft-recent button { flex: none; padding: 5px 10px; border-radius: 999px; border: 1px dashed rgba(127,127,127,.5); background: transparent; color: inherit; font: inherit; font-size: .85rem; cursor: pointer; }
.ft-held { display: flex; gap: 8px; align-items: center; padding: 8px 10px; margin: 0 0 8px; border-radius: 12px; background: rgba(82,72,232,.14); border: 1px solid var(--accent, #5248e8); }
.ft-held span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; unicode-bidi: plaintext; }
.ft-held button { border: 0; background: none; color: inherit; cursor: pointer; width: 32px; height: 32px; border-radius: 50%; font-size: 16px; }
.ftools-dialog.ft-dropping { outline: 3px dashed var(--accent, #5248e8); outline-offset: -8px; }
.ft-list li .n.pv { cursor: pointer; text-decoration: underline dotted; }
.ft-send select { flex: 1 1 160px; padding: 9px 10px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ftools-dialog .row { flex-wrap: wrap; }
.ft-vid, .ft-gvid, .ft-fvid { display: block; width: 100%; max-height: 40vh; border-radius: 12px; background: #000; margin: 6px 0; }
.ft-cut { display: grid; grid-template-columns: auto 1fr auto; gap: 8px 10px; align-items: center; margin: 6px 0; }
.ft-cut input[type=number] { width: 100%; min-width: 0; padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ft-cut .btn { white-space: nowrap; }
.ft-len, .ft-glen { font-variant-numeric: tabular-nums; }
.ft-pages { display: grid; grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); gap: 8px; margin: 8px 0; max-height: 42vh; overflow-y: auto; }
.ft-pg { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 6px; border-radius: 12px; background: rgba(127,127,127,.1); }
.ft-pg .pv { width: 88px; height: 110px; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.ft-pg .pv canvas, .ft-pg .pv span { max-width: 88px; max-height: 110px; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.25); transition: transform .2s; }
.ft-pg .pv span { width: 70px; height: 96px; display: flex; align-items: center; justify-content: center; color: #555; font-weight: 700; }
.ft-pg small { opacity: .75; }
.ft-pg .acts { display: flex; gap: 2px; }
.ft-pg .acts button { border: 0; background: none; color: inherit; cursor: pointer; width: 26px; height: 26px; border-radius: 50%; font-size: 14px; padding: 0; }
.ft-pg .acts button:hover { background: rgba(127,127,127,.2); }
.ft-sgbox[hidden] { display: none; }
.ft-sgpad { display: block; width: 100%; max-width: 420px; aspect-ratio: 8 / 3; background: #fff; border: 1px dashed rgba(127,127,127,.6); border-radius: 12px; touch-action: none; cursor: crosshair; margin: 6px 0; }
.ft-sgrow { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 6px 0; }
.ft-sgrow input[type=text] { flex: 1 1 180px; min-width: 0; padding: 8px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; }
.ft-sgpage { display: block; max-width: 100%; max-height: 52vh; margin: 6px auto; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,.3); cursor: copy; touch-action: manipulation; }
.ft-sgnav { display: flex; align-items: center; justify-content: center; gap: 10px; }
.ft-sgnav span { font-variant-numeric: tabular-nums; }
.ft-pg .acts button:disabled { opacity: .25; cursor: default; }
.ft-clprev, .ft-wmprev { display: block; max-width: 100%; max-height: 34vh; margin: 6px auto; border-radius: 8px; box-shadow: 0 1px 4px rgba(0,0,0,.3); }
.ft-clprev[hidden], .ft-wmprev[hidden] { display: none; }
.ft-opts input[type=text] { width: 100%; min-width: 0; padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; }
.ft-ptbox[hidden] { display: none; }
.ft-ptext, .ft-tx { width: 100%; min-height: 140px; max-height: 34vh; padding: 10px 12px; border-radius: 12px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: 13px/1.45 ui-monospace, Menlo, Consolas, monospace; box-sizing: border-box; resize: vertical; unicode-bidi: plaintext; }
.ft-opts input[type=password] { width: 100%; min-width: 0; padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; }
.ft-aud { display: block; width: 100%; margin: 6px 0; }
.ft-frstep { display: flex; gap: 8px; justify-content: center; margin: 4px 0; }
.ft-tx { min-height: 160px; }
.ft-check { display: flex; align-items: center; gap: 8px; margin: 6px 0; cursor: pointer; }
.ft-fields { display: flex; flex-direction: column; gap: 8px; margin: 8px 0; max-height: 44vh; overflow-y: auto; }
.ft-fmrow:not(.ft-check) { display: grid; grid-template-columns: minmax(90px, 38%) 1fr; gap: 6px 10px; align-items: center; }
.ft-fmrow label { overflow-wrap: anywhere; }
.ft-fmrow input[type=text], .ft-fmrow select, .ft-fmrow textarea, .ft-opts input[type=number] { width: 100%; min-width: 0; padding: 7px 10px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; box-sizing: border-box; }
.ft-bgprev { display: block; max-width: 100%; max-height: 34vh; margin: 6px auto; border-radius: 8px; background: repeating-conic-gradient(#ccc 0 25%, #fff 0 50%) 0 0 / 16px 16px; }
.ft-bgprev[hidden] { display: none; }
.ft-s3prev { display: block; max-width: 100%; max-height: 34vh; margin: 6px auto; border-radius: 8px; }
.ft-s3prev[hidden] { display: none; }
.ft-dupes { display: flex; flex-direction: column; gap: 10px; margin: 8px 0; max-height: 46vh; overflow: auto; }
.ft-dupes[hidden] { display: none; }
.ft-dgroup h5 { margin: 0 0 4px; font-size: 13px; font-weight: 600; }
.ft-dgroup .ft-thumbs { display: flex; gap: 6px; flex-wrap: wrap; }
.ft-dthumb { position: relative; width: 92px; padding: 0; border: 2px solid transparent; border-radius: 10px; background: rgba(127,127,127,.12); color: inherit; cursor: pointer; overflow: hidden; font: inherit; }
.ft-dthumb img { display: block; width: 100%; height: 76px; object-fit: cover; }
.ft-dthumb span { display: block; font-size: 11px; padding: 2px 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ft-dthumb[aria-pressed="true"] { border-color: #2e9e5b; }
.ft-dthumb[aria-pressed="false"] img { opacity: .45; }
.ft-ppadj { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; align-items: center; margin: 6px 0; }
.ft-ppadj[hidden] { display: none; }
.ft-ppprev { display: block; max-width: 60%; max-height: 34vh; margin: 6px auto; border-radius: 6px; box-shadow: 0 1px 6px rgba(0,0,0,.25); }
.ft-ppprev[hidden] { display: none; }
.ft-icsides { display: flex; flex-direction: column; gap: 10px; margin: 8px 0; }
.ft-icside { display: flex; flex-direction: column; gap: 6px; padding: 8px; border-radius: 12px; background: rgba(127,127,127,.08); }
.ft-iced { display: block; max-width: 100%; margin: 0 auto; border-radius: 6px; cursor: crosshair; }
.ft-iced[hidden] { display: none; }
`;
  let styled = false;
  let dlg = null;
  let tab = 'pdf';
  let pdfs = [];       // File[] in the order chosen
  let pics = [];       // File[]
  let vid = null;      // the video to trim: { file, url, dur }
  let results = [];    // File[] made here
  let small = null;    // the PDF to make smaller (File)
  let cl = [];         // pictures for the collage (File[], 2 to 9)
  const CL_MAX = 9;
  const CL_SIDE = 2048;
  let tp = [];         // photos for Photos to PDF (File[])
  let ti = null;       // the PDF to turn into pictures (File)
  let wm = [];         // photos to watermark (File[])
  let zp = [];         // files to pack in a ZIP (File[])
  let lk = [];         // files to lock or open with a password (File[])
  let jn = [];         // videos to join, in order (File[])
  let vf = null;       // the video to turn or mute (File)
  let pt = null;       // the PDF to take the text from (File)
  let rn = [];         // files to rename (File[])
  let sd = null;       // the sound to trim: { file, url, dur }
  let sp = null;       // the video to speed up or slow down (File)
  let fr = null;       // the video to take photos from: { file, url }
  let ss = [];         // photos for the slideshow video (File[])
  const SS_MAX = 100;
  let fm = null;       // the PDF form to fill in: { file, bytes, fields: [{ name, label, kind, options, multi, max, value }] }
  let pn = null;       // the PDF to put page numbers on (File)
  let fv = null;       // the video to fit to a size (File)
  let bgp = [];        // photos to take the background away from (File[])
  let bgPhoto = null;  // the picture to put behind them (File, 2026-12-25)
  const BG_MAX = 20;
  let fcp = [];        // photos to blur faces and number plates in (File[], 2026-12-14, super3.js)
  let shp = null;      // the photo to sharpen and enlarge (File)
  let cln = null;      // the sound or video to clean up (File)
  // 2026-12-15 (super4.js): a video to split for Status, photos to look through for duplicates, a passport photo
  let spl = null;      // the video to split (File)
  let dup = null;      // { items: [{ file, dir?, name, path }], root (folder handle on a computer), found, keep: Set, extra: Set, urls }
  let psp = null;      // { file, bmp, face } the passport photo
  // 2026-12-15 (second list, super5.js): ID card copy, the two sides { file, src, quad, found }
  const ic = { front: null, back: null, eds: {} };
  const isVid = (f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name);
  const isAud = (f) => /^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba|webm)$/i.test(f.name);
  const TP_MAX = 200;
  let target = null;   // the device it was opened from (More…)
  // The tabs in four groups (2026-12-02): a group button on top shows only its own tabs.
  // 2026-12-23 ("the File tools menu is messy"): each group in small titled sets, two even columns, an icon on each
  const SUBS = {
    pdf: [['Edit and sign', ['pdf', 'pages', 'pdfcrop', 'pdfedit', 'sign', 'sig', 'form', 'pnum', 'redact']],
      ['Smaller and safer', ['small', 'pdflock']],
      ['Convert', ['topdf', 'txpdf', 'topics', 'pdfimg', 'ptext', 'pdfmd', 'pdfword', 'pdfxls']],
      ['Create', ['invoice', 'cv', 'cert']]],
    img: [['Size and format', ['pic', 'kb', 'heic', 'svg', 'favicon']],
      ['Fix and improve', ['adjust', 'sharp', 'colour', 'bg', 'erase', 'faces']],
      ['Create', ['collage', 'stitch', 'grid', 'sticker', 'cartoon', 'mockup', 'markup', 'mark', 'meme', 'thumb', 'invite', 'palette']],
      ['ID and passport', ['passport', 'idcopy']],
      ['Sort and find', ['exif', 'dupes', 'map']]],
    av: [['Edit a video', ['vconv', 'vid', 'split', 'vcrop', 'fit', 'join', 'vfix', 'speed', 'rev']],
      ['Make with a video', ['music', 'vtext', 'wave', 'burn', 'gif', 'frame', 'show']],
      ['Sound', ['snd', 'rec', 'loud', 'pitch', 'mp3', 'sconv', 'sjoin', 'ring', 'karaoke', 'clean', 'silence', 'notes']]],
    file: [['Pack and protect', ['zip', 'lock', 'pass', 'rename']],
      ['Check and tidy', ['compare', 'hash', 'txclean', 'words', 'myip']],
      ['Convert', ['sheet']],
      ['Create', ['barcode']],
      ['Contacts and chats', ['contacts', 'wachat', 'card']]],
  };
  const CATS = {};
  for (const c of Object.keys(SUBS)) CATS[c] = [].concat(...SUBS[c].map((x) => x[1]));
  const ICONS = { pdf: '🔗', pages: '📑', pdfedit: '✏️', sign: '✍️', form: '📝', pnum: '🔢', redact: '⬛', small: '🗜️', pdflock: '🔒',
    topdf: '🖼️', txpdf: '📄', topics: '🏞️', ptext: '🔤', pdfword: '📘', pdfxls: '📊',
    pic: '📐', kb: '⚖️', heic: '🔄', svg: '✒️', sharp: '🔍', colour: '🎨', bg: '✂️', erase: '🪄', faces: '🙈',
    collage: '🧩', stitch: '📜', grid: '🔳', sticker: '🏷️', cartoon: '😺', mockup: '📱', markup: '🖍️', mark: '©️',
    passport: '🛂', idcopy: '🪪', dupes: '👯', map: '🗺️',
    vid: '✂️', split: '➗', vcrop: '🔲', fit: '📦', join: '🔗', vfix: '🔄', speed: '⏩', rev: '⏪',
    music: '🎵', burn: '💬', gif: '🎞️', frame: '📸', show: '🎬',
    snd: '🎚️', mp3: '🎧', sconv: '🔁', sjoin: '➕', ring: '🔔', karaoke: '🎤', clean: '🧹', silence: '🔇', notes: '🗒️',
    zip: '🗜️', lock: '🔐', rename: '🏷️', compare: '🆚', hash: '#️⃣', txclean: '🧽', myip: '🌐', contacts: '👥', wachat: '💬', card: '📇',
    pdfcrop: '📏', adjust: '🌤️', vtext: '🔤', wave: '🌊', loud: '🔊', sheet: '📊',
    vconv: '🎞', invoice: '🧾', favicon: '⭐', palette: '🌈', pitch: '🎼', pdfmd: '📝', cv: '👔', pass: '🔑',
    meme: '😂', sig: '🖋️', pdfimg: '🖼', exif: 'ℹ️', barcode: '▥', rec: '🎙️', words: '🔠',
    cert: '🎓', thumb: '▶️', invite: '💌' };
  // 2026-12-16 (super6.js): six tools whose panes super6.js fills the first time they are shown
  const S6_TABS = { kb: 'Photo to an exact size', redact: 'Black out private parts', pdflock: 'Lock or unlock a PDF', stitch: 'Long screenshot',
    contacts: 'Move contacts', wachat: 'WhatsApp chat viewer', vcrop: 'Crop a video (tall or square)',
    map: 'Photos on a map', // 2026-12-17: super7.js
    // 2026-12-18: super8.js
    erase: 'Magic eraser', sticker: 'Sticker maker', cartoon: 'Photo to cartoon', mockup: 'Screenshot in a frame',
    notes: 'Meeting notes', compare: 'Compare two files', card: 'Business card to contact',
    // 2026-12-18 (second list): super9.js
    pdfedit: 'Edit a PDF', pdfxls: 'PDF table to Excel', colour: 'Colour old photos', grid: 'Instagram grid', svg: 'Picture to SVG',
    burn: 'Subtitles on the video', silence: 'Remove silences',
    // 2026-12-19 (c): super11.js
    mp3: 'Convert to MP3', ring: 'Ringtone maker', karaoke: 'Vocal remover', rev: 'Reverse a video', music: 'Music under a video', pdfword: 'PDF to Word',
    // 2026-12-21: super12.js
    heic: 'HEIC to JPG', hash: 'File hash checker', myip: 'My IP and WebRTC test', txclean: 'Clean up text',
    // 2026-12-22: super13.js
    sjoin: 'Join sounds', sconv: 'Change sound format', markup: 'Mark up a picture',
    // 2026-12-25: super15.js
    loud: 'Make it louder', vtext: 'Text or logo on a video', wave: 'Sound to video', pdfcrop: 'Crop a PDF', sheet: 'CSV and Excel', adjust: 'Adjust a photo',
    // 2026-12-25 b: super16.js
    vconv: 'Video converter', invoice: 'Invoice maker', favicon: 'Favicon and app icons', palette: 'Colour picker', pitch: 'Speed and pitch of a song', pdfmd: 'PDF to Markdown',
    // 2026-12-27: super17.js
    cv: 'CV maker', pass: 'Password maker',
    // 2027-01-01: super18.js
    meme: 'Meme maker', sig: 'Signature maker', pdfimg: 'Images from a PDF', exif: 'Photo info', barcode: 'Barcode maker', rec: 'Voice recorder', words: 'Word counter',
    // 2027-01-01 b: super19.js
    cert: 'Certificates, badges and labels', thumb: 'YouTube thumbnail', invite: 'Invitation card' };
  const S7 = new Set(['map']);
  const S8 = new Set(['erase', 'sticker', 'cartoon', 'mockup', 'notes', 'compare', 'card']);
  const S9 = new Set(['pdfedit', 'pdfxls', 'colour', 'grid', 'svg', 'burn', 'silence']);
  const loadSuper9 = () => loadScript('/super9.js?v=2');
  const S11 = new Set(['mp3', 'ring', 'karaoke', 'rev', 'music', 'pdfword']);
  const S12 = new Set(['heic', 'hash', 'myip', 'txclean']);
  const S13 = new Set(['sjoin', 'sconv', 'markup']);
  const S15 = new Set(['loud', 'vtext', 'wave', 'pdfcrop', 'sheet', 'adjust']);
  const S16 = new Set(['vconv', 'invoice', 'favicon', 'palette', 'pitch', 'pdfmd']);
  const S17 = new Set(['cv', 'pass']);
  const S18 = new Set(['meme', 'sig', 'pdfimg', 'exif', 'barcode', 'rec', 'words']);
  const S19 = new Set(['cert', 'thumb', 'invite']);
  const catOf = (name) => Object.keys(CATS).find((c) => CATS[c].includes(name)) || 'pdf';
  const lastTab = {};
  let busy = false;

  const size = (n) => (typeof formatSize === 'function' ? formatSize(n) : `${Math.round(n / 1024)} KB`);
  const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
  const isPic = (f) => /^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif)$/i.test(f.name);
  const baseName = (n) => String(n).replace(/\.[^.]+$/, '') || 'file';

  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  function dialog() {
    if (dlg) return dlg;
    addStyle();
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-ftools';
    dlg.className = 'ftools-dialog';
    dlg.setAttribute('aria-labelledby', 'ft-title');
    dlg.innerHTML = `<h3 id="ft-title"></h3>
      <p class="muted small" data-k="about"></p>
      <div class="ft-recent" hidden></div>
      <div class="ft-held" role="status" hidden><span></span><button type="button" data-act="held-x">✕</button></div>
      <div class="ft-cats" role="group">
        <button type="button" data-cat="pdf" aria-pressed="true"><span aria-hidden="true">📄</span>PDF</button>
        <button type="button" data-cat="img" aria-pressed="false"><span aria-hidden="true">🖼️</span><b></b></button>
        <button type="button" data-cat="av" aria-pressed="false"><span aria-hidden="true">🎬</span><b></b></button>
        <button type="button" data-cat="file" aria-pressed="false"><span aria-hidden="true">🗂️</span><b></b></button>
      </div>
      <div class="ft-tabs" role="tablist">
        <button type="button" role="tab" data-tab="pdf" aria-selected="true"></button>
        <button type="button" role="tab" data-tab="pic" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="vid" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="pages" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="gif" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="sign" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="small" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="collage" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="topdf" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="topics" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="mark" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="zip" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="lock" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="join" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="vfix" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="ptext" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="rename" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="snd" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="speed" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="frame" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="show" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="txpdf" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="form" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="pnum" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="fit" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="bg" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="faces" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="sharp" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="clean" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="split" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="dupes" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="passport" aria-selected="false"></button>
        <button type="button" role="tab" data-tab="idcopy" aria-selected="false"></button>
        ${Object.keys(S6_TABS).map((n) => `<button type="button" role="tab" data-tab="${n}" aria-selected="false"></button>`).join('')}
      </div>
      ${Object.keys(S6_TABS).map((n) => `<div class="ft-pane" data-pane="${n}" hidden></div>`).join('')}
      <div class="ft-pane" data-pane="topdf" hidden>
        <p class="muted small" data-k="tp-about"></p>
        <ul class="ft-list" data-list="tp"></ul>
        <div class="ft-opts">
          <label for="ft-tpsize"></label>
          <select id="ft-tpsize"><option value="a4" selected></option><option value="letter"></option><option value="fit"></option></select>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-tp"></button><button type="button" class="btn" data-act="topdf"></button></div>
      </div>
      <div class="ft-pane" data-pane="topics" hidden>
        <p class="muted small" data-k="ti-about"></p>
        <p class="small ft-tiname" hidden></p>
        <div class="ft-opts">
          <label for="ft-tifmt"></label>
          <select id="ft-tifmt"><option value="image/jpeg" selected>JPEG</option><option value="image/png">PNG</option></select>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-ti"></button><button type="button" class="btn" data-act="topics"></button></div>
      </div>
      <div class="ft-pane" data-pane="mark" hidden>
        <p class="muted small" data-k="wm-about"></p>
        <ul class="ft-list" data-list="wm"></ul>
        <div class="ft-opts">
          <label for="ft-wmtext"></label>
          <input type="text" id="ft-wmtext" maxlength="60" autocomplete="off">
          <label for="ft-wmpos"></label>
          <select id="ft-wmpos"><option value="br" selected></option><option value="mid"></option><option value="tile"></option></select>
        </div>
        <canvas class="ft-wmprev" hidden></canvas>
        <div class="row"><button type="button" class="btn ghost" data-act="add-wm"></button><button type="button" class="btn" data-act="mark"></button></div>
      </div>
      <div class="ft-pane" data-pane="zip" hidden>
        <p class="muted small" data-k="zp-about"></p>
        <ul class="ft-list" data-list="zp"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="add-zp"></button><button type="button" class="btn" data-act="zip"></button></div>
        <div class="row"><button type="button" class="btn ghost" data-act="unzip"></button></div>
      </div>
      <div class="ft-pane" data-pane="lock" hidden>
        <p class="muted small" data-k="lk-about"></p>
        <ul class="ft-list" data-list="lk"></ul>
        <div class="ft-opts">
          <label for="ft-lkpw"></label>
          <input type="password" id="ft-lkpw" maxlength="128" autocomplete="new-password">
        </div>
        <label class="ft-check small"><input type="checkbox" id="ft-lkshow"> <span data-k="lk-show"></span></label>
        <div class="row"><button type="button" class="btn ghost" data-act="add-lk"></button><button type="button" class="btn" data-act="lock"></button><button type="button" class="btn ghost" data-act="unlock"></button></div>
      </div>
      <div class="ft-pane" data-pane="join" hidden>
        <p class="muted small" data-k="jn-about"></p>
        <ul class="ft-list" data-list="jn"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="add-jn"></button><button type="button" class="btn" data-act="join"></button></div>
      </div>
      <div class="ft-pane" data-pane="vfix" hidden>
        <p class="muted small" data-k="vf-about"></p>
        <p class="small ft-vfname" hidden></p>
        <div class="ft-opts">
          <label for="ft-vfrot"></label>
          <select id="ft-vfrot"><option value="0" selected></option><option value="90"></option><option value="180"></option><option value="270"></option></select>
        </div>
        <label class="ft-check"><input type="checkbox" id="ft-vfmute"> <span data-k="vf-mute"></span></label>
        <div class="row"><button type="button" class="btn ghost" data-act="add-vf"></button><button type="button" class="btn" data-act="vfix"></button></div>
      </div>
      <div class="ft-pane" data-pane="ptext" hidden>
        <p class="muted small" data-k="pt-about"></p>
        <p class="small ft-ptname" hidden></p>
        <div class="ft-ptbox" hidden><textarea class="ft-ptext" readonly></textarea><div class="row"><button type="button" class="btn ghost" data-act="pt-copy"></button></div></div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pt"></button><button type="button" class="btn" data-act="ptext"></button></div>
      </div>
      <div class="ft-pane" data-pane="rename" hidden>
        <p class="muted small" data-k="rn-about"></p>
        <ul class="ft-list" data-list="rn"></ul>
        <div class="ft-opts">
          <label for="ft-rnname"></label>
          <input type="text" id="ft-rnname" maxlength="80" autocomplete="off">
        </div>
        <label class="ft-check"><input type="checkbox" id="ft-rnnum" checked> <span data-k="rn-num"></span></label>
        <div class="row"><button type="button" class="btn ghost" data-act="add-rn"></button><button type="button" class="btn" data-act="rename"></button></div>
      </div>
      <div class="ft-pane" data-pane="snd" hidden>
        <p class="muted small" data-k="sd-about"></p>
        <div class="ft-sdbox" hidden>
          <audio class="ft-aud" controls preload="metadata"></audio>
          <div class="ft-cut">
            <label for="ft-sdstart"></label><input id="ft-sdstart" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="sdset-start"></button>
            <label for="ft-sdend"></label><input id="ft-sdend" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="sdset-end"></button>
          </div>
          <p class="small ft-sdlen"></p>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-sd"></button><button type="button" class="btn" data-act="sd-trim"></button></div>
      </div>
      <div class="ft-pane" data-pane="speed" hidden>
        <p class="muted small" data-k="sp-about"></p>
        <p class="small ft-spname" hidden></p>
        <div class="ft-opts">
          <label for="ft-spx"></label>
          <select id="ft-spx"><option value="0.25">0.25×</option><option value="0.5">0.5×</option><option value="0.75">0.75×</option><option value="1.5">1.5×</option><option value="2" selected>2×</option><option value="3">3×</option><option value="4">4×</option></select>
        </div>
        <label class="ft-check"><input type="checkbox" id="ft-spsnd" checked> <span data-k="sp-snd"></span></label>
        <div class="row"><button type="button" class="btn ghost" data-act="add-sp"></button><button type="button" class="btn" data-act="speed"></button></div>
      </div>
      <div class="ft-pane" data-pane="frame" hidden>
        <p class="muted small" data-k="fr-about"></p>
        <div class="ft-frbox" hidden>
          <video class="ft-fvid" controls playsinline preload="auto" muted></video>
          <div class="ft-frstep"><button type="button" class="btn ghost small" data-act="fr-back">−⅒ s</button><button type="button" class="btn ghost small" data-act="fr-fwd">+⅒ s</button></div>
          <div class="ft-opts">
            <label for="ft-frfmt"></label>
            <select id="ft-frfmt"><option value="image/jpeg" selected>JPEG</option><option value="image/png">PNG</option></select>
          </div>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-fr"></button><button type="button" class="btn" data-act="frame"></button></div>
      </div>
      <div class="ft-pane" data-pane="show" hidden>
        <p class="muted small" data-k="ss-about"></p>
        <ul class="ft-list" data-list="ss"></ul>
        <div class="ft-opts">
          <label for="ft-sssec"></label>
          <select id="ft-sssec"><option value="2"></option><option value="3" selected></option><option value="5"></option><option value="8"></option></select>
          <label for="ft-ssshape"></label>
          <select id="ft-ssshape"><option value="wide" selected></option><option value="tall"></option><option value="sq"></option></select>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-ss"></button><button type="button" class="btn" data-act="show"></button></div>
      </div>
      <div class="ft-pane" data-pane="txpdf" hidden>
        <p class="muted small" data-k="tx-about"></p>
        <p class="small"><button type="button" class="btn ghost small" data-act="office-pdf"></button></p>
        <textarea class="ft-tx" id="ft-tx" maxlength="200000"></textarea>
        <div class="ft-opts">
          <label for="ft-txname"></label>
          <input type="text" id="ft-txname" maxlength="80" autocomplete="off">
          <label for="ft-txsize"></label>
          <select id="ft-txsize"><option value="a4" selected>A4</option><option value="letter">Letter</option></select>
          <label for="ft-txfont"></label>
          <select id="ft-txfont"><option value="10"></option><option value="12" selected></option><option value="16"></option></select>
        </div>
        <div class="row"><button type="button" class="btn" data-act="txpdf"></button></div>
      </div>
      <div class="ft-pane" data-pane="form" hidden>
        <p class="muted small" data-k="fm-about"></p>
        <p class="small ft-fmname" hidden></p>
        <div class="ft-fields"></div>
        <label class="ft-check ft-fmflatrow" hidden><input type="checkbox" id="ft-fmflat"> <span data-k="fm-flat"></span></label>
        <div class="row"><button type="button" class="btn ghost" data-act="add-fm"></button><button type="button" class="btn" data-act="form"></button></div>
      </div>
      <div class="ft-pane" data-pane="pnum" hidden>
        <p class="muted small" data-k="pn-about"></p>
        <p class="small ft-pnname" hidden></p>
        <div class="ft-opts">
          <label for="ft-pnpos"></label>
          <select id="ft-pnpos"><option value="bc" selected></option><option value="br"></option><option value="bl"></option><option value="tc"></option><option value="tr"></option></select>
          <label for="ft-pnfmt"></label>
          <select id="ft-pnfmt"><option value="n" selected>1, 2, 3</option><option value="of"></option><option value="slash">1 / 9</option><option value="none"></option></select>
          <label for="ft-pnstart"></label>
          <input type="number" id="ft-pnstart" min="0" max="99999" step="1" value="1">
          <label for="ft-pntext"></label>
          <input type="text" id="ft-pntext" maxlength="120" autocomplete="off">
          <label for="ft-pnsize"></label>
          <select id="ft-pnsize"><option value="9"></option><option value="11" selected></option><option value="14"></option></select>
        </div>
        <label class="ft-check"><input type="checkbox" id="ft-pnskip"> <span data-k="pn-skip"></span></label>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pn"></button><button type="button" class="btn" data-act="pnum"></button></div>
      </div>
      <div class="ft-pane" data-pane="fit" hidden>
        <p class="muted small" data-k="ft-about"></p>
        <p class="small ft-fitname" hidden></p>
        <div class="ft-opts">
          <label for="ft-fitmb"></label>
          <select id="ft-fitmb"><option value="8">8 MB</option><option value="10">10 MB</option><option value="16"></option><option value="25" selected></option><option value="50">50 MB</option><option value="100">100 MB</option></select>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-fit"></button><button type="button" class="btn" data-act="fit"></button></div>
      </div>
      <div class="ft-pane" data-pane="bg" hidden>
        <p class="muted small" data-k="bg-about"></p>
        <ul class="ft-list" data-list="bgp"></ul>
        <div class="ft-opts">
          <label for="ft-bgfill"></label>
          <select id="ft-bgfill"><option value="none" selected></option><option value="#ffffff"></option><option value="#000000"></option><option value="blur"></option><option value="colour"></option><option value="photo"></option></select>
          <input type="color" id="ft-bgcolour" value="#4f8ef7" hidden>
          <button type="button" class="btn ghost small" data-act="bgpic-pick" hidden></button>
        </div>
        <canvas class="ft-bgprev" hidden></canvas>
        <p class="muted small" data-k="bg-first"></p>
        <div class="row"><button type="button" class="btn ghost" data-act="add-bg"></button><button type="button" class="btn" data-act="bg"></button></div>
      </div>
      <div class="ft-pane" data-pane="faces" hidden>
        <p class="muted small" data-k="fc-about"></p>
        <ul class="ft-list" data-list="fcp"></ul>
        <label class="ft-check"><input type="checkbox" id="ft-fcface" checked> <span></span></label>
        <label class="ft-check"><input type="checkbox" id="ft-fcplate" checked> <span></span></label>
        <canvas class="ft-s3prev" data-k="fc-prev" hidden></canvas>
        <p class="muted small" data-k="s3-first"></p>
        <div class="row"><button type="button" class="btn ghost" data-act="add-fc"></button><button type="button" class="btn" data-act="faces"></button></div>
      </div>
      <div class="ft-pane" data-pane="sharp" hidden>
        <p class="muted small" data-k="sh-about"></p>
        <p class="small ft-shname" hidden></p>
        <canvas class="ft-s3prev" data-k="sh-prev" hidden></canvas>
        <p class="muted small" data-k="s3-first"></p>
        <div class="row"><button type="button" class="btn ghost" data-act="add-sh"></button><button type="button" class="btn" data-act="sharp"></button></div>
      </div>
      <div class="ft-pane" data-pane="clean" hidden>
        <p class="muted small" data-k="cn-about"></p>
        <p class="small ft-cnname" hidden></p>
        <div class="row"><button type="button" class="btn ghost" data-act="add-cn"></button><button type="button" class="btn" data-act="clean"></button></div>
      </div>
      <div class="ft-pane" data-pane="split" hidden>
        <p class="muted small" data-k="sv-about"></p>
        <p class="small ft-svname" hidden></p>
        <div class="ft-opts">
          <label for="ft-svlen"></label>
          <select id="ft-svlen"><option value="15"></option><option value="30"></option><option value="60" selected></option><option value="90"></option></select>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-sv"></button><button type="button" class="btn" data-act="split"></button></div>
      </div>
      <div class="ft-pane" data-pane="dupes" hidden>
        <p class="muted small" data-k="dp-about"></p>
        <p class="small ft-dpname" hidden></p>
        <div class="row"><button type="button" class="btn ghost" data-act="add-dp"></button><button type="button" class="btn ghost" data-act="dir-dp" hidden></button><button type="button" class="btn" data-act="dupes"></button></div>
        <div class="ft-dupes" hidden></div>
        <div class="row" data-k="dp-done" hidden><button type="button" class="btn" data-act="dp-keep"></button><button type="button" class="btn ghost" data-act="dp-move" hidden></button></div>
      </div>
      <div class="ft-pane" data-pane="passport" hidden>
        <p class="muted small" data-k="pp-about"></p>
        <p class="small ft-ppname" hidden></p>
        <div class="ft-opts">
          <label for="ft-ppsize"></label>
          <select id="ft-ppsize"></select>
          <label for="ft-ppbg"></label>
          <select id="ft-ppbg"><option value="#ffffff"></option><option value="#eef0f2"></option><option value="#dfeaf6"></option></select>
        </div>
        <canvas class="ft-ppprev" hidden></canvas>
        <div class="ft-ppadj" hidden>
          <label for="ft-ppzoom"></label><input type="range" id="ft-ppzoom" min="0.8" max="1.25" step="0.01" value="1">
          <label for="ft-ppup"></label><input type="range" id="ft-ppup" min="-0.15" max="0.15" step="0.01" value="0">
        </div>
        <p class="muted small" data-k="pp-rules"></p>
        <p class="muted small" data-k="s3-first"></p>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pp"></button><button type="button" class="btn" data-act="passport"></button></div>
      </div>
      <div class="ft-pane" data-pane="idcopy" hidden>
        <p class="muted small" data-k="ic-about"></p>
        <div class="ft-icsides">
          <div class="ft-icside" data-side="front"><b></b><canvas class="ft-iced" hidden></canvas><div class="row"><button type="button" class="btn ghost" data-act="ic-pick" data-side="front"></button><button type="button" class="btn ghost small" data-act="ic-turn" data-side="front" hidden></button></div></div>
          <div class="ft-icside" data-side="back"><b></b><canvas class="ft-iced" hidden></canvas><div class="row"><button type="button" class="btn ghost" data-act="ic-pick" data-side="back"></button><button type="button" class="btn ghost small" data-act="ic-turn" data-side="back" hidden></button><button type="button" class="btn ghost small" data-act="ic-x" data-side="back" hidden></button></div></div>
        </div>
        <p class="muted small" data-k="ic-drag" hidden></p>
        <div class="ft-opts">
          <label for="ft-iccard"></label>
          <select id="ft-iccard"><option value="card" selected></option><option value="passport"></option></select>
          <label for="ft-icpaper"></label>
          <select id="ft-icpaper"><option value="a4" selected>A4</option><option value="letter">Letter</option></select>
          <label for="ft-icsize"></label>
          <select id="ft-icsize"><option value="real" selected></option><option value="big"></option></select>
          <label for="ft-ictone"></label>
          <select id="ft-ictone"><option value="color" selected></option><option value="grey"></option><option value="bw"></option></select>
        </div>
        <p class="muted small" data-k="ic-here"></p>
        <div class="row"><button type="button" class="btn" data-act="idcopy"></button></div>
      </div>
      <div class="ft-pane" data-pane="small" hidden>
        <p class="muted small" data-k="small-about"></p>
        <p class="small ft-smname" hidden></p>
        <div class="ft-opts">
          <label for="ft-smq"></label>
          <select id="ft-smq"><option value="strong"></option><option value="medium" selected></option><option value="light"></option></select>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-small"></button><button type="button" class="btn" data-act="shrink"></button></div>
      </div>
      <div class="ft-pane" data-pane="collage" hidden>
        <p class="muted small" data-k="cl-about"></p>
        <ul class="ft-list" data-list="cl"></ul>
        <div class="ft-opts">
          <label for="ft-clshape"></label>
          <select id="ft-clshape"><option value="sq"></option><option value="tall"></option><option value="wide"></option></select>
          <label for="ft-clgap"></label>
          <select id="ft-clgap"><option value="white"></option><option value="black"></option><option value="none"></option></select>
        </div>
        <canvas class="ft-clprev" hidden></canvas>
        <div class="row"><button type="button" class="btn ghost" data-act="add-cl"></button><button type="button" class="btn" data-act="collage"></button></div>
      </div>
      <div class="ft-pane" data-pane="pdf">
        <p class="muted small" data-k="pdf-about"></p>
        <ul class="ft-list" data-list="pdf"></ul>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pdf"></button><button type="button" class="btn" data-act="merge"></button></div>
      </div>
      <div class="ft-pane" data-pane="pic" hidden>
        <p class="muted small" data-k="pic-about"></p>
        <ul class="ft-list" data-list="pic"></ul>
        <div class="ft-opts">
          <label for="ft-max"></label>
          <select id="ft-max"><option value="3840">3840 px (4K)</option><option value="2560">2560 px</option><option value="1920" selected>1920 px (Full HD)</option><option value="1280">1280 px</option><option value="800">800 px</option><optgroup data-k="pic-exact"><option value="x1080x1080"></option><option value="x1080x1350"></option><option value="x1080x1920"></option><option value="x1280x720"></option><option value="x1920x1080"></option><option value="x1200x630"></option></optgroup></select>
          <label for="ft-fit2" hidden></label>
          <select id="ft-fit2" hidden><option value="fill" selected></option><option value="blur"></option><option value="white"></option></select>
          <label for="ft-fmt"></label>
          <select id="ft-fmt"><option value="same"></option><option value="image/jpeg">JPEG</option><option value="image/webp">WebP</option><option value="image/png">PNG</option></select>
          <label for="ft-q"></label>
          <input id="ft-q" type="range" min="50" max="95" step="5" value="85">
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pic"></button><button type="button" class="btn" data-act="resize"></button></div>
      </div>
      <div class="ft-pane" data-pane="vid" hidden>
        <p class="muted small" data-k="vid-about"></p>
        <div class="ft-vbox" hidden>
          <video class="ft-vid" controls playsinline preload="metadata"></video>
          <div class="ft-cut">
            <label for="ft-start"></label><input id="ft-start" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="set-start"></button>
            <label for="ft-end"></label><input id="ft-end" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="set-end"></button>
          </div>
          <p class="small ft-len"></p>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-vid"></button><button type="button" class="btn" data-act="trim"></button></div>
      </div>
      <div class="ft-pane" data-pane="pages" hidden>
        <p class="muted small" data-k="pages-about"></p>
        <p class="small ft-pgname" hidden></p>
        <div class="ft-pages"></div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-pages"></button><button type="button" class="btn" data-act="pg-save"></button><button type="button" class="btn ghost" data-act="pg-split"></button></div>
      </div>
      <div class="ft-pane" data-pane="gif" hidden>
        <p class="muted small" data-k="gif-about"></p>
        <div class="ft-gbox" hidden>
          <video class="ft-gvid" controls playsinline preload="auto" muted></video>
          <div class="ft-cut">
            <label for="ft-gstart"></label><input id="ft-gstart" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="gset-start"></button>
            <label for="ft-gend"></label><input id="ft-gend" type="number" min="0" step="0.1" value="0"><button type="button" class="btn ghost small" data-act="gset-end"></button>
          </div>
          <div class="ft-opts">
            <label for="ft-gmake"></label>
            <select id="ft-gmake"><option value="gif"></option><option value="snd"></option></select>
            <label for="ft-gw"></label>
            <select id="ft-gw"><option value="320">320 px</option><option value="480" selected>480 px</option><option value="640">640 px</option></select>
          </div>
          <p class="small ft-glen"></p>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-gif"></button><button type="button" class="btn" data-act="gif-go"></button></div>
      </div>
      <div class="ft-pane" data-pane="sign" hidden>
        <p class="muted small" data-k="sign-about"></p>
        <div class="ft-sgbox" hidden>
          <p class="small"><b data-k="sign-1"></b></p>
          <canvas class="ft-sgpad" width="800" height="300"></canvas>
          <div class="ft-sgrow"><input type="text" id="ft-sgtype" maxlength="40" autocomplete="name"><button type="button" class="btn ghost small" data-act="sg-clear"></button></div>
          <div class="ft-sgrow"><label><input type="checkbox" id="ft-sgdate"> <span data-k="sign-date"></span></label></div>
          <div class="ft-opts"><label for="ft-sgsize"></label><input id="ft-sgsize" type="range" min="12" max="60" step="2" value="30"></div>
          <p class="small"><b data-k="sign-2"></b></p>
          <canvas class="ft-sgpage"></canvas>
          <div class="ft-sgnav"><button type="button" class="btn ghost small" data-act="sg-prev">←</button><span class="ft-sgn"></span><button type="button" class="btn ghost small" data-act="sg-next">→</button></div>
          <p class="small ft-sgcount"></p>
        </div>
        <div class="row"><button type="button" class="btn ghost" data-act="add-sign"></button><button type="button" class="btn ghost" data-act="sg-undo"></button><button type="button" class="btn" data-act="sg-save"></button></div>
        <p class="small"><button type="button" class="btn ghost small" data-act="sg-ask"></button></p>
      </div>
      <p class="ft-state" role="status" aria-live="polite"></p>
      <div class="ft-out" hidden>
        <h4></h4>
        <ul class="ft-list" data-list="out"></ul>
        <div class="ft-send"><select aria-label=""></select><button type="button" class="btn" data-act="send"></button><button type="button" class="btn ghost" data-act="save"></button></div>
        <div class="ft-more"><button type="button" class="btn ghost" data-act="out-next"></button><button type="button" class="btn ghost" data-act="out-link"></button><button type="button" class="btn ghost" data-act="out-share"></button><button type="button" class="btn ghost" data-act="out-zip"></button></div>
      </div>
      <div class="row"><button type="button" class="btn ghost" data-act="close"></button></div>`;
    $('#ft-title', dlg).textContent = t('File tools');
    $('[data-k=about]', dlg).textContent = t('Get files ready before you send them. Everything happens on this device: nothing is uploaded.');
    $('[data-cat=img] b', dlg).textContent = t('Photos');
    $('[data-cat=av] b', dlg).textContent = t('Video and sound');
    $('[data-cat=file] b', dlg).textContent = t('Files');
    $('.ft-cats', dlg).setAttribute('aria-label', t('File tools'));
    // The tabs in the order of their group
    const tabsEl = $('.ft-tabs', dlg);
    for (const [cat, subs] of Object.entries(SUBS)) {
      for (const [title, names] of subs) {
        // A title for each set (hidden from screen readers: the tablist holds only tabs, each named in full)
        const h = Object.assign(document.createElement('div'), { className: 'ft-sub', textContent: t(title) });
        h.dataset.sub = cat;
        h.setAttribute('aria-hidden', 'true');
        tabsEl.appendChild(h);
        for (const name of names) {
          const b = $(`[data-tab=${name}]`, dlg);
          b.dataset.ic = ICONS[name] || '•';
          tabsEl.appendChild(b);
        }
      }
    }
    $('[data-tab=pdf]', dlg).textContent = t('Merge PDFs');
    $('[data-tab=pic]', dlg).textContent = t('Resize pictures');
    $('[data-tab=vid]', dlg).textContent = t('Trim a video');
    $('[data-tab=pages]', dlg).textContent = t('PDF pages');
    $('[data-tab=gif]', dlg).textContent = t('Video to GIF or sound');
    $('[data-tab=sign]', dlg).textContent = t('Sign a PDF');
    $('[data-tab=small]', dlg).textContent = t('Make a PDF smaller');
    $('[data-tab=collage]', dlg).textContent = t('Photo collage');
    $('[data-k=small-about]', dlg).textContent = t('Make a big PDF smaller so it sends and emails faster. Choose how strong.');
    $('label[for=ft-smq]', dlg).textContent = t('How much smaller');
    $('#ft-smq option[value=strong]', dlg).textContent = t('Smallest (pictures less sharp)');
    $('#ft-smq option[value=medium]', dlg).textContent = t('Medium (good for most)');
    $('#ft-smq option[value=light]', dlg).textContent = t('A little (sharpest)');
    $('[data-act=add-small]', dlg).textContent = t('Choose a PDF');
    $('[data-act=shrink]', dlg).textContent = t('Make it smaller');
    $('[data-k=cl-about]', dlg).textContent = t('Put 2 to 9 photos together in one picture.');
    $('label[for=ft-clshape]', dlg).textContent = t('Shape');
    $('#ft-clshape option[value=sq]', dlg).textContent = t('Square');
    $('#ft-clshape option[value=tall]', dlg).textContent = t('Tall');
    $('#ft-clshape option[value=wide]', dlg).textContent = t('Wide');
    $('label[for=ft-clgap]', dlg).textContent = t('Border');
    $('#ft-clgap option[value=white]', dlg).textContent = t('White border');
    $('#ft-clgap option[value=black]', dlg).textContent = t('Black border');
    $('#ft-clgap option[value=none]', dlg).textContent = t('No border');
    $('[data-act=add-cl]', dlg).textContent = t('Choose pictures');
    $('[data-act=collage]', dlg).textContent = t('Make the collage');
    for (const id of ['#ft-clshape', '#ft-clgap']) $(id, dlg).onchange = () => paintCollage();
    $('[data-tab=topdf]', dlg).textContent = t('Photos to PDF');
    $('[data-tab=topics]', dlg).textContent = t('PDF to pictures');
    $('[data-tab=mark]', dlg).textContent = t('Watermark');
    $('[data-k=tp-about]', dlg).textContent = t('Choose photos you already have and put them in order. They become one PDF, one photo on each page.');
    $('label[for=ft-tpsize]', dlg).textContent = t('Page size');
    $('#ft-tpsize option[value=a4]', dlg).textContent = 'A4';
    $('#ft-tpsize option[value=letter]', dlg).textContent = 'Letter';
    $('#ft-tpsize option[value=fit]', dlg).textContent = t('Same as the photo');
    $('[data-act=add-tp]', dlg).textContent = t('Choose pictures');
    $('[data-act=topdf]', dlg).textContent = t('Make the PDF');
    $('[data-k=ti-about]', dlg).textContent = t('Choose a PDF: each page becomes a picture you can send or save.');
    $('label[for=ft-tifmt]', dlg).textContent = t('Format');
    $('[data-act=add-ti]', dlg).textContent = t('Choose a PDF');
    $('[data-act=topics]', dlg).textContent = t('Make pictures');
    $('[data-k=wm-about]', dlg).textContent = t('Write your name or a short text on photos before you send them.');
    $('label[for=ft-wmtext]', dlg).textContent = t('Text');
    $('#ft-wmtext', dlg).placeholder = t('For example: © Your name');
    $('label[for=ft-wmpos]', dlg).textContent = t('Where');
    $('#ft-wmpos option[value=br]', dlg).textContent = t('Bottom corner');
    $('#ft-wmpos option[value=mid]', dlg).textContent = t('Middle');
    $('#ft-wmpos option[value=tile]', dlg).textContent = t('Across the whole photo');
    $('[data-act=add-wm]', dlg).textContent = t('Choose pictures');
    $('[data-act=mark]', dlg).textContent = t('Add the watermark');
    $('#ft-wmtext', dlg).oninput = () => paintMark();
    $('#ft-wmpos', dlg).onchange = () => paintMark();
    $('[data-tab=zip]', dlg).textContent = t('ZIP files');
    $('[data-tab=lock]', dlg).textContent = t('Lock with a password');
    $('[data-tab=join]', dlg).textContent = t('Join videos');
    $('[data-tab=vfix]', dlg).textContent = t('Turn or mute a video');
    $('[data-tab=ptext]', dlg).textContent = t('PDF to text');
    $('[data-tab=rename]', dlg).textContent = t('Rename files');
    $('[data-k=zp-about]', dlg).textContent = t('Pack files into one ZIP before you send them, or open a ZIP to take out the files inside.');
    $('[data-act=add-zp]', dlg).textContent = t('Choose files');
    $('[data-act=zip]', dlg).textContent = t('Make the ZIP');
    $('[data-act=unzip]', dlg).textContent = t('Open a ZIP, RAR, 7z or TAR');
    $('[data-k=lk-about]', dlg).textContent = t('Lock files with a password before you send them. Only someone with the password can open them, here in File tools on any device.');
    $('label[for=ft-lkpw]', dlg).textContent = t('Password');
    $('[data-k=lk-show]', dlg).textContent = t('Show password');
    $('#ft-lkshow', dlg).onchange = (e) => { $('#ft-lkpw', dlg).type = e.target.checked ? 'text' : 'password'; };
    $('#ft-lkpw', dlg).oninput = () => paint();
    $('[data-act=add-lk]', dlg).textContent = t('Choose files');
    $('[data-act=lock]', dlg).textContent = t('Lock');
    $('[data-act=unlock]', dlg).textContent = t('Open locked files');
    $('[data-k=jn-about]', dlg).textContent = t('Put videos one after another in one video. Put them in order first.');
    $('[data-act=add-jn]', dlg).textContent = t('Choose videos');
    $('[data-act=join]', dlg).textContent = t('Join the videos');
    $('[data-k=vf-about]', dlg).textContent = t('Turn a video that was filmed sideways, or take its sound away.');
    $('label[for=ft-vfrot]', dlg).textContent = t('Turn');
    $('#ft-vfrot option[value="0"]', dlg).textContent = t('Don\'t turn');
    $('#ft-vfrot option[value="90"]', dlg).textContent = t('To the right (90°)');
    $('#ft-vfrot option[value="180"]', dlg).textContent = t('Upside down (180°)');
    $('#ft-vfrot option[value="270"]', dlg).textContent = t('To the left (90°)');
    $('[data-k=vf-mute]', dlg).textContent = t('Remove the sound');
    for (const id of ['#ft-vfrot', '#ft-vfmute']) $(id, dlg).onchange = () => paint();
    $('[data-act=add-vf]', dlg).textContent = t('Choose a video');
    $('[data-act=vfix]', dlg).textContent = t('Save the video');
    $('[data-k=pt-about]', dlg).textContent = t('Take the text out of a PDF to copy it or send it as a text file.');
    $('.ft-ptext', dlg).setAttribute('aria-label', t('PDF to text'));
    $('[data-act=pt-copy]', dlg).textContent = t('Copy text');
    $('[data-act=add-pt]', dlg).textContent = t('Choose a PDF');
    $('[data-act=ptext]', dlg).textContent = t('Get the text');
    $('[data-k=rn-about]', dlg).textContent = t('Give files new names before you send them. What is inside them doesn\'t change.');
    $('label[for=ft-rnname]', dlg).textContent = t('New name');
    $('#ft-rnname', dlg).placeholder = t('For example: Trip');
    $('#ft-rnname', dlg).oninput = () => paintRename();
    $('[data-k=rn-num]', dlg).textContent = t('Add numbers (1, 2, 3…)');
    $('#ft-rnnum', dlg).onchange = () => paintRename();
    $('[data-act=add-rn]', dlg).textContent = t('Choose files');
    $('[data-act=rename]', dlg).textContent = t('Rename');
    $('[data-tab=snd]', dlg).textContent = t('Trim a sound');
    $('[data-tab=speed]', dlg).textContent = t('Video speed');
    $('[data-tab=frame]', dlg).textContent = t('Photo from a video');
    $('[data-tab=show]', dlg).textContent = t('Photos to a video');
    $('[data-tab=txpdf]', dlg).textContent = t('Text to PDF');
    $('[data-k=sd-about]', dlg).textContent = t('Keep only the part of a song, voice note or recording you need: play it, then set where it starts and ends.');
    $('label[for=ft-sdstart]', dlg).textContent = t('Start (seconds)');
    $('label[for=ft-sdend]', dlg).textContent = t('End (seconds)');
    $('[data-act=sdset-start]', dlg).textContent = t('Start here');
    $('[data-act=sdset-end]', dlg).textContent = t('End here');
    for (const id of ['#ft-sdstart', '#ft-sdend']) $(id, dlg).oninput = () => paintSound();
    $('[data-act=add-sd]', dlg).textContent = t('Choose a sound');
    $('[data-act=sd-trim]', dlg).textContent = t('Trim');
    $('[data-k=sp-about]', dlg).textContent = t('Make a video faster, or slower for slow motion.');
    $('label[for=ft-spx]', dlg).textContent = t('Speed');
    $('[data-k=sp-snd]', dlg).textContent = t('Keep the sound (it plays faster or slower too)');
    $('[data-act=add-sp]', dlg).textContent = t('Choose a video');
    $('[data-act=speed]', dlg).textContent = t('Change the speed');
    $('[data-k=fr-about]', dlg).textContent = t('Play a video, stop at the moment you want, and save it as a photo. Do it again for more photos.');
    $('[data-act=fr-back]', dlg).setAttribute('aria-label', t('Back a little'));
    $('[data-act=fr-fwd]', dlg).setAttribute('aria-label', t('Forward a little'));
    $('label[for=ft-frfmt]', dlg).textContent = t('Format');
    $('[data-act=add-fr]', dlg).textContent = t('Choose a video');
    $('[data-act=frame]', dlg).textContent = t('Save this moment as a photo');
    $('[data-k=ss-about]', dlg).textContent = t('Choose photos and put them in order. They become a video, each photo on screen for a few seconds, one fading into the next.');
    $('label[for=ft-sssec]', dlg).textContent = t('Each photo');
    for (const o of $('#ft-sssec', dlg).options) o.textContent = t('{n} s', { n: o.value });
    $('label[for=ft-ssshape]', dlg).textContent = t('Shape');
    $('#ft-ssshape option[value=wide]', dlg).textContent = t('Wide');
    $('#ft-ssshape option[value=tall]', dlg).textContent = t('Tall');
    $('#ft-ssshape option[value=sq]', dlg).textContent = t('Square');
    $('[data-act=add-ss]', dlg).textContent = t('Choose pictures');
    $('[data-act=show]', dlg).textContent = t('Make the video');
    $('[data-k=tx-about]', dlg).textContent = t('Type or paste text and get it as a PDF.');
    $('#ft-tx', dlg).setAttribute('aria-label', t('Text'));
    $('#ft-tx', dlg).placeholder = t('Type or paste text here');
    $('#ft-tx', dlg).oninput = () => paint();
    $('label[for=ft-txname]', dlg).textContent = t('Name');
    $('#ft-txname', dlg).placeholder = t('Text');
    $('label[for=ft-txsize]', dlg).textContent = t('Page size');
    $('label[for=ft-txfont]', dlg).textContent = t('Text size');
    $('#ft-txfont option[value="10"]', dlg).textContent = t('Smaller');
    $('#ft-txfont option[value="12"]', dlg).textContent = t('Normal');
    $('#ft-txfont option[value="16"]', dlg).textContent = t('Large');
    $('[data-act=txpdf]', dlg).textContent = t('Make the PDF');
    // Fill in a PDF form, Page numbers, Fit a video to a size, Remove a photo's background (2026-12-09)
    $('[data-tab=form]', dlg).textContent = t('Fill in a PDF form');
    $('[data-tab=pnum]', dlg).textContent = t('Page numbers');
    $('[data-tab=fit]', dlg).textContent = t('Fit a video to a size');
    $('[data-tab=bg]', dlg).textContent = t('Remove the background');
    // Blur faces and number plates, Sharpen and enlarge a photo, Clean up the sound (2026-12-14, super3.js)
    $('[data-tab=faces]', dlg).textContent = t('Blur faces and number plates');
    $('[data-tab=sharp]', dlg).textContent = t('Sharpen and enlarge a photo');
    $('[data-tab=clean]', dlg).textContent = t('Clean up the sound');
    $('[data-k=fc-about]', dlg).textContent = t('Before you share a photo, cover every face and car number plate in it with big squares, found for you. Check the result: something very small or turned away can be missed.');
    $('#ft-fcface + span', dlg).textContent = t('Faces');
    $('#ft-fcplate + span', dlg).textContent = t('Number plates');
    for (const id of ['#ft-fcface', '#ft-fcplate']) $(id, dlg).onchange = () => paint();
    $('[data-act=add-fc]', dlg).textContent = t('Choose pictures');
    $('[data-act=faces]', dlg).textContent = t('Blur them');
    $('[data-k=sh-about]', dlg).textContent = t('Make a small, old or blurry photo sharper and four times bigger. Best for small photos: a big one is first made smaller, so it doesn\'t take too long.');
    $('[data-act=add-sh]', dlg).textContent = t('Choose a photo');
    $('[data-act=sharp]', dlg).textContent = t('Make it sharper');
    $('[data-k=cn-about]', dlg).textContent = t('Take the steady background noise (fans, traffic, wind, hum) out of a voice recording or a video\'s sound. A video keeps its picture as it is.');
    $('[data-act=add-cn]', dlg).textContent = t('Choose a recording or video');
    $('[data-act=clean]', dlg).textContent = t('Clean up the sound');
    // Split a video, Find duplicate photos, Passport photo, open RAR / 7z / TAR (2026-12-15, super4.js)
    $('[data-tab=split]', dlg).textContent = t('Split a video for Status');
    $('[data-tab=dupes]', dlg).textContent = t('Find duplicate photos');
    $('[data-tab=passport]', dlg).textContent = t('Passport photo');
    $('[data-k=sv-about]', dlg).textContent = t('Cut a long video into parts one after the other, each short enough for WhatsApp Status, Instagram Stories or TikTok.');
    $('label[for=ft-svlen]', dlg).textContent = t('Each part');
    for (const o of $('#ft-svlen', dlg).options) o.textContent = t('{n} seconds', { n: o.value });
    $('[data-act=add-sv]', dlg).textContent = t('Choose a video');
    $('[data-act=split]', dlg).textContent = t('Split it');
    $('[data-k=dp-about]', dlg).textContent = t('Finds the same photo saved twice and photos that look almost the same, keeps the sharpest one of each, and lists blurry photos. Tap a photo to keep it or not.');
    $('[data-act=add-dp]', dlg).textContent = t('Choose photos');
    $('[data-act=dir-dp]', dlg).textContent = t('Choose a folder');
    $('[data-act=dupes]', dlg).textContent = t('Look for them');
    $('[data-act=dp-keep]', dlg).textContent = t('Keep only the ones ticked');
    $('[data-act=dp-move]', dlg).textContent = t('Move the others to a folder');
    $('[data-k=pp-about]', dlg).textContent = t('A passport or ID photo from any photo: cut to the right size with the head at the right height, on a plain background, plus a sheet of copies to print on 10 × 15 cm photo paper.');
    $('label[for=ft-ppsize]', dlg).textContent = t('Size');
    $('label[for=ft-ppbg]', dlg).textContent = t('Background');
    const bgNames = [t('White'), t('Light grey'), t('Light blue')];
    [...$('#ft-ppbg', dlg).options].forEach((o, i) => { o.textContent = bgNames[i]; });
    $('#ft-ppsize', dlg).replaceChildren(...Object.entries(PASSPORT_SIZES).map(([k, v]) => Object.assign(document.createElement('option'), { value: k, textContent: t(v) })));
    $('label[for=ft-ppzoom]', dlg).textContent = t('Head size');
    $('label[for=ft-ppup]', dlg).textContent = t('Up or down');
    $('[data-k=pp-rules]', dlg).textContent = t('Use a photo taken straight on, in even light, with a plain face and no glasses glare. Check your country\'s rules before you print.');
    $('[data-act=add-pp]', dlg).textContent = t('Choose a photo');
    $('[data-act=passport]', dlg).textContent = t('Make the passport photo');
    for (const id of ['#ft-ppsize', '#ft-ppbg', '#ft-ppzoom', '#ft-ppup']) $(id, dlg).oninput = () => passportPreview();
    // ID card copy (2026-12-15, super5.js)
    $('[data-tab=idcopy]', dlg).textContent = t('ID card copy');
    for (const [n, label] of Object.entries(S6_TABS)) $(`[data-tab=${n}]`, dlg).textContent = t(label);
    $('[data-k=ic-about]', dlg).textContent = t('Copy an ID card, a driving licence or a bank card: take a photo of the front and of the back, and get both on one page, straightened and at their real size, ready to print or send as a PDF.');
    $('[data-side=front] b', dlg).textContent = t('Front of the card');
    $('[data-side=back] b', dlg).textContent = t('Back of the card (optional)');
    for (const b of dlg.querySelectorAll('[data-act=ic-pick]')) b.textContent = t('Choose or take a photo');
    for (const b of dlg.querySelectorAll('[data-act=ic-turn]')) b.textContent = t('Turn');
    $('[data-act=ic-x]', dlg).textContent = t('Remove');
    $('[data-k=ic-drag]', dlg).textContent = t('Check that the four corners sit on the corners of the card, and drag one if not. The thick line is the top.');
    $('label[for=ft-iccard]', dlg).textContent = t('What it is');
    $('#ft-iccard option[value=card]', dlg).textContent = t('ID card, driving licence or bank card');
    $('#ft-iccard option[value=passport]', dlg).textContent = t('Passport page');
    $('label[for=ft-icpaper]', dlg).textContent = t('Paper');
    $('label[for=ft-icsize]', dlg).textContent = t('Size');
    $('#ft-icsize option[value=real]', dlg).textContent = t('Real size');
    $('#ft-icsize option[value=big]', dlg).textContent = t('Bigger, easier to read');
    $('label[for=ft-ictone]', dlg).textContent = t('Colours');
    $('#ft-ictone option[value=color]', dlg).textContent = t('Colour');
    $('#ft-ictone option[value=grey]', dlg).textContent = t('Grey');
    $('#ft-ictone option[value=bw]', dlg).textContent = t('Black and white');
    $('[data-k=ic-here]', dlg).textContent = t('Everything happens on this device: the photos of your card are not uploaded.');
    $('[data-act=idcopy]', dlg).textContent = t('Make the copy');
    for (const el of dlg.querySelectorAll('[data-k=s3-first]')) el.textContent = t('The first time, about 20 MB is downloaded for this tool. After that it works even offline.');
    $('[data-k=fm-about]', dlg).textContent = t('Type into the boxes of a PDF form and tick its checkboxes, then save the filled PDF.');
    $('[data-k=fm-flat]', dlg).textContent = t('Make the answers part of the page (they can\'t be changed after)');
    $('[data-act=add-fm]', dlg).textContent = t('Choose a PDF');
    $('[data-act=form]', dlg).textContent = t('Save the filled PDF');
    $('[data-k=pn-about]', dlg).textContent = t('Put page numbers on every page of a PDF, and a line of your own text if you want.');
    $('label[for=ft-pnpos]', dlg).textContent = t('Where');
    $('#ft-pnpos option[value=bc]', dlg).textContent = t('Bottom, in the middle');
    $('#ft-pnpos option[value=br]', dlg).textContent = t('Bottom right');
    $('#ft-pnpos option[value=bl]', dlg).textContent = t('Bottom left');
    $('#ft-pnpos option[value=tc]', dlg).textContent = t('Top, in the middle');
    $('#ft-pnpos option[value=tr]', dlg).textContent = t('Top right');
    $('label[for=ft-pnfmt]', dlg).textContent = t('Numbers');
    $('#ft-pnfmt option[value=of]', dlg).textContent = t('Page {n} of {all}', { n: 1, all: 9 });
    $('#ft-pnfmt option[value=none]', dlg).textContent = t('No numbers, only my text');
    $('label[for=ft-pnstart]', dlg).textContent = t('First number');
    $('label[for=ft-pntext]', dlg).textContent = t('Your text');
    $('#ft-pntext', dlg).placeholder = t('Optional, for example: Confidential');
    $('label[for=ft-pnsize]', dlg).textContent = t('Text size');
    $('#ft-pnsize option[value="9"]', dlg).textContent = t('Smaller');
    $('#ft-pnsize option[value="11"]', dlg).textContent = t('Normal');
    $('#ft-pnsize option[value="14"]', dlg).textContent = t('Large');
    $('[data-k=pn-skip]', dlg).textContent = t('Nothing on the first page (a cover)');
    for (const id of ['#ft-pnfmt', '#ft-pntext']) $(id, dlg).oninput = () => paint();
    $('[data-act=add-pn]', dlg).textContent = t('Choose a PDF');
    $('[data-act=pnum]', dlg).textContent = t('Add to the pages');
    $('[data-k=ft-about]', dlg).textContent = t('Make a video small enough for an email or a chat app that has a size limit. Longer videos lose more sharpness.');
    $('label[for=ft-fitmb]', dlg).textContent = t('At most');
    $('#ft-fitmb option[value="16"]', dlg).textContent = t('16 MB (WhatsApp)');
    $('#ft-fitmb option[value="25"]', dlg).textContent = t('25 MB (email, Discord)');
    $('[data-act=add-fit]', dlg).textContent = t('Choose a video');
    $('[data-act=fit]', dlg).textContent = t('Make it fit');
    $('[data-k=bg-about]', dlg).textContent = t('Take away the background behind a person or a thing in a photo. It works best when what you keep stands out clearly.');
    $('label[for=ft-bgfill]', dlg).textContent = t('New background');
    $('#ft-bgfill option[value=none]', dlg).textContent = t('None (see-through PNG)');
    $('#ft-bgfill option[value="#ffffff"]', dlg).textContent = t('On white');
    $('#ft-bgfill option[value="#000000"]', dlg).textContent = t('On black');
    // 2026-12-25: the background blurred (like a phone's portrait mode), any colour or another photo
    $('#ft-bgfill option[value=blur]', dlg).textContent = t('Blurred (portrait look)');
    $('#ft-bgfill option[value=colour]', dlg).textContent = t('A colour I choose');
    $('#ft-bgfill option[value=photo]', dlg).textContent = t('Another photo');
    $('#ft-bgcolour', dlg).setAttribute('aria-label', t('Colour'));
    $('[data-k=bg-first]', dlg).textContent = t('The first time, about 20 MB is downloaded for this tool. After that it works even offline.');
    $('[data-act=add-bg]', dlg).textContent = t('Choose pictures');
    $('[data-act=bg]', dlg).textContent = t('Remove the background');
    $('[data-k=sign-about]', dlg).textContent = t('Put your signature on a PDF: draw it or type your name, then tap the page where it goes.');
    $('[data-k=sign-1]', dlg).textContent = t('1. Draw your signature in the white box, or type your name');
    $('[data-k=sign-2]', dlg).textContent = t('2. Tap the page where it goes (tap again to add it in more places)');
    $('#ft-sgtype', dlg).placeholder = t('Or type your name');
    $('#ft-sgtype', dlg).setAttribute('aria-label', t('Or type your name'));
    $('[data-act=sg-clear]', dlg).textContent = t('Clear');
    $('[data-k=sign-date]', dlg).textContent = t('Add today\'s date under it');
    $('label[for=ft-sgsize]', dlg).textContent = t('Size');
    $('[data-act=sg-prev]', dlg).setAttribute('aria-label', t('Previous page'));
    $('[data-act=sg-next]', dlg).setAttribute('aria-label', t('Next page'));
    $('.ft-sgpage', dlg).setAttribute('aria-label', t('2. Tap the page where it goes (tap again to add it in more places)'));
    $('[data-act=add-sign]', dlg).textContent = t('Choose a PDF');
    $('[data-act=sg-undo]', dlg).textContent = t('Undo');
    $('[data-act=sg-save]', dlg).textContent = t('Save the signed PDF');
    $('[data-act=sg-ask]', dlg).textContent = '✍️ ' + t('Someone else signs it: send a signing link');
    $('[data-act=office-pdf]', dlg).textContent = '📄 ' + t('Word or Excel file to PDF');
    wireSign();
    $('[data-k=pages-about]', dlg).textContent = t('Choose a PDF to turn, move or take out pages, then save it as a new PDF or split it into one PDF per page.');
    $('[data-act=add-pages]', dlg).textContent = t('Choose a PDF');
    $('[data-act=pg-save]', dlg).textContent = t('Save as a new PDF');
    $('[data-act=pg-split]', dlg).textContent = t('Split into pages');
    $('[data-k=gif-about]', dlg).textContent = t('Turn a part of a video (up to 20 seconds) into an animated GIF, or keep only its sound.');
    $('[data-act=add-gif]', dlg).textContent = t('Choose a video');
    $('[data-act=gif-go]', dlg).textContent = t('Make it');
    $('label[for=ft-gstart]', dlg).textContent = t('Start (seconds)');
    $('label[for=ft-gend]', dlg).textContent = t('End (seconds)');
    $('[data-act=gset-start]', dlg).textContent = t('Start here');
    $('[data-act=gset-end]', dlg).textContent = t('End here');
    $('label[for=ft-gmake]', dlg).textContent = t('Make');
    $('#ft-gmake option[value=gif]', dlg).textContent = t('Animated GIF');
    $('#ft-gmake option[value=snd]', dlg).textContent = t('Sound only (M4A)');
    $('label[for=ft-gw]', dlg).textContent = t('Width');
    for (const id of ['#ft-gstart', '#ft-gend', '#ft-gmake']) $(id, dlg).oninput = () => paintGif();
    $('[data-k=vid-about]', dlg).textContent = t('Keep only the part you need: play the video, then set where it starts and ends.');
    $('[data-act=add-vid]', dlg).textContent = t('Choose a video');
    $('[data-act=trim]', dlg).textContent = t('Trim');
    $('label[for=ft-start]', dlg).textContent = t('Start (seconds)');
    $('label[for=ft-end]', dlg).textContent = t('End (seconds)');
    $('[data-act=set-start]', dlg).textContent = t('Start here');
    $('[data-act=set-end]', dlg).textContent = t('End here');
    for (const id of ['#ft-start', '#ft-end']) $(id, dlg).oninput = () => paintCut();
    $('[data-k=pdf-about]', dlg).textContent = t('Choose two or more PDFs and put them in the order you want. They become one PDF.');
    $('[data-k=pic-about]', dlg).textContent = t('Make photos smaller to send them faster. Location and camera details are left out.');
    $('[data-act=add-pdf]', dlg).textContent = t('Choose PDFs');
    $('[data-act=merge]', dlg).textContent = t('Merge into one PDF');
    $('[data-act=add-pic]', dlg).textContent = t('Choose pictures');
    $('[data-act=resize]', dlg).textContent = t('Resize');
    $('label[for=ft-max]', dlg).textContent = t('Longest side');
    // 2026-12-25: exact sizes for posts, Status and thumbnails (the photo fills it, or fits with soft bars)
    $('[data-k=pic-exact]', dlg).label = t('Exact size');
    const EXACT = { x1080x1080: 'Instagram square', x1080x1350: 'Instagram post (4:5)', x1080x1920: 'Status, Stories, Reels (9:16)', x1280x720: 'YouTube thumbnail', x1920x1080: 'Wide (16:9)', x1200x630: 'Link preview, Facebook' };
    for (const [v, name] of Object.entries(EXACT)) { const [w, h] = v.slice(1).split('x'); $(`#ft-max option[value=${v}]`, dlg).textContent = `${t(name)} · ${w}×${h}`; }
    $('label[for=ft-fit2]', dlg).textContent = t('Photo in the shape');
    $('#ft-fit2 option[value=fill]', dlg).textContent = t('Fill it (edges cut)');
    $('#ft-fit2 option[value=blur]', dlg).textContent = t('Whole photo, blurred sides');
    $('#ft-fit2 option[value=white]', dlg).textContent = t('Whole photo, white sides');
    $('label[for=ft-fmt]', dlg).textContent = t('Format');
    $('#ft-fmt option[value=same]', dlg).textContent = t('Same as now');
    $('label[for=ft-q]', dlg).textContent = t('Quality');
    $('.ft-out h4', dlg).textContent = t('Ready');
    $('.ft-send select', dlg).setAttribute('aria-label', t('Send to'));
    $('[data-act=send]', dlg).textContent = t('Send');
    $('[data-act=save]', dlg).textContent = t('Save on this device');
    $('[data-act=out-next]', dlg).textContent = '➜ ' + t('Use in another tool');
    $('[data-act=out-link]', dlg).textContent = '🔗 ' + t('Share files by link');
    $('[data-act=out-share]', dlg).textContent = t('Share');
    $('[data-act=out-zip]', dlg).textContent = '🗜️ ' + t('Save all as ZIP');
    $('[data-act=held-x]', dlg).setAttribute('aria-label', t('Remove'));
    wireDrop();
    $('[data-act=close]', dlg).textContent = t('Close');
    dlg.addEventListener('change', (e) => { if (e.target.id === 'ft-bgfill' || e.target.id === 'ft-max' || e.target.id === 'ft-fit2') paint(); });
    dlg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.tab || b.dataset.recent) {
        showTab(b.dataset.tab || b.dataset.recent);
        if (held) feed();
        // On a phone the tool opens below a long list: bring it up so it is seen at once
        if (b.dataset.tab && matchMedia('(max-width: 600px)').matches) $(`[data-pane=${tab}]`, dlg)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
        return;
      }
      if (b.dataset.act === 'held-x') { held = null; paintHeld(); say(''); return; }
      if (b.dataset.act === 'pv') return previewOut(Number(b.closest('li')?.dataset.i));
      if (b.dataset.act === 'out-next') return chainOut();
      if (b.dataset.act === 'out-link') return linkOut();
      if (b.dataset.act === 'out-share') return shareOut();
      if (b.dataset.act === 'out-zip') return zipOut();
      if (b.dataset.cat) return showTab(lastTab[b.dataset.cat] || CATS[b.dataset.cat][0]);
      const act = b.dataset.act;
      const row = b.closest('li');
      if (row && act) return rowAct(row, act);
      if (act === 'close') dlg.close();
      else if (act === 'add-pdf') pick('application/pdf,.pdf', (fs) => { pdfs = pdfs.concat(fs.filter(isPdf)).slice(0, MAX_FILES); paint(); });
      else if (act === 'add-pic') pick('image/*', (fs) => { pics = pics.concat(fs.filter(isPic)).slice(0, MAX_FILES); paint(); });
      else if (act === 'add-vid') pick('video/*', (fs) => setVideo(fs.find((f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name))));
      else if (act === 'add-gif') pick('video/*', (fs) => setGifVideo(fs.find((f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name))));
      else if (act === 'add-pages') pick('application/pdf,.pdf', (fs) => setPagesPdf(fs.find(isPdf)));
      else if (act === 'gset-start' || act === 'gset-end') {
        const v = $('.ft-gvid', dlg);
        $(act === 'gset-start' ? '#ft-gstart' : '#ft-gend', dlg).value = (Math.round(v.currentTime * 10) / 10).toFixed(1);
        paintGif();
      } else if (act === 'gif-go') makeGif();
      else if (act === 'add-small') pick('application/pdf,.pdf', (fs) => { small = fs.find(isPdf) || small; paint(); })
      else if (act === 'shrink') shrinkPdf();
      else if (act === 'add-cl') pick('image/*', (fs) => { cl = cl.concat(fs.filter(isPic)).slice(0, CL_MAX); paint(); })
      else if (act === 'collage') makeCollage();
      else if (act === 'add-tp') pick('image/*', (fs) => { tp = tp.concat(fs.filter(isPic)).slice(0, TP_MAX); paint(); });
      else if (act === 'topdf') photosToPdf();
      else if (act === 'add-ti') pick('application/pdf,.pdf', (fs) => { ti = fs.find(isPdf) || ti; paint(); });
      else if (act === 'topics') pdfToPictures();
      else if (act === 'add-wm') pick('image/*', (fs) => { wm = wm.concat(fs.filter(isPic)).slice(0, MAX_FILES); paint(); });
      else if (act === 'mark') addWatermark();
      else if (act === 'add-zp') pick('', (fs) => { zp = zp.concat(fs).slice(0, ZIP_MAX_FILES); paint(); });
      else if (act === 'zip') packZip();
      else if (act === 'unzip') pick('.zip,.rar,.7z,.tar,.tgz,.gz,.tbz2,.bz2,.txz,.xz,.cab,.iso,application/zip,application/x-zip-compressed,application/vnd.rar,application/x-7z-compressed,application/x-tar,application/gzip', (fs) => unzipFile(fs[0]));
      else if (act === 'add-sv') pick('video/*,.mp4,.mov,.m4v,.webm,.mkv', (fs) => { spl = fs.find(isVid) || spl; paint(); });
      else if (act === 'split') splitVideo();
      else if (act === 'add-dp') pick('image/*', (fs) => setDupes(fs.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i.test(f.name)).map((file) => ({ file, name: file.name }))));
      else if (act === 'dir-dp') pickDupesFolder();
      else if (act === 'dupes') findDupes();
      else if (act === 'dp-keep') dupesKeep();
      else if (act === 'dp-move') dupesMove();
      else if (act === 'add-pp') pick('image/*', (fs) => setPassport(fs.find((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name))));
      else if (act === 'passport') makePassport();
      else if (act === 'ic-pick') pick('image/*', (fs) => setIdSide(b.dataset.side, fs.find((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif|avif)$/i.test(f.name))));
      else if (act === 'ic-turn') idTurn(b.dataset.side);
      else if (act === 'ic-x') { ic.back = null; paintId(); paint(); }
      else if (act === 'idcopy') makeIdCopy();
      else if (act === 'add-lk') pick('', (fs) => { lk = lk.concat(fs).slice(0, MAX_FILES); paint(); });
      else if (act === 'lock') lockFiles(false);
      else if (act === 'unlock') lockFiles(true);
      else if (act === 'add-jn') pick('video/*', (fs) => { jn = jn.concat(fs.filter((f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name))).slice(0, JOIN_MAX); paint(); });
      else if (act === 'join') joinVideos();
      else if (act === 'add-vf') pick('video/*', (fs) => setFixVideo(fs.find((f) => /^video\//.test(f.type) || /\.(mp4|m4v|mov|webm|mkv)$/i.test(f.name))));
      else if (act === 'vfix') fixVideo();
      else if (act === 'add-pt') pick('application/pdf,.pdf', (fs) => { pt = fs.find(isPdf) || pt; $('.ft-ptbox', dlg).hidden = true; paint(); });
      else if (act === 'ptext') pdfToText();
      else if (act === 'pt-copy') navigator.clipboard?.writeText($('.ft-ptext', dlg).value).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
      else if (act === 'add-rn') pick('', (fs) => { rn = rn.concat(fs).slice(0, MAX_FILES); paint(); });
      else if (act === 'rename') renameFiles();
      else if (act === 'add-sd') pick('audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac', (fs) => setSound(fs.find(isAud) || fs.find(isVid)));
      else if (act === 'sdset-start' || act === 'sdset-end') {
        const a = $('.ft-aud', dlg);
        $(act === 'sdset-start' ? '#ft-sdstart' : '#ft-sdend', dlg).value = (Math.round(a.currentTime * 10) / 10).toFixed(1);
        paintSound();
      } else if (act === 'sd-trim') trimSound();
      else if (act === 'add-sp') pick('video/*', (fs) => { sp = fs.find(isVid) || sp; paint(); });
      else if (act === 'speed') changeSpeed();
      else if (act === 'add-fr') pick('video/*', (fs) => setFrameVideo(fs.find(isVid)));
      else if (act === 'fr-back' || act === 'fr-fwd') { const v = $('.ft-fvid', dlg); v.pause(); v.currentTime = Math.max(0, v.currentTime + (act === 'fr-fwd' ? 0.1 : -0.1)); }
      else if (act === 'frame') grabFrame();
      else if (act === 'add-ss') pick('image/*', (fs) => { ss = ss.concat(fs.filter(isPic)).slice(0, SS_MAX); paint(); showShape(); });
      else if (act === 'show') makeSlideshow();
      else if (act === 'txpdf') textToPdf();
      else if (act === 'add-fm') pick('application/pdf,.pdf', (fs) => setFormPdf(fs.find(isPdf)));
      else if (act === 'form') saveForm();
      else if (act === 'add-pn') pick('application/pdf,.pdf', (fs) => { pn = fs.find(isPdf) || pn; paint(); });
      else if (act === 'pnum') addPageNumbers();
      else if (act === 'add-fit') pick('video/*', (fs) => { fv = fs.find(isVid) || fv; paint(); });
      else if (act === 'fit') fitVideo();
      else if (act === 'add-bg') pick('image/*', (fs) => { bgp = bgp.concat(fs.filter(isPic)).slice(0, BG_MAX); paint(); });
      else if (act === 'bg') removeBackground();
      else if (act === 'bgpic-pick') pick('image/*', (fs) => { const f = fs.find(isPic); if (f) { bgPhoto = f; paint(); } });
      else if (act === 'add-fc') pick('image/*', (fs) => { fcp = fcp.concat(fs.filter(isPic)).slice(0, BG_MAX); paint(); });
      else if (act === 'faces') blurFaces();
      else if (act === 'add-sh') pick('image/*', (fs) => { shp = fs.find(isPic) || shp; paint(); });
      else if (act === 'sharp') sharpenPhoto();
      else if (act === 'add-cn') pick('audio/*,video/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.mp4,.mov,.m4v,.webm,.mkv', (fs) => { cln = fs.find(isAud) || fs.find(isVid) || cln; paint(); });
      else if (act === 'clean') cleanSound();
      else if (act === 'add-sign') pick('application/pdf,.pdf', (fs) => setSignPdf(fs.find(isPdf)));
      else if (act === 'sg-clear') padClear(true);
      else if (act === 'sg-prev' || act === 'sg-next') signGo(act === 'sg-next' ? 1 : -1);
      else if (act === 'sg-undo') { if (sg?.marks.length) { sg.marks.pop(); paintSign(); } }
      else if (act === 'sg-save') saveSigned();
      else if (act === 'office-pdf') loadSuper2().then(() => window.OfficePdf.pick(), (err) => toast(err.message));
      else if (act === 'sg-ask') loadESign().then(() => { dlg.close(); window.ESign.open(sg?.file || null); }, (err) => toast(err.message));
      else if (act === 'pg-save') savePages(false);
      else if (act === 'pg-split') savePages(true);
      else if (b.dataset.pg) pageAct(Number(b.dataset.i), b.dataset.pg);
      else if (act === 'set-start' || act === 'set-end') {
        const v = $('.ft-vid', dlg);
        $(act === 'set-start' ? '#ft-start' : '#ft-end', dlg).value = (Math.round(v.currentTime * 10) / 10).toFixed(1);
        paintCut();
      } else if (act === 'trim') trim();
      else if (act === 'merge') merge();
      else if (act === 'resize') resize();
      else if (act === 'send') sendOut();
      else if (act === 'save') saveOut();
    });
    document.body.append(dlg);
    return dlg;
  }
  function showTab(name) {
    tab = name;
    const cat = catOf(name);
    lastTab[cat] = name;
    for (const b of dlg.querySelectorAll('[data-cat]')) b.setAttribute('aria-pressed', String(b.dataset.cat === cat));
    for (const b of dlg.querySelectorAll('[data-tab]')) { b.setAttribute('aria-selected', String(b.dataset.tab === name)); b.hidden = catOf(b.dataset.tab) !== cat; }
    for (const h of dlg.querySelectorAll('.ft-sub')) h.hidden = h.dataset.sub !== cat;
    for (const p of dlg.querySelectorAll('[data-pane]')) p.hidden = p.dataset.pane !== name;
    say('');
    if (S6_TABS[name]) mountS6(name);
  }
  // The six tools of super6.js (2026-12-16) get their pane and these helpers
  const s6api = { say, pick, failSay: (...a) => failSay(...a), busy: () => busy, setBusy: (b) => { busy = b; paint(); }, setResults: (fs) => { results = fs; paint(); } };
  let s6Ready = null;
  let s7Ready = null;
  let s8Ready = null;
  let s9Ready = null;
  let s11Ready = null;
  let s12Ready = null;
  let s13Ready = null;
  let s15Ready = null;
  let s16Ready = null;
  let s17Ready = null;
  let s18Ready = null;
  let s19Ready = null;
  function mountS6(name) {
    const pane = $(`[data-pane=${name}]`, dlg);
    if (S19.has(name)) {
      s19Ready ||= loadScript('/super19.js?v=1');
      s19Ready.catch(() => { s19Ready = null; });
      return s19Ready.then(() => window.Super19.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S18.has(name)) {
      s18Ready ||= loadScript('/super18.js?v=1');
      s18Ready.catch(() => { s18Ready = null; });
      return s18Ready.then(() => window.Super18.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S17.has(name)) {
      s17Ready ||= loadScript('/super17.js?v=1');
      s17Ready.catch(() => { s17Ready = null; });
      return s17Ready.then(() => window.Super17.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S16.has(name)) {
      s16Ready ||= loadScript('/super16.js?v=1');
      s16Ready.catch(() => { s16Ready = null; });
      return s16Ready.then(() => window.Super16.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S15.has(name)) {
      s15Ready ||= loadScript('/super15.js?v=1');
      s15Ready.catch(() => { s15Ready = null; });
      return s15Ready.then(() => window.Super15.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S13.has(name)) {
      s13Ready ||= loadScript('/super13.js?v=1');
      s13Ready.catch(() => { s13Ready = null; });
      return s13Ready.then(() => window.Super13.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S12.has(name)) {
      s12Ready ||= loadScript('/super12.js?v=1');
      s12Ready.catch(() => { s12Ready = null; });
      return s12Ready.then(() => window.Super12.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S11.has(name)) {
      s11Ready ||= loadScript('/super11.js?v=2');
      s11Ready.catch(() => { s11Ready = null; });
      return s11Ready.then(() => window.Super11.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S9.has(name)) {
      s9Ready ||= loadSuper9();
      s9Ready.catch(() => { s9Ready = null; });
      return s9Ready.then(() => window.Super9.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S8.has(name)) {
      s8Ready ||= window.loadSuper8();
      s8Ready.catch(() => { s8Ready = null; });
      return s8Ready.then(() => window.Super8.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    if (S7.has(name)) {
      s7Ready ||= window.loadSuper7();
      s7Ready.catch(() => { s7Ready = null; });
      return s7Ready.then(() => window.Super7.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
    }
    s6Ready ||= window.loadSuper6();
    s6Ready.catch(() => { s6Ready = null; });
    return s6Ready.then(() => window.Super6.mount(name, pane, s6api), (err) => say(err.message || t('Something went wrong. Try again.')));
  }
  function say(text) { $('.ft-state', dlg).textContent = text; }
  function pick(accept, done) {
    if (queued) {
      // Files dropped, pasted, held from Preview or made by another tool (2026-12-19): no file chooser
      const fs = queued.filter((f) => fits(f, accept));
      queued = null;
      if (!fs.length) { refused = true; return; }
      taken = true;
      return heicFirst(accept, fs, done);
    }
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept });
    input.onchange = () => { heicFirst(accept, [...input.files], done); input.remove(); };
    input.click();
  }
  // iPhone photos (HEIC) going into a photo tool are turned into JPG first (heic.js, 2026-12-19): every photo tool
  // then works with them on any browser. Other tools (ZIP, Lock, Rename…) get the files as they are.
  const isHeicF = (f) => /\.hei[cf]$/i.test(f.name) || /^image\/hei[cf]/.test(f.type);
  function heicFirst(accept, fs, done) {
    if (!/image/.test(accept || '') || !fs.some(isHeicF)) return done(fs);
    say(t('Opening the iPhone photo…'));
    loadScript('/heic.js?v=1').then(() => window.HeicJpg.fixList(fs), () => fs).then((out) => {
      out.forEach((f, i) => { if (f !== fs[i] && f instanceof File) f.heicSize = fs[i].size; }); // HEIC to JPG shows the size before
      const left = out.filter(isHeicF).length;
      say(left ? t('{n} iPhone photos (HEIC) could not be opened in this browser.', { n: left }) : '');
      done(out);
    });
  }
  function row(f, i, n, moves) {
    const li = document.createElement('li');
    li.dataset.i = i;
    li.innerHTML = '<span class="n"></span><small></small>' + (moves
      ? `<button type="button" data-act="up" ${i ? '' : 'disabled'}>↑</button><button type="button" data-act="down" ${i < n - 1 ? '' : 'disabled'}>↓</button>` : '')
      + '<button type="button" data-act="x">✕</button>';
    $('.n', li).textContent = f.name;
    $('small', li).textContent = f.note || size(f.size);
    if (moves) {
      $('[data-act=up]', li).setAttribute('aria-label', t('Move up'));
      $('[data-act=down]', li).setAttribute('aria-label', t('Move down'));
    }
    $('[data-act=x]', li).setAttribute('aria-label', t('Remove'));
    return li;
  }
  function paint() {
    const lp = $('[data-list=pdf]', dlg), li = $('[data-list=pic]', dlg), lo = $('[data-list=out]', dlg);
    lp.replaceChildren(...pdfs.map((f, i) => row(f, i, pdfs.length, true)));
    li.replaceChildren(...pics.map((f, i) => row(f, i, pics.length, false)));
    lo.replaceChildren(...results.map((f, i) => outRow(f, i)));
    $('[data-act=merge]', dlg).disabled = busy || pdfs.length < 2;
    $('[data-act=resize]', dlg).disabled = busy || !pics.length;
    const exactOn = /^x/.test($('#ft-max', dlg).value);
    $('#ft-fit2', dlg).hidden = !exactOn;
    $('label[for=ft-fit2]', dlg).hidden = !exactOn;
    paintCut();
    paintGif();
    paintPages();
    paintSign();
    paintSmall();
    $('[data-list=cl]', dlg).replaceChildren(...cl.map((f, i) => row(f, i, cl.length, true)));
    paintCollage();
    $('[data-list=tp]', dlg).replaceChildren(...tp.map((f, i) => row(f, i, tp.length, true)));
    $('[data-act=topdf]', dlg).disabled = busy || !tp.length;
    const tn = $('.ft-tiname', dlg);
    tn.hidden = !ti;
    if (ti) tn.textContent = `${ti.name} · ${size(ti.size)}`;
    $('[data-act=topics]', dlg).disabled = busy || !ti;
    $('[data-list=wm]', dlg).replaceChildren(...wm.map((f, i) => row(f, i, wm.length, false)));
    paintMark();
    $('[data-list=zp]', dlg).replaceChildren(...zp.map((f, i) => row(f, i, zp.length, false)));
    $('[data-act=zip]', dlg).disabled = busy || !zp.length;
    $('[data-act=unzip]', dlg).disabled = busy;
    $('[data-list=lk]', dlg).replaceChildren(...lk.map((f, i) => row(f, i, lk.length, false)));
    $('[data-act=lock]', dlg).disabled = $('[data-act=unlock]', dlg).disabled = busy || !lk.length || !$('#ft-lkpw', dlg).value;
    $('[data-list=jn]', dlg).replaceChildren(...jn.map((f, i) => row(f, i, jn.length, true)));
    $('[data-act=join]', dlg).disabled = busy || jn.length < 2;
    const vn = $('.ft-vfname', dlg);
    vn.hidden = !vf;
    if (vf) vn.textContent = `${vf.name} · ${size(vf.size)}`;
    $('[data-act=vfix]', dlg).disabled = busy || !vf || (!Number($('#ft-vfrot', dlg).value) && !$('#ft-vfmute', dlg).checked);
    const pn = $('.ft-ptname', dlg);
    pn.hidden = !pt;
    if (pt) pn.textContent = `${pt.name} · ${size(pt.size)}`;
    $('[data-act=ptext]', dlg).disabled = busy || !pt;
    paintRename();
    paintSound();
    const sn = $('.ft-spname', dlg);
    sn.hidden = !sp;
    if (sp) sn.textContent = `${sp.name} · ${size(sp.size)}`;
    $('[data-act=speed]', dlg).disabled = busy || !sp;
    $('[data-act=frame]', dlg).disabled = busy || !fr;
    $('[data-list=ss]', dlg).replaceChildren(...ss.map((f, i) => row(f, i, ss.length, true)));
    $('[data-act=show]', dlg).disabled = busy || !ss.length;
    $('[data-act=txpdf]', dlg).disabled = busy || !$('#ft-tx', dlg).value.trim();
    paintForm();
    for (const [sel, f] of [['.ft-pnname', pn], ['.ft-fitname', fv]]) {
      const el = $(sel, dlg);
      el.hidden = !f;
      if (f) el.textContent = `${f.name} · ${size(f.size)}`;
    }
    $('[data-act=pnum]', dlg).disabled = busy || !pn || ($('#ft-pnfmt', dlg).value === 'none' && !$('#ft-pntext', dlg).value.trim());
    $('[data-act=fit]', dlg).disabled = busy || !fv;
    $('[data-list=bgp]', dlg).replaceChildren(...bgp.map((f, i) => row(f, i, bgp.length, false)));
    const bgf = $('#ft-bgfill', dlg).value;
    $('#ft-bgcolour', dlg).hidden = bgf !== 'colour';
    const bpk = $('[data-act=bgpic-pick]', dlg);
    bpk.hidden = bgf !== 'photo';
    bpk.textContent = bgPhoto ? `🖼️ ${bgPhoto.name}` : t('Choose the new background');
    $('[data-act=bg]', dlg).disabled = busy || !bgp.length || (bgf === 'photo' && !bgPhoto);
    $('[data-list=fcp]', dlg).replaceChildren(...fcp.map((f, i) => row(f, i, fcp.length, false)));
    $('[data-act=faces]', dlg).disabled = busy || !fcp.length || (!$('#ft-fcface', dlg).checked && !$('#ft-fcplate', dlg).checked);
    for (const [sel, f] of [['.ft-shname', shp], ['.ft-cnname', cln]]) {
      const el = $(sel, dlg);
      el.hidden = !f;
      if (f) el.textContent = `${f.name} · ${size(f.size)}`;
    }
    $('[data-act=sharp]', dlg).disabled = busy || !shp;
    for (const [sel, f] of [['.ft-svname', spl], ['.ft-ppname', psp?.file]]) {
      const el = $(sel, dlg);
      el.hidden = !f;
      if (f) el.textContent = `${f.name} · ${size(f.size)}`;
    }
    $('[data-act=split]', dlg).disabled = busy || !spl;
    $('.ft-dpname', dlg).hidden = !dup;
    if (dup) $('.ft-dpname', dlg).textContent = t('{n} photos', { n: dup.items.length }) + (dup.root ? ` · 📁 ${dup.root.name}` : '');
    $('[data-act=dupes]', dlg).disabled = busy || !dup || dup.items.length < 2;
    $('[data-act=dir-dp]', dlg).hidden = isPhone || typeof window.showDirectoryPicker !== 'function';
    $('[data-k=dp-done]', dlg).hidden = !dup?.found;
    $('[data-act=dp-keep]', dlg).disabled = busy;
    $('[data-act=dp-move]', dlg).hidden = !dup?.root;
    $('[data-act=dp-move]', dlg).disabled = busy || !dup?.extra?.size;
    $('[data-act=passport]', dlg).disabled = busy || !psp?.face;
    $('[data-act=idcopy]', dlg).disabled = busy || !ic.front;
    window.Super6?.paint();
    window.Super7?.paint();
    window.Super8?.paint();
    window.Super9?.paint();
    window.Super11?.paint();
    window.Super12?.paint();
    window.Super13?.paint();
    $('.ft-ppadj', dlg).hidden = !psp?.face;
    $('[data-act=clean]', dlg).disabled = busy || !cln;
    $('.ft-out', dlg).hidden = !results.length;
    if (results.length && results !== madeSeen) { madeSeen = results; remember(tab); }
    paintMore();
    // Devices to send to: the one it was opened from first, then the others here
    const sel = $('.ft-send select', dlg);
    const list = [...peers.values()];
    if (target && peers.get(target.info.id) !== target) target = null;
    const old = sel.value;
    sel.replaceChildren(...list.map((p) => Object.assign(document.createElement('option'), { value: p.info.id, textContent: p.info.name })));
    if (!list.length) sel.append(Object.assign(document.createElement('option'), { value: '', textContent: t('No device here yet') }));
    sel.value = target ? target.info.id : list.some((p) => p.info.id === old) ? old : (list[0]?.info.id || '');
    $('[data-act=send]', dlg).disabled = !list.length;
  }
  function rowAct(li, act) {
    const i = Number(li.dataset.i);
    const list = li.parentElement.dataset.list;
    const arr = list === 'pdf' ? pdfs : list === 'pic' ? pics : list === 'cl' ? cl : list === 'tp' ? tp : list === 'wm' ? wm : list === 'zp' ? zp : list === 'lk' ? lk : list === 'jn' ? jn : list === 'rn' ? rn : list === 'ss' ? ss : list === 'bgp' ? bgp : list === 'fcp' ? fcp : results;
    if (act === 'x') arr.splice(i, 1);
    else if (act === 'up' && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
    else if (act === 'down' && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
    paint();
  }

  // ---- Merge PDFs ----
  async function merge() {
    if (busy || pdfs.length < 2) return;
    busy = true;
    paint();
    say(t('Merging {n} PDFs…', { n: pdfs.length }));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument } = window.PDFLib;
      const out = await PDFDocument.create();
      let pages = 0;
      for (const f of pdfs) {
        let src;
        try {
          src = await PDFDocument.load(await f.arrayBuffer(), { ignoreEncryption: false });
        } catch (err) {
          throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
            : t('{name} could not be read as a PDF.', { name: f.name }));
        }
        const copied = await out.copyPages(src, src.getPageIndices());
        for (const p of copied) out.addPage(p);
        pages += copied.length;
      }
      out.setProducer('OmniBeam (pdf-lib)');
      const bytes = await out.save();
      const file = new File([bytes], `${baseName(pdfs[0].name)} (merged).pdf`, { type: 'application/pdf' });
      file.note = t('{n} pages', { n: pages }) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: one PDF with {n} pages.', { n: pages }));
      wsSend({ type: 'stat', kind: 'ftpdf', n: pdfs.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Resize pictures ----
  async function resizeOne(f, max, fmt, q, fit = 'fill') {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    // max: the longest side in pixels, or "x<width>x<height>" for an exact size (2026-12-25)
    const exact = /^x(\d+)x(\d+)$/.exec(String(max));
    const k = exact ? 1 : Math.min(1, max / Math.max(bmp.width, bmp.height));
    const w = exact ? Number(exact[1]) : Math.max(1, Math.round(bmp.width * k)), h = exact ? Number(exact[2]) : Math.max(1, Math.round(bmp.height * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d');
    let type = fmt === 'same' ? (/^image\/(png|webp)$/.test(f.type) ? f.type : 'image/jpeg') : fmt;
    if (type === 'image/jpeg' || (exact && fit !== 'fill')) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); }
    g.imageSmoothingQuality = 'high';
    if (exact) {
      const cover = Math.max(w / bmp.width, h / bmp.height), contain = Math.min(w / bmp.width, h / bmp.height);
      if (fit === 'blur') g.drawImage(softCopy(bmp, w, h), -w * 0.05, -h * 0.05, w * 1.1, h * 1.1);
      const s2 = fit === 'fill' ? cover : contain;
      g.drawImage(bmp, (w - bmp.width * s2) / 2, (h - bmp.height * s2) / 2, bmp.width * s2, bmp.height * s2);
    } else g.drawImage(bmp, 0, 0, w, h);
    bmp.close?.();
    let blob = await new Promise((r) => c.toBlob(r, type, q));
    // A browser without WebP writing gives PNG back: say JPEG instead
    if (!blob || blob.type !== type) { type = 'image/jpeg'; blob = await new Promise((r) => c.toBlob(r, type, q)); }
    if (!blob) throw new Error('toBlob');
    const ext = type === 'image/png' ? 'png' : type === 'image/webp' ? 'webp' : 'jpg';
    const out = new File([blob], `${baseName(f.name)} (${w}x${h}).${ext}`, { type });
    out.note = `${size(f.size)} → ${size(out.size)}`;
    return out;
  }
  async function resize() {
    if (busy || !pics.length) return;
    busy = true;
    paint();
    const mv = $('#ft-max', dlg).value;
    const max = /^x/.test(mv) ? mv : Number(mv) || 1920;
    const fit = $('#ft-fit2', dlg).value;
    const fmt = $('#ft-fmt', dlg).value;
    const q = (Number($('#ft-q', dlg).value) || 85) / 100;
    const out = [];
    let failed = 0;
    try {
      for (let i = 0; i < pics.length; i++) {
        say(t('Resizing {i} of {n}…', { i: i + 1, n: pics.length }));
        try { out.push(await resizeOne(pics[i], max, fmt, q, fit)); } catch { failed++; }
      }
      results = out;
      const before = pics.reduce((s, f) => s + f.size, 0), after = out.reduce((s, f) => s + f.size, 0);
      say(failed ? t('{n} pictures ready. {bad} could not be opened in this browser.', { n: out.length, bad: failed })
        : t('{n} pictures ready: {before} → {after}.', { n: out.length, before: size(before), after: size(after) }));
      wsSend({ type: 'stat', kind: /^x/.test(mv) ? 'ftimgexact' : 'ftimg', n: out.length });
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Trim a video ----
  function setVideo(f) {
    if (!f) return toast(t('Choose a video'));
    if (vid) URL.revokeObjectURL(vid.url);
    vid = { file: f, url: URL.createObjectURL(f), dur: 0 };
    const v = $('.ft-vid', dlg);
    const ready = () => {
      if (!vid) return;
      vid.dur = isFinite(v.duration) ? v.duration : 0;
      $('#ft-start', dlg).value = '0.0';
      $('#ft-end', dlg).value = vid.dur.toFixed(1);
      for (const id of ['#ft-start', '#ft-end']) $(id, dlg).max = String(vid.dur);
      paintCut();
    };
    v.onloadedmetadata = () => {
      if (isFinite(v.duration)) return ready();
      // A recording (MediaRecorder WebM) has no length written in it: jumping far ahead makes the browser find it
      v.ondurationchange = () => {
        if (!isFinite(v.duration)) return;
        v.ondurationchange = null;
        v.currentTime = 0;
        ready();
      };
      v.currentTime = 1e9;
    };
    v.onerror = () => say(t('This browser can\'t play this video, so it can\'t trim it here.'));
    v.src = vid.url;
    $('.ft-vbox', dlg).hidden = false;
    say('');
    paintCut();
  }
  function cut() {
    const s = Math.max(0, Number($('#ft-start', dlg).value) || 0);
    const e = Math.min(vid?.dur || Infinity, Number($('#ft-end', dlg).value) || 0);
    return { s, e };
  }
  function paintCut() {
    const btn = $('[data-act=trim]', dlg);
    if (!vid || !vid.dur) { btn.disabled = true; $('.ft-len', dlg).textContent = ''; return; }
    const { s, e } = cut();
    const ok = e - s >= 0.5;
    btn.disabled = busy || !ok;
    $('.ft-len', dlg).textContent = ok ? t('Keeps {len} of {all}', { len: clock(e - s), all: clock(vid.dur) }) : t('The end must be after the start.');
  }
  const clock = (sec) => {
    const x = Math.max(0, Math.round(sec));
    const h = Math.floor(x / 3600), m = Math.floor((x % 3600) / 60), s = x % 60;
    return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + ':' + String(s).padStart(2, '0');
  };
  async function trim() {
    if (busy || !vid) return;
    const { s, e } = cut();
    if (e - s < 0.5) return;
    busy = true;
    paint();
    say(t('Trimming… {pct}%', { pct: 0 }));
    $('.ft-vid', dlg).pause();
    let input = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M || !window.VideoEncoder) throw Object.assign(new Error(t('This browser can\'t trim videos. Chrome, Edge and Safari can.')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(vid.file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary', trim: { start: s, end: e } });
      if (!conv.isValid || conv.discardedTracks.some((d) => d.track.type === 'video')) throw Object.assign(new Error(t('This browser can\'t trim this video. Chrome, Edge and Safari can.')), { mine: 1 });
      conv.onProgress = (p) => say(t('Trimming… {pct}%', { pct: Math.round(p * 100) }));
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(vid.file.name)} (trimmed).mp4`, { type: 'video/mp4' });
      file.note = clock(e - s) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: {len} kept, {size}.', { len: clock(e - s), size: size(file.size) }));
    } catch (err) {
      if (!err?.mine) console.warn('Trim', err);
      say(err?.mine ? err.message : t('This browser can\'t trim this video. Chrome, Edge and Safari can.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- PDF pages: turn, move, take out; save as a new PDF or split into pages ----
  // pg: { file, bytes, pages: [{ n (page number in the file, from 0), rot (added turn: 0/90/180/270), thumb? }], gen }
  let pg = null;
  let pdfjsReady = null;
  function loadPdfJs() {
    if (!pdfjsReady) {
      pdfjsReady = loadScript(PDFJS).then(() => {
        const lib = window.pdfjsLib;
        if (!lib) throw new Error('PDF.js');
        lib.GlobalWorkerOptions.workerSrc = PDF_WORKER;
        return lib;
      });
      pdfjsReady.catch(() => { pdfjsReady = null; });
    }
    return pdfjsReady;
  }
  async function setPagesPdf(f) {
    if (!f) return toast(t('Choose a PDF'));
    if (busy) return;
    busy = true;
    say(t('Opening {name}…', { name: f.name }));
    const gen = (pg?.gen || 0) + 1;
    try {
      await loadScript(PDFLIB);
      const bytes = new Uint8Array(await f.arrayBuffer());
      let doc;
      try {
        doc = await window.PDFLib.PDFDocument.load(bytes);
      } catch (err) {
        throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const n = doc.getPageCount();
      if (n > MAX_PAGES) throw new Error(t('This PDF has {n} pages. Up to {max} can be changed here.', { n, max: MAX_PAGES }));
      pg = { file: f, bytes, pages: Array.from({ length: n }, (_, i) => ({ n: i, rot: 0 })), gen };
      say(t('{n} pages', { n }));
      busy = false;
      paint();
      thumbsFor(pg);
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }
  // Small pictures of the pages, a few at a time (PDF.js); without PDF.js the page numbers are shown
  async function thumbsFor(p) {
    let doc;
    try {
      const lib = await loadPdfJs();
      doc = await lib.getDocument({ data: p.bytes.slice(), isEvalSupported: false }).promise;
      for (const page of p.pages.slice()) {
        if (pg !== p || !dlg.open) break;
        const pdfPage = await doc.getPage(page.n + 1);
        const vp0 = pdfPage.getViewport({ scale: 1 });
        const vp = pdfPage.getViewport({ scale: Math.min(88 / vp0.width, 110 / vp0.height) * (window.devicePixelRatio > 1 ? 2 : 1) });
        const c = document.createElement('canvas');
        c.width = Math.ceil(vp.width);
        c.height = Math.ceil(vp.height);
        await pdfPage.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        for (const x of p.pages) if (x.n === page.n) x.thumb = c;
        paintPages();
      }
    } catch (err) {
      console.info('PDF pages: no small pictures', err?.message || err);
    } finally {
      try { doc && doc.destroy(); } catch {}
    }
  }
  function paintPages() {
    const box = $('.ft-pages', dlg);
    const name = $('.ft-pgname', dlg);
    $('[data-act=pg-save]', dlg).disabled = busy || !pg || !pg.pages.length;
    $('[data-act=pg-split]', dlg).disabled = busy || !pg || pg.pages.length < 2;
    name.hidden = !pg;
    if (!pg) { box.replaceChildren(); return; }
    name.textContent = `${pg.file.name} · ${t('{n} pages', { n: pg.pages.length })}`;
    const tiles = pg.pages.map((p, i) => {
      const el = document.createElement('div');
      el.className = 'ft-pg';
      el.innerHTML = `<div class="pv"></div><small></small><div class="acts">
        <button type="button" data-pg="left" data-i="${i}" ${i ? '' : 'disabled'}>←</button>
        <button type="button" data-pg="rot" data-i="${i}">↻</button>
        <button type="button" data-pg="right" data-i="${i}" ${i < pg.pages.length - 1 ? '' : 'disabled'}>→</button>
        <button type="button" data-pg="x" data-i="${i}">✕</button></div>`;
      const pv = $('.pv', el);
      let pic;
      if (p.thumb) {
        pic = document.createElement('canvas');
        pic.width = p.thumb.width;
        pic.height = p.thumb.height;
        pic.getContext('2d').drawImage(p.thumb, 0, 0);
      } else {
        pic = document.createElement('span');
        pic.textContent = String(p.n + 1);
      }
      pic.style.transform = p.rot ? `rotate(${p.rot}deg)` : '';
      pv.appendChild(pic);
      $('small', el).textContent = t('Page {n}', { n: p.n + 1 });
      const lab = (k, text) => $(`[data-pg=${k}]`, el).setAttribute('aria-label', `${text} (${t('Page {n}', { n: p.n + 1 })})`);
      lab('left', t('Move back'));
      lab('right', t('Move on'));
      lab('rot', t('Turn'));
      lab('x', t('Take out'));
      return el;
    });
    box.replaceChildren(...tiles);
  }
  function pageAct(i, act) {
    if (!pg || busy || !pg.pages[i]) return;
    const a = pg.pages;
    if (act === 'rot') a[i].rot = (a[i].rot + 90) % 360;
    else if (act === 'x') a.splice(i, 1);
    else if (act === 'left' && i > 0) [a[i - 1], a[i]] = [a[i], a[i - 1]];
    else if (act === 'right' && i < a.length - 1) [a[i + 1], a[i]] = [a[i], a[i + 1]];
    paint();
  }
  async function savePages(split) {
    if (!pg || busy || !pg.pages.length) return;
    busy = true;
    paint();
    say(t('Making the PDF…'));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument, degrees } = window.PDFLib;
      const src = await PDFDocument.load(pg.bytes);
      const base = baseName(pg.file.name);
      const make = async (list) => {
        const out = await PDFDocument.create();
        const copied = await out.copyPages(src, list.map((p) => p.n));
        copied.forEach((page, k) => {
          const turn = list[k].rot;
          if (turn) page.setRotation(degrees(((page.getRotation().angle || 0) + turn) % 360));
          out.addPage(page);
        });
        out.setProducer('OmniBeam (pdf-lib)');
        return out.save();
      };
      if (split) {
        const out = [];
        for (const [k, p] of pg.pages.entries()) {
          say(t('Splitting… {i} of {n}', { i: k + 1, n: pg.pages.length }));
          const f = new File([await make([p])], `${base} - ${t('Page {n}', { n: p.n + 1 })}.pdf`, { type: 'application/pdf' });
          f.note = size(f.size);
          out.push(f);
        }
        results = out;
        say(t('Done: {n} PDFs, one per page.', { n: out.length }));
      } else {
        const f = new File([await make(pg.pages)], `${base} (edited).pdf`, { type: 'application/pdf' });
        f.note = t('{n} pages', { n: pg.pages.length }) + ' · ' + size(f.size);
        results = [f];
        say(t('Done: one PDF with {n} pages.', { n: pg.pages.length }));
      }
    } catch (err) {
      console.warn('PDF pages', err);
      say(t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Video to GIF or sound ----
  let gv = null; // { file, url, dur }
  function setGifVideo(f) {
    if (!f) return toast(t('Choose a video'));
    if (gv) URL.revokeObjectURL(gv.url);
    gv = { file: f, url: URL.createObjectURL(f), dur: 0 };
    const v = $('.ft-gvid', dlg);
    const ready = () => {
      if (!gv) return;
      gv.dur = isFinite(v.duration) ? v.duration : 0;
      $('#ft-gstart', dlg).value = '0.0';
      $('#ft-gend', dlg).value = Math.min(gv.dur, 5).toFixed(1);
      for (const id of ['#ft-gstart', '#ft-gend']) $(id, dlg).max = String(gv.dur);
      paintGif();
    };
    v.onloadedmetadata = () => {
      if (isFinite(v.duration)) return ready();
      v.ondurationchange = () => {
        if (!isFinite(v.duration)) return;
        v.ondurationchange = null;
        v.currentTime = 0;
        ready();
      };
      v.currentTime = 1e9;
    };
    v.onerror = () => say(t('This browser can\'t play this video.'));
    v.src = gv.url;
    $('.ft-gbox', dlg).hidden = false;
    say('');
    paintGif();
  }
  function gcut() {
    const s = Math.max(0, Number($('#ft-gstart', dlg).value) || 0);
    const e = Math.min(gv?.dur || Infinity, Number($('#ft-gend', dlg).value) || 0);
    return { s, e };
  }
  function paintGif() {
    const btn = $('[data-act=gif-go]', dlg);
    const gif = $('#ft-gmake', dlg).value === 'gif';
    $('#ft-gw', dlg).disabled = !gif;
    if (!gv || !gv.dur) { btn.disabled = true; $('.ft-glen', dlg).textContent = ''; return; }
    const { s, e } = gcut();
    const len = e - s;
    const ok = len >= 0.3 && (!gif || len <= GIF_MAX_S + 0.05);
    btn.disabled = busy || !ok;
    $('.ft-glen', dlg).textContent = len < 0.3 ? t('The end must be after the start.')
      : gif && len > GIF_MAX_S + 0.05 ? t('A GIF can be up to {n} seconds. Choose a shorter part.', { n: GIF_MAX_S })
      : t('Keeps {len} of {all}', { len: clock(len), all: clock(gv.dur) });
  }
  function seek(v, time) {
    return new Promise((resolve) => {
      const done = () => { clearTimeout(tm); v.removeEventListener('seeked', done); resolve(); };
      const tm = setTimeout(done, 3000);
      v.addEventListener('seeked', done);
      v.currentTime = time;
    });
  }
  async function makeGif() {
    if (busy || !gv) return;
    const { s, e } = gcut();
    if (e - s < 0.3) return;
    if ($('#ft-gmake', dlg).value === 'snd') return makeSound(s, e);
    if (e - s > GIF_MAX_S + 0.05) return;
    busy = true;
    paint();
    const v = $('.ft-gvid', dlg);
    v.pause();
    try {
      const want = Number($('#ft-gw', dlg).value) || 480;
      const w = Math.min(want, v.videoWidth || want) & ~1 || want;
      const h = Math.max(2, Math.round((v.videoHeight || w * 9 / 16) * (w / (v.videoWidth || w))));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      const frames = Math.max(1, Math.round((e - s) * GIF_FPS));
      const gif = gifStart(w, h);
      for (let k = 0; k < frames; k++) {
        if (!dlg.open) throw Object.assign(new Error('closed'), { quiet: 1 });
        say(t('Making the GIF… {pct}%', { pct: Math.round((k / frames) * 100) }));
        await seek(v, Math.min(e - 0.01, s + k / GIF_FPS));
        g.drawImage(v, 0, 0, w, h);
        gifFrame(gif, g.getImageData(0, 0, w, h).data, Math.round(100 / GIF_FPS));
        if (k % 4 === 3) await new Promise((r) => setTimeout(r, 0)); // let the page breathe
      }
      const blob = gifEnd(gif);
      const file = new File([blob], `${baseName(gv.file.name)}.gif`, { type: 'image/gif' });
      file.note = `${w}x${h} · ${clock(e - s)} · ${size(file.size)}`;
      results = [file];
      say(t('Done: a GIF of {len}, {size}.', { len: clock(e - s), size: size(file.size) }));
    } catch (err) {
      if (!err?.quiet) { console.warn('GIF', err); say(t('This browser can\'t make a GIF from this video.')); }
    } finally {
      busy = false;
      paint();
    }
  }
  async function makeSound(s, e) {
    busy = true;
    paint();
    say(t('Taking out the sound… {pct}%', { pct: 0 }));
    $('.ft-gvid', dlg).pause();
    let input = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M) throw Object.assign(new Error(t('This browser can\'t do that here')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(gv.file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      if (!(await input.getPrimaryAudioTrack())) throw Object.assign(new Error(t('This video has no sound.')), { mine: 1 });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const whole = s <= 0.05 && e >= gv.dur - 0.05;
      const conv = await M.Conversion.init({ input, output, showWarnings: false, video: { discard: true }, ...(whole ? {} : { trim: { start: s, end: e } }) });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'audio')) throw Object.assign(new Error(t('This browser can\'t take the sound out of this video.')), { mine: 1 });
      conv.onProgress = (p) => say(t('Taking out the sound… {pct}%', { pct: Math.round(p * 100) }));
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(gv.file.name)}.m4a`, { type: 'audio/mp4' });
      file.note = clock(e - s) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: the sound of {len}, {size}.', { len: clock(e - s), size: size(file.size) }));
    } catch (err) {
      if (!err?.mine) console.warn('Sound only', err);
      say(err?.mine ? err.message : t('This browser can\'t take the sound out of this video.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- A small GIF writer: each frame with its own 256 colours (the most used ones), LZW compressed ----
  function gifStart(w, h) {
    const head = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61, w & 255, w >> 8, h & 255, h >> 8, 0x70, 0, 0,
      // Plays forever (NETSCAPE2.0 loop)
      0x21, 0xff, 0x0b, ...'NETSCAPE2.0'.split('').map((ch) => ch.charCodeAt(0)), 3, 1, 0, 0, 0];
    return { w, h, parts: [new Uint8Array(head)], bins: new Int32Array(32768), sum: new Float64Array(32768 * 3), near: new Int16Array(32768) };
  }
  // The frame's colours: the 256 most used of 32768 (5 bits each of red, green, blue), each the average of the real
  // colours that fell in it; every pixel then gets the nearest of them
  function gifFrame(gif, px, delay) {
    const { w, h, bins, sum, near } = gif;
    bins.fill(0);
    sum.fill(0);
    const n = w * h;
    const key = new Uint16Array(n);
    for (let i = 0, p = 0; i < n; i++, p += 4) {
      const r = px[p], g = px[p + 1], b = px[p + 2];
      const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      key[i] = k;
      bins[k]++;
      sum[k * 3] += r; sum[k * 3 + 1] += g; sum[k * 3 + 2] += b;
    }
    const used = [];
    for (let k = 0; k < 32768; k++) if (bins[k]) used.push(k);
    used.sort((a, b) => bins[b] - bins[a]);
    const top = used.slice(0, 256);
    const pal = new Uint8Array(768);
    top.forEach((k, j) => { const c = bins[k]; pal[j * 3] = sum[k * 3] / c; pal[j * 3 + 1] = sum[k * 3 + 1] / c; pal[j * 3 + 2] = sum[k * 3 + 2] / c; });
    near.fill(-1);
    top.forEach((k, j) => { near[k] = j; });
    const m = top.length;
    const idx = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const k = key[i];
      let j = near[k];
      if (j < 0) {
        const r = ((k >> 10) << 3) | 4, g = (((k >> 5) & 31) << 3) | 4, b = ((k & 31) << 3) | 4;
        let best = 0, bd = Infinity;
        for (let q = 0; q < m; q++) {
          const dr = pal[q * 3] - r, dg = pal[q * 3 + 1] - g, db = pal[q * 3 + 2] - b;
          const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
          if (d < bd) { bd = d; best = q; }
        }
        near[k] = j = best;
      }
      idx[i] = j;
    }
    const lzw = gifLzw(idx, 8);
    const out = [0x21, 0xf9, 4, 0x04, delay & 255, delay >> 8, 0, 0, // graphic control: keep the frame, the delay
      0x2c, 0, 0, 0, 0, w & 255, w >> 8, h & 255, h >> 8, 0x87]; // the image, with its own 256 colours
    gif.parts.push(new Uint8Array(out), pal, new Uint8Array([8]));
    for (let i = 0; i < lzw.length; i += 255) {
      const len = Math.min(255, lzw.length - i);
      const blk = new Uint8Array(len + 1);
      blk[0] = len;
      blk.set(lzw.subarray(i, i + len), 1);
      gif.parts.push(blk);
    }
    gif.parts.push(new Uint8Array([0]));
  }
  // GIF's LZW (variable code size 9 to 12 bits, a clear code when the table is full)
  function gifLzw(idx, min) {
    const clear = 1 << min, eoi = clear + 1;
    let size = min + 1, next = eoi + 1;
    const out = new Uint8Array(idx.length * 2 + 1024);
    let o = 0, cur = 0, bits = 0;
    const emit = (code) => {
      cur |= code << bits;
      bits += size;
      while (bits >= 8) { out[o++] = cur & 255; cur >>>= 8; bits -= 8; }
    };
    let dict = new Map();
    emit(clear);
    let prefix = idx[0];
    for (let i = 1; i < idx.length; i++) {
      const k = idx[i];
      const key = (prefix << 8) | k;
      const v = dict.get(key);
      if (v !== undefined) { prefix = v; continue; }
      emit(prefix);
      if (next === 4096) {
        emit(clear);
        dict = new Map();
        size = min + 1;
        next = eoi + 1;
      } else {
        if (next >= 1 << size) size++;
        dict.set(key, next++);
      }
      prefix = k;
    }
    emit(prefix);
    emit(eoi);
    if (bits > 0) out[o++] = cur & 255;
    return out.subarray(0, o);
  }
  function gifEnd(gif) {
    gif.parts.push(new Uint8Array([0x3b]));
    return new Blob(gif.parts, { type: 'image/gif' });
  }

  // ---- Sign a PDF ----
  // sg: { file, bytes, doc (PDF.js), n (pages), at (page shown, from 0), marks: [{ p, x, y, w (fractions of the page as seen), date }], gen }
  let sg = null;
  let padInk = false;  // something drawn (or typed) in the signature box
  let pageBmp = null;  // the page shown, drawn once (the marks go over it)
  function wireSign() {
    const pad = $('.ft-sgpad', dlg);
    const g = pad.getContext('2d');
    let last = null;
    const pos = (e) => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) * pad.width / r.width, (e.clientY - r.top) * pad.height / r.height]; };
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if ($('#ft-sgtype', dlg).value) { $('#ft-sgtype', dlg).value = ''; padClear(false); }
      try { pad.setPointerCapture(e.pointerId); } catch {}
      last = pos(e);
      g.fillStyle = '#1a237e';
      g.beginPath();
      g.arc(last[0], last[1], 3, 0, Math.PI * 2);
      g.fill();
      padInk = true;
    });
    pad.addEventListener('pointermove', (e) => {
      if (!last) return;
      const p = pos(e);
      g.strokeStyle = '#1a237e';
      g.lineWidth = 6;
      g.lineCap = g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(last[0], last[1]);
      g.lineTo(p[0], p[1]);
      g.stroke();
      last = p;
    });
    const up = () => { if (last) { last = null; paintSign(); } };
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    $('#ft-sgtype', dlg).addEventListener('input', (e) => {
      padClear(false);
      const text = e.target.value.trim();
      if (!text) return paintSign();
      let px = 150;
      g.fillStyle = '#1a237e';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      const font = (n) => `italic ${n}px "Segoe Script", "Brush Script MT", "Snell Roundhand", cursive`;
      g.font = font(px);
      while (px > 30 && g.measureText(text).width > pad.width - 40) g.font = font(px -= 6);
      g.fillText(text, pad.width / 2, pad.height / 2);
      padInk = true;
      paintSign();
    });
    $('#ft-sgdate', dlg).onchange = () => paintSign();
    $('.ft-sgpage', dlg).addEventListener('click', (e) => {
      if (!sg || busy) return;
      if (!padInk) return say(t('Draw your signature in the white box first.'));
      const r = e.currentTarget.getBoundingClientRect();
      const w = Number($('#ft-sgsize', dlg).value) / 100;
      sg.marks.push({ p: sg.at, x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height, w, date: $('#ft-sgdate', dlg).checked });
      say('');
      paintSign();
    });
  }
  function padClear(repaint) {
    const pad = $('.ft-sgpad', dlg);
    pad.getContext('2d').clearRect(0, 0, pad.width, pad.height);
    padInk = false;
    if (repaint) { $('#ft-sgtype', dlg).value = ''; paintSign(); }
  }
  // The signature drawn, cut to its ink: a canvas (or null when the box is empty)
  function inkCanvas() {
    const pad = $('.ft-sgpad', dlg);
    if (!padInk) return null;
    const d = pad.getContext('2d').getImageData(0, 0, pad.width, pad.height).data;
    let x0 = pad.width, y0 = pad.height, x1 = -1, y1 = -1;
    for (let y = 0; y < pad.height; y++) {
      for (let x = 0; x < pad.width; x++) {
        if (d[(y * pad.width + x) * 4 + 3] > 10) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
    }
    if (x1 < 0) return null;
    const m = 6;
    x0 = Math.max(0, x0 - m); y0 = Math.max(0, y0 - m); x1 = Math.min(pad.width - 1, x1 + m); y1 = Math.min(pad.height - 1, y1 + m);
    const c = document.createElement('canvas');
    c.width = x1 - x0 + 1;
    c.height = y1 - y0 + 1;
    c.getContext('2d').drawImage(pad, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
    return c;
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  async function setSignPdf(f) {
    if (!f) return toast(t('Choose a PDF'));
    if (busy) return;
    busy = true;
    say(t('Opening {name}…', { name: f.name }));
    const gen = (sg?.gen || 0) + 1;
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const lib = await loadPdfJs();
      let doc;
      try {
        doc = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
      } catch (err) {
        throw new Error(/password/i.test(err?.name || err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      try { sg?.doc?.destroy(); } catch {}
      sg = { file: f, bytes, doc, n: doc.numPages, at: 0, marks: [], gen };
      pageBmp = null;
      say('');
      busy = false;
      await showSignPage();
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }
  async function showSignPage() {
    const s = sg;
    if (!s) return;
    const at = s.at;
    const page = await s.doc.getPage(at + 1);
    const vp0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(2, 900 / vp0.width) });
    const c = document.createElement('canvas');
    c.width = Math.ceil(vp.width);
    c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
    if (sg !== s || s.at !== at) return;
    pageBmp = c;
    paintSign();
  }
  function signGo(step) {
    if (!sg) return;
    const at = Math.max(0, Math.min(sg.n - 1, sg.at + step));
    if (at === sg.at) return;
    sg.at = at;
    showSignPage().catch(() => {});
    paintSign();
  }
  function paintSign() {
    if (!dlg) return;
    $('.ft-sgbox', dlg).hidden = !sg;
    const undo = $('[data-act=sg-undo]', dlg);
    undo.hidden = !sg;
    undo.disabled = !sg?.marks.length;
    $('[data-act=sg-save]', dlg).disabled = busy || !sg?.marks.length;
    if (!sg) return;
    $('.ft-sgn', dlg).textContent = t('Page {n} of {total}', { n: sg.at + 1, total: sg.n });
    $('[data-act=sg-prev]', dlg).disabled = sg.at === 0;
    $('[data-act=sg-next]', dlg).disabled = sg.at >= sg.n - 1;
    const n = sg.marks.length;
    $('.ft-sgcount', dlg).textContent = n ? t('Signature placed {n} time(s)', { n }) : '';
    if (!pageBmp) return;
    const c = $('.ft-sgpage', dlg);
    c.width = pageBmp.width;
    c.height = pageBmp.height;
    const g = c.getContext('2d');
    g.drawImage(pageBmp, 0, 0);
    const ink = inkCanvas();
    if (!ink) return;
    for (const m of sg.marks) {
      if (m.p !== sg.at) continue;
      const w = m.w * c.width, h = w * ink.height / ink.width;
      g.drawImage(ink, m.x * c.width - w / 2, m.y * c.height - h / 2, w, h);
      if (m.date) {
        g.fillStyle = '#1a237e';
        g.font = `${Math.max(10, Math.round(w / 9))}px Helvetica, Arial, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        g.fillText(today(), m.x * c.width, m.y * c.height + h / 2 + 2);
      }
    }
  }
  async function saveSigned() {
    if (!sg || busy || !sg.marks.length) return;
    const ink = inkCanvas();
    if (!ink) return say(t('Draw your signature in the white box first.'));
    busy = true;
    paint();
    say(t('Making the PDF…'));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument, StandardFonts, rgb, degrees } = window.PDFLib;
      let doc;
      try { doc = await PDFDocument.load(sg.bytes); } catch (err) {
        throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: sg.file.name })
          : t('{name} could not be read as a PDF.', { name: sg.file.name }));
      }
      const png = await new Promise((r) => ink.toBlob(r, 'image/png'));
      const img = await doc.embedPng(new Uint8Array(await png.arrayBuffer()));
      const font = await doc.embedFont(StandardFonts.Helvetica);
      for (const m of sg.marks) {
        const page = doc.getPage(m.p);
        const box = page.getCropBox();
        const rot = ((page.getRotation().angle % 360) + 360) % 360;
        // The page as seen (a page turned 90° shows its height across)
        const side = rot === 90 || rot === 270;
        const vw = side ? box.height : box.width, vh = side ? box.width : box.height;
        const w = m.w * vw, h = w * ink.height / ink.width;
        const cx = m.x * vw, cy = m.y * vh; // from the top left of the page as seen
        // A point of the page as seen -> the page's own coordinates (from its bottom left, before the turn)
        const at = (sx, sy) => (rot === 90 ? [box.x + sy, box.y + sx] : rot === 180 ? [box.x + box.width - sx, box.y + sy]
          : rot === 270 ? [box.x + box.width - sy, box.y + box.height - sx] : [box.x + sx, box.y + box.height - sy]);
        const [x, y] = at(cx - w / 2, cy + h / 2);
        page.drawImage(img, { x, y, width: w, height: h, rotate: degrees(rot) });
        if (m.date) {
          const fs = Math.max(7, w / 9);
          const text = today();
          const tw = font.widthOfTextAtSize(text, fs);
          const [dx, dy] = at(cx - tw / 2, cy + h / 2 + fs * 1.1);
          page.drawText(text, { x: dx, y: dy, size: fs, font, color: rgb(0.1, 0.14, 0.49), rotate: degrees(rot) });
        }
      }
      doc.setProducer('OmniBeam (pdf-lib)');
      const bytes = await doc.save();
      const file = new File([bytes], `${baseName(sg.file.name)} (signed).pdf`, { type: 'application/pdf' });
      file.note = t('Signed') + ' · ' + size(file.size);
      results = [file];
      say(t('Done: the signed PDF is ready.'));
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Make a PDF smaller ----
  // strong / medium / light: how sharp each page picture is (scale over 72 dpi) and the JPEG quality
  const SHRINK = { strong: [1.1, 0.5], medium: [1.5, 0.62], light: [2, 0.75] };
  function paintSmall() {
    const n = $('.ft-smname', dlg);
    n.hidden = !small;
    if (small) n.textContent = `${small.name} · ${size(small.size)}`;
    $('[data-act=shrink]', dlg).disabled = busy || !small;
  }
  async function shrinkPdf() {
    if (busy || !small) return;
    busy = true;
    paint();
    const f = small;
    const [scale, q] = SHRINK[$('#ft-smq', dlg).value] || SHRINK.medium;
    let doc = null;
    try {
      say(t('Opening {name}…', { name: f.name }));
      await loadScript(PDFLIB);
      const { PDFDocument } = window.PDFLib;
      const bytes = new Uint8Array(await f.arrayBuffer());
      let src;
      try {
        src = await PDFDocument.load(bytes);
      } catch (err) {
        throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const n = src.getPageCount();
      if (n > MAX_PAGES) throw new Error(t('This PDF has {n} pages. Up to {max} can be changed here.', { n, max: MAX_PAGES }));
      // 1. The same PDF, saved more tightly: nothing in it changes
      src.setProducer('OmniBeam (pdf-lib)');
      let best = { bytes: await src.save({ useObjectStreams: true }), pics: false };
      // 2. Every page as a picture
      const lib = await loadPdfJs();
      doc = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
      const out = await PDFDocument.create();
      for (let i = 1; i <= doc.numPages; i++) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say(t('Making it smaller: page {i} of {n}…', { i, n: doc.numPages }));
        const page = await doc.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        // Very big pages (posters) stay under about 3000 px
        const k = Math.min(scale, 3000 / Math.max(vp1.width, vp1.height));
        const vp = page.getViewport({ scale: k });
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.ceil(vp.width));
        c.height = Math.max(1, Math.ceil(vp.height));
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
        c.width = c.height = 0;
        const jpg = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        const pdfPage = out.addPage([vp1.width, vp1.height]);
        pdfPage.drawImage(jpg, { x: 0, y: 0, width: vp1.width, height: vp1.height });
        page.cleanup?.();
      }
      out.setProducer('OmniBeam (pdf-lib)');
      const picBytes = await out.save({ useObjectStreams: true });
      if (picBytes.length < best.bytes.length * 0.9) best = { bytes: picBytes, pics: true };
      if (best.bytes.length >= f.size * 0.97) {
        results = [];
        say(t('This PDF is already as small as it can be made here.'));
        return;
      }
      const file = new File([best.bytes], `${baseName(f.name)} (smaller).pdf`, { type: 'application/pdf' });
      file.note = `${size(f.size)} → ${size(file.size)}`;
      results = [file];
      const pct = Math.round((1 - file.size / f.size) * 100);
      say(t('Done: {pct}% smaller ({a} → {b}).', { pct, a: size(f.size), b: size(file.size) }) + (best.pics ? ' ' + t('Its text can\'t be selected or searched any more.') : ''));
      wsSend({ type: 'stat', kind: 'ftsmall', n });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      try { doc && doc.destroy(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- Photo collage ----
  // How the n pictures sit: rows of columns (the last rows get fewer, wider boxes when n doesn't fill the grid)
  function clRows(n, shape) {
    if (n <= 1) return [n];
    if (n === 2) return shape === 'tall' ? [1, 1] : [2];
    if (n === 3) return shape === 'wide' ? [3] : [1, 2];
    const cols = shape === 'wide' ? Math.ceil(Math.sqrt(n * 1.6)) : shape === 'tall' ? Math.max(2, Math.ceil(Math.sqrt(n / 1.4))) : Math.ceil(Math.sqrt(n));
    const rows = Math.ceil(n / cols);
    // Spread them so rows differ by one at most (7 → 2+2+3 in 3 rows, not 3+3+1)
    const base = Math.floor(n / rows), extra = n % rows;
    return Array.from({ length: rows }, (_, i) => base + (i >= rows - extra ? 1 : 0));
  }
  function clSize(shape) {
    return shape === 'tall' ? [Math.round(CL_SIDE * 0.8), CL_SIDE] : shape === 'wide' ? [CL_SIDE, Math.round(CL_SIDE * 9 / 16)] : [CL_SIDE, CL_SIDE];
  }
  const clBmps = new Map(); // File -> ImageBitmap (kept while the dialog has it)
  async function clBitmap(f) {
    if (!clBmps.has(f)) clBmps.set(f, createImageBitmap(f, { imageOrientation: 'from-image' }));
    return clBmps.get(f);
  }
  async function drawCollage(c, files, shape, gapKind, k = 1) {
    const [W, H] = clSize(shape).map((v) => Math.round(v * k));
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const gap = gapKind === 'none' ? 0 : Math.round(Math.max(4, W * 0.012));
    g.fillStyle = gapKind === 'black' ? '#000' : '#fff';
    g.fillRect(0, 0, W, H);
    g.imageSmoothingQuality = 'high';
    const rows = clRows(files.length, shape);
    const rh = (H - gap * (rows.length + 1)) / rows.length;
    let i = 0;
    for (let r = 0; r < rows.length; r++) {
      const cols = rows[r];
      const cw = (W - gap * (cols + 1)) / cols;
      for (let col = 0; col < cols; col++, i++) {
        const x = gap + col * (cw + gap), y = gap + r * (rh + gap);
        let bmp;
        try { bmp = await clBitmap(files[i]); } catch { continue; }
        // Fill the box (cover): from the middle across, and nearer the top down, where faces usually are (a tall
        // photo in a wide box used to lose the heads, 2026-12-16)
        const s = Math.max(cw / bmp.width, rh / bmp.height);
        const sw = cw / s, sh = rh / s;
        g.drawImage(bmp, (bmp.width - sw) / 2, (bmp.height - sh) * 0.2, sw, sh, Math.round(x), Math.round(y), Math.round(cw), Math.round(rh));
      }
    }
    return c;
  }
  let clGen = 0;
  async function paintCollage() {
    const prev = $('.ft-clprev', dlg);
    $('[data-act=collage]', dlg).disabled = busy || cl.length < 2;
    $('[data-act=add-cl]', dlg).disabled = busy || cl.length >= CL_MAX;
    for (const f of [...clBmps.keys()]) if (!cl.includes(f)) { clBmps.get(f).then((b) => b.close?.(), () => {}); clBmps.delete(f); }
    if (cl.length < 2) { prev.hidden = true; return; }
    const gen = ++clGen;
    const tmp = document.createElement('canvas');
    try { await drawCollage(tmp, cl.slice(), $('#ft-clshape', dlg).value, $('#ft-clgap', dlg).value, 0.25); } catch { return; }
    if (gen !== clGen) return;
    prev.width = tmp.width;
    prev.height = tmp.height;
    prev.getContext('2d').drawImage(tmp, 0, 0);
    prev.hidden = false;
    prev.setAttribute('aria-label', t('Photo collage'));
  }
  async function makeCollage() {
    if (busy || cl.length < 2) return;
    busy = true;
    paint();
    say(t('Making the collage…'));
    try {
      const c = await drawCollage(document.createElement('canvas'), cl.slice(), $('#ft-clshape', dlg).value, $('#ft-clgap', dlg).value);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
      if (!blob) throw new Error(t('Something went wrong. Try again.'));
      const d = new Date();
      const file = new File([blob], `Collage ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} (${cl.length}).jpg`, { type: 'image/jpeg' });
      file.note = `${c.width}×${c.height} · ${size(file.size)}`;
      c.width = c.height = 0;
      results = [file];
      say(t('Done: one picture with {n} photos.', { n: cl.length }));
      wsSend({ type: 'stat', kind: 'ftcollage', n: cl.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Photos to PDF (2026-12-01) ----
  const PAGE = { a4: [595.28, 841.89], letter: [612, 792] };
  // A photo as a JPEG (upright, at most 2480 px: sharp on a printed A4 page), for pdf-lib
  async function jpegOf(f, max = 2480) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    const out = { bytes: new Uint8Array(await blob.arrayBuffer()), w: c.width, h: c.height };
    c.width = c.height = 0;
    return out;
  }
  async function photosToPdf() {
    if (busy || !tp.length) return;
    busy = true;
    paint();
    try {
      await loadScript(PDFLIB);
      const { PDFDocument } = window.PDFLib;
      const out = await PDFDocument.create();
      const kind = $('#ft-tpsize', dlg).value;
      for (const [i, f] of tp.entries()) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say(t('Making the PDF: photo {i} of {n}…', { i: i + 1, n: tp.length }));
        let pic;
        try { pic = await jpegOf(f); } catch { throw new Error(t('{name} could not be read as a picture.', { name: f.name })); }
        const img = await out.embedJpg(pic.bytes);
        if (kind === 'fit') {
          // The photo's own shape, at 150 dpi
          const w = pic.w * 72 / 150, h = pic.h * 72 / 150;
          out.addPage([w, h]).drawImage(img, { x: 0, y: 0, width: w, height: h });
        } else {
          // A4 or Letter, turned to match the photo, with a 24 pt margin
          let [W, H] = PAGE[kind] || PAGE.a4;
          if (pic.w > pic.h) [W, H] = [H, W];
          const m = 24, s = Math.min((W - 2 * m) / pic.w, (H - 2 * m) / pic.h);
          const w = pic.w * s, h = pic.h * s;
          out.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - h) / 2, width: w, height: h });
        }
      }
      out.setProducer('OmniBeam (pdf-lib)');
      const bytes = await out.save({ useObjectStreams: true });
      const d = new Date();
      const file = new File([bytes], `Photos ${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} (${tp.length}).pdf`, { type: 'application/pdf' });
      file.note = t('{n} pages', { n: tp.length }) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: one PDF with {n} pages.', { n: tp.length }));
      wsSend({ type: 'stat', kind: 'fttopdf', n: tp.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- PDF to pictures (2026-12-01) ----
  async function pdfToPictures() {
    if (busy || !ti) return;
    busy = true;
    paint();
    const f = ti;
    const type = $('#ft-tifmt', dlg).value === 'image/png' ? 'image/png' : 'image/jpeg';
    const ext = type === 'image/png' ? 'png' : 'jpg';
    let doc = null;
    try {
      say(t('Opening {name}…', { name: f.name }));
      const lib = await loadPdfJs();
      try {
        doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
      } catch (err) {
        throw new Error(/password/i.test(err?.name || err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const n = doc.numPages;
      if (n > MAX_PAGES) throw new Error(t('This PDF has {n} pages. Up to {max} can be changed here.', { n, max: MAX_PAGES }));
      const made = [];
      for (let i = 1; i <= n; i++) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say(t('Making pictures: page {i} of {n}…', { i, n }));
        const page = await doc.getPage(i);
        const vp1 = page.getViewport({ scale: 1 });
        // About 150 dpi, and never more than 3000 px on a side
        const vp = page.getViewport({ scale: Math.min(150 / 72, 3000 / Math.max(vp1.width, vp1.height)) });
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.ceil(vp.width));
        c.height = Math.max(1, Math.ceil(vp.height));
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        await page.render({ canvasContext: g, viewport: vp }).promise;
        const blob = await new Promise((r) => c.toBlob(r, type, 0.9));
        const file = new File([blob], `${baseName(f.name)} - ${t('page {n}', { n: i })}.${ext}`, { type });
        file.note = `${c.width}×${c.height} · ${size(file.size)}`;
        c.width = c.height = 0;
        page.cleanup?.();
        made.push(file);
      }
      results = made;
      say(t('Done: {n} pictures.', { n: made.length }));
      wsSend({ type: 'stat', kind: 'fttopics', n });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      try { doc && doc.destroy(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- Watermark (2026-12-01) ----
  // Writes the text on canvas c (already holding the photo): white, half see-through, with a soft dark edge so it
  // shows on light and dark photos alike
  function drawMark(c, text, pos) {
    const g = c.getContext('2d');
    const W = c.width, H = c.height, side = Math.min(W, H);
    g.save();
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.shadowColor = 'rgba(0,0,0,.55)';
    g.shadowBlur = Math.max(2, side * 0.006);
    const font = (px) => `700 ${Math.round(px)}px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
    if (pos === 'tile') {
      const px = Math.max(12, side * 0.05);
      g.font = font(px);
      const tw = g.measureText(text).width + px * 2.5;
      g.translate(W / 2, H / 2);
      g.rotate(-Math.PI / 6);
      const R = Math.hypot(W, H);
      g.textAlign = 'center';
      for (let y = -R / 2, row = 0; y < R / 2; y += px * 3.2, row++) {
        for (let x = -R / 2 + (row % 2) * tw / 2; x < R / 2; x += tw) g.fillText(text, x, y);
      }
    } else if (pos === 'mid') {
      let px = side * 0.09;
      g.font = font(px);
      const w = g.measureText(text).width;
      if (w > W * 0.86) { px *= (W * 0.86) / w; g.font = font(px); }
      g.textAlign = 'center';
      g.fillText(text, W / 2, H / 2);
    } else {
      let px = Math.max(12, side * 0.045);
      g.font = font(px);
      const w = g.measureText(text).width;
      if (w > W * 0.6) { px *= (W * 0.6) / w; g.font = font(px); }
      const m = side * 0.035;
      g.textAlign = document.documentElement.dir === 'rtl' ? 'left' : 'right';
      g.fillText(text, g.textAlign === 'left' ? m : W - m, H - m - px / 2);
    }
    g.restore();
  }
  async function markedCanvas(f, text, pos, max) {
    const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' });
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    if (text) drawMark(c, text, pos);
    return c;
  }
  let wmGen = 0;
  async function paintMark() {
    const text = $('#ft-wmtext', dlg).value.trim();
    $('[data-act=mark]', dlg).disabled = busy || !wm.length || !text;
    const prev = $('.ft-wmprev', dlg);
    if (!wm.length) { prev.hidden = true; return; }
    const gen = ++wmGen;
    let c;
    try { c = await markedCanvas(wm[0], text, $('#ft-wmpos', dlg).value, 640); } catch { return; }
    if (gen !== wmGen) return;
    prev.width = c.width;
    prev.height = c.height;
    prev.getContext('2d').drawImage(c, 0, 0);
    prev.hidden = false;
    prev.setAttribute('aria-label', t('Watermark'));
  }
  async function addWatermark() {
    const text = $('#ft-wmtext', dlg).value.trim().slice(0, 60);
    if (busy || !wm.length || !text) return;
    busy = true;
    paint();
    try {
      const pos = $('#ft-wmpos', dlg).value;
      const made = [];
      for (const [i, f] of wm.entries()) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say(t('Adding the watermark: photo {i} of {n}…', { i: i + 1, n: wm.length }));
        let c;
        try { c = await markedCanvas(f, text, pos, 4096); } catch { throw new Error(t('{name} could not be read as a picture.', { name: f.name })); }
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        const file = new File([blob], `${baseName(f.name)} (watermark).jpg`, { type: 'image/jpeg' });
        file.note = `${c.width}×${c.height} · ${size(file.size)}`;
        c.width = c.height = 0;
        made.push(file);
      }
      results = made;
      say(t('Done: {n} pictures.', { n: made.length }));
      wsSend({ type: 'stat', kind: 'ftmark', n: wm.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- ZIP: make one, or open one (2026-12-01) ----
  // Made with app's ZIP writer (more.js, no compression); opened here: the list at the end of the ZIP, then each file
  // stored as it is or unpacked with the browser's own DecompressionStream ('deflate-raw').
  async function packZip() {
    if (busy || !zp.length) return;
    busy = true;
    paint();
    say(t('Making the ZIP…'));
    try {
      if (!window.More) await loadMore();
      const blob = await window.More.makeZip(zp.map((f) => ({ name: f.name, blob: f })));
      const name = zp.length === 1 ? `${baseName(zp[0].name)}.zip` : window.More.zipName(zp);
      const file = new File([blob], name, { type: 'application/zip' });
      file.note = t('{n} files', { n: zp.length }) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: one ZIP with {n} files.', { n: zp.length }));
      wsSend({ type: 'stat', kind: 'ftzip', n: zp.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }
  const ZIP_MAX_FILES = 1000;
  const TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic', avif: 'image/avif',
    mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', webm: 'video/webm', mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav',
    pdf: 'application/pdf', txt: 'text/plain', csv: 'text/csv', json: 'application/json', zip: 'application/zip', html: 'text/html',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const typeByName = (n) => TYPES[(/\.(\w+)$/.exec(n) || [])[1]?.toLowerCase()] || '';
  async function zipEntries(f) {
    const u32 = (dv, o) => dv.getUint32(o, true), u16 = (dv, o) => dv.getUint16(o, true);
    const tailLen = Math.min(f.size, 65557);
    const tail = new DataView(await f.slice(f.size - tailLen).arrayBuffer());
    let e = -1;
    for (let i = tailLen - 22; i >= 0; i--) if (u32(tail, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error(t('{name} could not be read as a ZIP.', { name: f.name }));
    let count = u16(tail, e + 10), cdSize = u32(tail, e + 12), cdOff = u32(tail, e + 16);
    if (cdOff === 0xffffffff || count === 0xffff) {
      // ZIP64: the locator just before points to the bigger record
      const loc = e - 20;
      if (loc >= 0 && u32(tail, loc) === 0x07064b50) {
        const at = Number(tail.getBigUint64(loc + 8, true));
        const rec = new DataView(await f.slice(at, at + 56).arrayBuffer());
        count = Number(rec.getBigUint64(32, true));
        cdSize = Number(rec.getBigUint64(40, true));
        cdOff = Number(rec.getBigUint64(48, true));
      }
    }
    if (count > ZIP_MAX_FILES) throw new Error(t('This ZIP has {n} files. Up to {max} can be opened here.', { n: count, max: ZIP_MAX_FILES }));
    const cd = new DataView(await f.slice(cdOff, cdOff + cdSize).arrayBuffer());
    const utf8 = new TextDecoder('utf-8'), latin = new TextDecoder('latin1');
    const list = [];
    for (let p = 0, k = 0; k < count && p + 46 <= cd.byteLength; k++) {
      if (u32(cd, p) !== 0x02014b50) break;
      const flags = u16(cd, p + 8), method = u16(cd, p + 10);
      let csize = u32(cd, p + 20), usize = u32(cd, p + 24), off = u32(cd, p + 42);
      const nl = u16(cd, p + 28), xl = u16(cd, p + 30), cl = u16(cd, p + 32);
      const raw = new Uint8Array(cd.buffer, p + 46, nl);
      let dec = utf8;
      if (!(flags & 0x800)) { try { new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { dec = latin; } }
      const name = dec.decode(raw);
      // ZIP64 extra field: the values that didn't fit, in this order
      for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
        const id = u16(cd, x), len = u16(cd, x + 2);
        if (id === 1) {
          let y = x + 4;
          if (usize === 0xffffffff) { usize = Number(cd.getBigUint64(y, true)); y += 8; }
          if (csize === 0xffffffff) { csize = Number(cd.getBigUint64(y, true)); y += 8; }
          if (off === 0xffffffff) off = Number(cd.getBigUint64(y, true));
        }
        x += 4 + len;
      }
      p += 46 + nl + xl + cl;
      if (name.endsWith('/') || /(^|\/)__MACOSX\//.test(name) || /(^|\/)\.DS_Store$/.test(name)) continue;
      list.push({ name, flags, method, csize, usize, off });
    }
    return list;
  }
  async function unzipFile(f) {
    if (busy || !f) return;
    // Not a ZIP: RAR, 7z, TAR… are opened with libarchive (super4.js, 2026-12-15)
    // (a file named .zip that is no archive at all still gets the ZIP message below)
    const head = new Uint8Array(await f.slice(0, 4).arrayBuffer().catch(() => new ArrayBuffer(0)));
    const zipHead = head[0] === 0x50 && head[1] === 0x4b;
    if (!zipHead && !/\.zip$/i.test(f.name)) return openArchiveFile(f);
    if (!zipHead && head.length >= 2) {
      await loadS4().catch(() => {});
      if (await window.Super4?.arcKind(f).then((k) => k && k !== 'other', () => false)) return openArchiveFile(f);
    }
    busy = true;
    paint();
    say(t('Opening {name}…', { name: f.name }));
    try {
      const list = await zipEntries(f);
      if (!list.length) throw new Error(t('This ZIP is empty.'));
      if (list.some((x) => x.flags & 1)) throw new Error(t('{name} is locked with a password. Open it with a ZIP app on your computer.', { name: f.name }));
      if (list.some((x) => x.method === 8) && !window.DecompressionStream) throw new Error(t('This browser can\'t open this ZIP. Try Chrome, Edge, Firefox or Safari.'));
      if (list.some((x) => x.method !== 0 && x.method !== 8)) throw new Error(t('This ZIP is packed in a way that can\'t be opened here.'));
      const made = [];
      const used = new Set();
      for (const [i, x] of list.entries()) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say(t('Taking out file {i} of {n}…', { i: i + 1, n: list.length }));
        const head = new DataView(await f.slice(x.off, x.off + 30).arrayBuffer());
        if (head.getUint32(0, true) !== 0x04034b50) throw new Error(t('{name} could not be read as a ZIP.', { name: f.name }));
        const start = x.off + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        let blob = f.slice(start, start + x.csize);
        if (x.method === 8) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
        // Only the file's own name (the folders inside the ZIP are left out); the same name twice gets (2)
        const leaf = x.name.split('/').pop() || 'file';
        let name = leaf;
        for (let n = 2; used.has(name.toLowerCase()); n++) name = leaf.replace(/(\.[^.]*)?$/, ` (${n})$1`);
        used.add(name.toLowerCase());
        const file = new File([blob], name, { type: typeByName(name) });
        file.note = (x.name.includes('/') ? x.name.slice(0, x.name.lastIndexOf('/')) + ' · ' : '') + size(file.size);
        made.push(file);
      }
      results = made;
      say(t('Done: {n} files taken out.', { n: made.length }));
      wsSend({ type: 'stat', kind: 'ftunzip', n: made.length });
    } catch (err) {
      console.warn('Unzip', err);
      say(err.message && !/^(TypeError|Error):/.test(err.message) ? err.message : t('{name} could not be read as a ZIP.', { name: f.name }));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Lock files with a password (2026-12-01) ----
  // A locked file: "OMNILOCK" + 1 (version) + rounds (4 bytes) + salt (16) + iv (12) + AES-GCM of
  // [name length (2), name, type length (2), type, the file]. The key comes from the password (PBKDF2, SHA-256).
  // Only this tab (on any device with OmniBeam) opens it again; a wrong password fails the GCM check.
  const LOCK_MAGIC = 'OMNILOCK';
  const LOCK_ROUNDS = 310000;
  const LOCK_MAX = 500 * 1024 * 1024;
  async function lockKey(pw, salt, rounds) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: rounds, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function lockOne(f, pw) {
    const enc = new TextEncoder();
    const name = enc.encode(f.name.slice(0, 200)), type = enc.encode((f.type || '').slice(0, 100));
    const head = new Uint8Array(4 + name.length + type.length);
    const hv = new DataView(head.buffer);
    hv.setUint16(0, name.length, true);
    head.set(name, 2);
    hv.setUint16(2 + name.length, type.length, true);
    head.set(type, 4 + name.length);
    const plain = new Uint8Array(head.length + f.size);
    plain.set(head, 0);
    plain.set(new Uint8Array(await f.arrayBuffer()), head.length);
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await lockKey(pw, salt, LOCK_ROUNDS), plain);
    const pre = new Uint8Array(8 + 1 + 4 + 16 + 12);
    pre.set(enc.encode(LOCK_MAGIC), 0);
    pre[8] = 1;
    new DataView(pre.buffer).setUint32(9, LOCK_ROUNDS, true);
    pre.set(salt, 13);
    pre.set(iv, 29);
    return new File([pre, sealed], `${f.name}.locked`, { type: 'application/octet-stream' });
  }
  async function unlockOne(f, pw) {
    const pre = new Uint8Array(await f.slice(0, 41).arrayBuffer());
    if (pre.length < 41 || new TextDecoder().decode(pre.slice(0, 8)) !== LOCK_MAGIC || pre[8] !== 1) throw new Error(t('{name} is not a file locked with OmniBeam.', { name: f.name }));
    const rounds = new DataView(pre.buffer).getUint32(9, true);
    if (rounds < 1000 || rounds > 10000000) throw new Error(t('{name} is not a file locked with OmniBeam.', { name: f.name }));
    let plain;
    try {
      plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: pre.slice(29, 41) }, await lockKey(pw, pre.slice(13, 29), rounds), await f.slice(41).arrayBuffer()));
    } catch {
      throw new Error(t('Wrong password for {name}.', { name: f.name }));
    }
    const dv = new DataView(plain.buffer);
    const dec = new TextDecoder();
    const nl = dv.getUint16(0, true);
    const name = dec.decode(plain.subarray(2, 2 + nl)) || baseName(f.name);
    const tl = dv.getUint16(2 + nl, true);
    const type = dec.decode(plain.subarray(4 + nl, 4 + nl + tl));
    return new File([plain.subarray(4 + nl + tl)], name, { type });
  }
  function lockPw() { return $('#ft-lkpw', dlg).value; }
  async function lockFiles(open) {
    const pw = lockPw();
    if (busy || !lk.length) return;
    if (!window.crypto?.subtle) return say(t('This browser can\'t do that here'));
    if (pw.length < 4) { say(t('Use a password of at least 4 characters.')); $('#ft-lkpw', dlg).focus(); return; }
    const big = lk.find((f) => f.size > LOCK_MAX);
    if (big) return say(t('{name} is too big: up to {max} can be locked here.', { name: big.name, max: size(LOCK_MAX) }));
    busy = true;
    paint();
    try {
      const made = [];
      for (const [i, f] of lk.entries()) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say((open ? t('Opening file {i} of {n}…', { i: i + 1, n: lk.length }) : t('Locking file {i} of {n}…', { i: i + 1, n: lk.length })));
        const out = open ? await unlockOne(f, pw) : await lockOne(f, pw);
        out.note = size(out.size);
        made.push(out);
      }
      results = made;
      say(open ? t('Done: {n} files opened.', { n: made.length }) : t('Done: {n} files locked. Tell the other person the password another way (not in the same chat).', { n: made.length }));
      wsSend({ type: 'stat', kind: open ? 'ftunlock' : 'ftlock', n: made.length });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Join videos (2026-12-01) ----
  // Each video's frames (Mediabunny VideoSampleSink) drawn into one canvas the size of the first video (letterbox
  // when a shape differs) and encoded again (CanvasSource); the sound of each one made 48 kHz stereo and put after
  // the last (AudioBufferSource; silence for a video without sound). MP4.
  const JOIN_MAX = 20;
  const JOIN_SIDE = 1920;
  async function joinVideos() {
    if (busy || jn.length < 2) return;
    busy = true;
    paint();
    say(t('Joining… {pct}%', { pct: 0 }));
    const inputs = [];
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M || !window.VideoEncoder || !window.AudioEncoder) throw Object.assign(new Error(t('This browser can\'t join videos. Chrome, Edge and Safari can.')), { mine: 1 });
      const parts = [];
      for (const f of jn) {
        const input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
        inputs.push(input);
        let vt = null;
        try { vt = await input.getPrimaryVideoTrack(); } catch {}
        if (!vt || !(await vt.canDecode())) throw Object.assign(new Error(t('{name} can\'t be read here.', { name: f.name })), { mine: 1 });
        const at = await input.getPrimaryAudioTrack().catch(() => null);
        const first = await vt.getFirstTimestamp().catch(() => 0);
        const dur = Math.max(0.1, (await vt.computeDuration()) - first);
        parts.push({ f, vt, at: at && (await at.canDecode()) ? at : null, first, dur });
      }
      const total = parts.reduce((s, p) => s + p.dur, 0);
      // The size of the first video (turned as it plays), at most 1920 px, even numbers
      const p0 = parts[0].vt;
      const k = Math.min(1, JOIN_SIDE / Math.max(p0.displayWidth, p0.displayHeight));
      const W = Math.max(2, Math.round(p0.displayWidth * k / 2) * 2), H = Math.max(2, Math.round(p0.displayHeight * k / 2) * 2);
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
      if (!vcodec) throw Object.assign(new Error(t('This browser can\'t join videos. Chrome, Edge and Safari can.')), { mine: 1 });
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d');
      const vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(vsrc, { frameRate: 30 });
      const withSound = parts.some((p) => p.at);
      let asrc = null;
      if (withSound) {
        const acodec = await M.getFirstEncodableAudioCodec(output.format.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: 48000 });
        if (acodec) { asrc = new M.AudioBufferSource({ codec: acodec, bitrate: M.QUALITY_HIGH }); output.addAudioTrack(asrc); }
      }
      await output.start();
      let offset = 0;
      for (const p of parts) {
        if (!dlg.open) throw Object.assign(new Error(t('Stopped.')), { mine: 1 });
        // Frames: at most 30 a second
        const sink = new M.VideoSampleSink(p.vt);
        let last = -1;
        for await (const s of sink.samples()) {
          const ts = s.timestamp - p.first;
          if (ts < 0 || ts >= p.dur || (last >= 0 && ts - last < 1 / 30 - 0.002)) { s.close(); continue; }
          g.fillStyle = '#000';
          g.fillRect(0, 0, W, H);
          s.drawWithFit(g, { fit: 'contain' });
          s.close();
          await vsrc.add(offset + ts, 1 / 30);
          last = ts;
          say(t('Joining… {pct}%', { pct: Math.min(99, Math.round(((offset + ts) / total) * 100)) }));
        }
        // Sound: this video's length exactly, so the next one starts in step
        if (asrc) await asrc.add(await soundOf(M, p));
        offset += p.dur;
      }
      vsrc.close();
      asrc?.close();
      await output.finalize();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(jn[0].name)} (joined).mp4`, { type: 'video/mp4' });
      file.note = clock(total) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: {n} videos in one, {len}.', { n: parts.length, len: clock(total) }));
      wsSend({ type: 'stat', kind: 'ftjoin', n: parts.length });
    } catch (err) {
      if (!err?.mine) console.warn('Join', err);
      say(err?.mine ? err.message : t('This browser can\'t join these videos. Chrome, Edge and Safari can.'));
    } finally {
      for (const i of inputs) { try { i.dispose(); } catch {} }
      busy = false;
      paint();
    }
  }
  // One video's sound as a 48 kHz stereo AudioBuffer exactly p.dur long (silence where there is none)
  async function soundOf(M, p) {
    const RATE = 48000;
    const len = Math.max(1, Math.round(p.dur * RATE));
    const ctx = new OfflineAudioContext(2, len, RATE);
    if (p.at) {
      const sink = new M.AudioBufferSink(p.at);
      for await (const w of sink.buffers()) {
        const at = w.timestamp - p.first;
        if (at >= p.dur) break;
        const src = ctx.createBufferSource();
        src.buffer = w.buffer;
        src.connect(ctx.destination);
        if (at >= 0) src.start(at); else src.start(0, -at);
      }
    }
    return ctx.startRendering();
  }

  // ---- Turn or mute a video (2026-12-01) ----
  function setFixVideo(f) {
    if (!f) return toast(t('Choose a video'));
    vf = f;
    paint();
  }
  async function fixVideo() {
    const rot = Number($('#ft-vfrot', dlg).value) || 0, mute = $('#ft-vfmute', dlg).checked;
    if (busy || !vf || (!rot && !mute)) return;
    busy = true;
    paint();
    say(t('Saving the video… {pct}%', { pct: 0 }));
    let input = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M) throw Object.assign(new Error(t('This browser can\'t do that here')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(vf), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary', video: rot ? { rotate: rot } : {}, ...(mute ? { audio: { discard: true } } : {}) });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'video')) throw Object.assign(new Error(t('This browser can\'t change this video. Chrome, Edge and Safari can.')), { mine: 1 });
      conv.onProgress = (p) => say(t('Saving the video… {pct}%', { pct: Math.round(p * 100) }));
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(vf.name)} (${mute && !rot ? t('no sound') : t('turned')}).mp4`, { type: 'video/mp4' });
      file.note = size(file.size);
      results = [file];
      say(t('Done: {size}.', { size: size(file.size) }));
      wsSend({ type: 'stat', kind: 'ftvfix' });
    } catch (err) {
      if (!err?.mine) console.warn('Turn/mute', err);
      say(err?.mine ? err.message : t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- PDF to text (2026-12-01): each page's text (PDF.js), as a .txt file and on screen to copy ----
  async function pdfToText() {
    if (busy || !pt) return;
    busy = true;
    paint();
    const f = pt;
    let doc = null;
    try {
      say(t('Opening {name}…', { name: f.name }));
      const lib = await loadPdfJs();
      try {
        doc = await lib.getDocument({ data: new Uint8Array(await f.arrayBuffer()), isEvalSupported: false }).promise;
      } catch (err) {
        throw new Error(/password/i.test(err?.name || err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const n = doc.numPages;
      if (n > MAX_PAGES) throw new Error(t('This PDF has {n} pages. Up to {max} can be changed here.', { n, max: MAX_PAGES }));
      const pages = [];
      for (let i = 1; i <= n; i++) {
        if (!dlg.open) throw new Error(t('Stopped.'));
        say(t('Reading page {i} of {n}…', { i, n }));
        const page = await doc.getPage(i);
        const tc = await page.getTextContent();
        let s = '';
        for (const it of tc.items) { if (typeof it.str === 'string') s += it.str + (it.hasEOL ? '\n' : ''); }
        pages.push(s.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
        page.cleanup?.();
      }
      // Scanned pages (only a picture): read the words in the picture on this device (ocr.js, 2026-12-16)
      const scanned = pages.map((s, i) => (s ? -1 : i)).filter((i) => i >= 0).slice(0, 20);
      let ocrd = 0;
      if (scanned.length) {
        try {
          await loadOcr();
          for (const [k, i] of scanned.entries()) {
            if (!dlg.open) throw new Error(t('Stopped.'));
            say(t('Reading the words in scanned page {i} of {n}…', { i: k + 1, n: scanned.length }));
            const page = await doc.getPage(i + 1);
            const vp = page.getViewport({ scale: Math.min(3, 2200 / Math.max(page.getViewport({ scale: 1 }).width, 1)) });
            const cv = Object.assign(document.createElement('canvas'), { width: Math.ceil(vp.width), height: Math.ceil(vp.height) });
            const cg = cv.getContext('2d');
            cg.fillStyle = '#fff';
            cg.fillRect(0, 0, cv.width, cv.height);
            await page.render({ canvasContext: cg, viewport: vp }).promise;
            const blob = await new Promise((r) => cv.toBlob(r, 'image/png'));
            cv.width = cv.height = 0;
            page.cleanup?.();
            pages[i] = (await window.Ocr.read(blob)) || '';
            if (pages[i]) ocrd++;
          }
        } catch (err) { if (err?.message === t('Stopped.')) throw err; console.warn('PDF text OCR', err); }
      }
      const text = pages.map((s, i) => (n > 1 ? `— ${t('page {n}', { n: i + 1 })} —\n` : '') + s).join('\n\n').trim();
      const box = $('.ft-ptbox', dlg);
      if (!pages.some((s) => s)) {
        box.hidden = true;
        throw new Error(t('No text found: this PDF looks like scanned pictures.'));
      }
      $('.ft-ptext', dlg).value = text;
      box.hidden = false;
      const file = new File([text], `${baseName(f.name)}.txt`, { type: 'text/plain' });
      file.note = t('{n} pages', { n }) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: the text of {n} pages.', { n }) + (ocrd ? ' ' + t('{n} scanned pages were read from their pictures: check the words.', { n: ocrd }) : ''));
      wsSend({ type: 'stat', kind: 'ftptext', n });
    } catch (err) {
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      try { doc && doc.destroy(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- Rename files (2026-12-01): new names before sending; the files themselves stay the same ----
  function newNames() {
    const base = $('#ft-rnname', dlg).value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').slice(0, 80);
    const num = $('#ft-rnnum', dlg).checked || rn.length > 1;
    const w = String(rn.length).length;
    return rn.map((f, i) => {
      const ext = /\.[^.\s]{1,10}$/.exec(f.name)?.[0] || '';
      const n = String(i + 1).padStart(Math.max(1, w), '0');
      return (base ? (num ? `${base} ${n}` : base) : baseName(f.name)) + ext;
    });
  }
  function paintRename() {
    const names = rn.length ? newNames() : [];
    const list = $('[data-list=rn]', dlg);
    list.replaceChildren(...rn.map((f, i) => {
      const li = row(f, i, rn.length, true);
      $('small', li).textContent = '→ ' + names[i];
      return li;
    }));
    $('#ft-rnnum', dlg).disabled = rn.length > 1;
    $('[data-act=rename]', dlg).disabled = busy || !rn.length || !$('#ft-rnname', dlg).value.trim();
  }
  function renameFiles() {
    if (busy || !rn.length || !$('#ft-rnname', dlg).value.trim()) return;
    const names = newNames();
    results = rn.map((f, i) => {
      const out = new File([f], names[i], { type: f.type, lastModified: f.lastModified });
      out.note = size(out.size);
      return out;
    });
    say(t('Done: {n} files renamed.', { n: results.length }));
    wsSend({ type: 'stat', kind: 'ftrename', n: results.length });
    paint();
  }

  // ---- Trim a sound (2026-12-01): a part of a song, voice note or recording as M4A (Mediabunny) ----
  function setSound(f) {
    if (!f) return toast(t('Choose a sound'));
    if (sd) URL.revokeObjectURL(sd.url);
    sd = { file: f, url: URL.createObjectURL(f), dur: 0 };
    const a = $('.ft-aud', dlg);
    const ready = () => {
      if (!sd) return;
      sd.dur = isFinite(a.duration) ? a.duration : 0;
      $('#ft-sdstart', dlg).value = '0.0';
      $('#ft-sdend', dlg).value = sd.dur.toFixed(1);
      for (const id of ['#ft-sdstart', '#ft-sdend']) $(id, dlg).max = String(sd.dur);
      paintSound();
    };
    a.onloadedmetadata = () => {
      if (isFinite(a.duration)) return ready();
      // A voice note recorded in the browser (WebM) has no length written in it: jumping far ahead finds it
      a.ondurationchange = () => {
        if (!isFinite(a.duration)) return;
        a.ondurationchange = null;
        a.currentTime = 0;
        ready();
      };
      a.currentTime = 1e9;
    };
    a.onerror = () => say(t('This browser can\'t play this sound, so it can\'t trim it here.'));
    a.src = sd.url;
    $('.ft-sdbox', dlg).hidden = false;
    say('');
    paintSound();
  }
  function sdCut() {
    const s = Math.max(0, Number($('#ft-sdstart', dlg).value) || 0);
    const e = Math.min(sd?.dur || Infinity, Number($('#ft-sdend', dlg).value) || 0);
    return { s, e };
  }
  function paintSound() {
    const btn = $('[data-act=sd-trim]', dlg);
    if (!sd || !sd.dur) { btn.disabled = true; $('.ft-sdlen', dlg).textContent = ''; return; }
    const { s, e } = sdCut();
    const ok = e - s >= 0.5;
    btn.disabled = busy || !ok;
    $('.ft-sdlen', dlg).textContent = ok ? t('Keeps {len} of {all}', { len: clock(e - s), all: clock(sd.dur) }) : t('The end must be after the start.');
  }
  async function trimSound() {
    if (busy || !sd) return;
    const { s, e } = sdCut();
    if (e - s < 0.5) return;
    busy = true;
    paint();
    say(t('Trimming… {pct}%', { pct: 0 }));
    $('.ft-aud', dlg).pause();
    let input = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M) throw Object.assign(new Error(t('This browser can\'t do that here')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(sd.file), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA, M.MP3, M.WAVE, M.OGG, M.ADTS, M.FLAC] });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary', video: { discard: true }, trim: { start: s, end: e } });
      if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'audio')) throw Object.assign(new Error(t('This browser can\'t trim this sound. Chrome, Edge and Safari can.')), { mine: 1 });
      conv.onProgress = (p) => say(t('Trimming… {pct}%', { pct: Math.round(p * 100) }));
      await conv.execute();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(sd.file.name)} (trimmed).m4a`, { type: 'audio/mp4' });
      file.note = clock(e - s) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: {len} kept, {size}.', { len: clock(e - s), size: size(file.size) }));
      wsSend({ type: 'stat', kind: 'ftsound' });
    } catch (err) {
      if (!err?.mine) console.warn('Trim sound', err);
      say(err?.mine ? err.message : t('This browser can\'t trim this sound. Chrome, Edge and Safari can.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- Video speed (2026-12-01): each frame drawn again at its new time (at most 30 a second), the sound played
  // faster or slower with it (its pitch changes too) ----
  const SPEED_SOUND_MAX_S = 20 * 60;
  async function changeSpeed() {
    const k = Number($('#ft-spx', dlg).value) || 2;
    if (busy || !sp || k === 1) return;
    busy = true;
    paint();
    say(t('Changing the speed… {pct}%', { pct: 0 }));
    let input = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M || !window.VideoEncoder || !window.OfflineAudioContext) throw Object.assign(new Error(t('This browser can\'t change the speed of videos. Chrome, Edge and Safari can.')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(sp), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      let vt = null;
      try { vt = await input.getPrimaryVideoTrack(); } catch {}
      if (!vt || !(await vt.canDecode())) throw Object.assign(new Error(t('{name} can\'t be read here.', { name: sp.name })), { mine: 1 });
      const first = await vt.getFirstTimestamp().catch(() => 0);
      const dur = Math.max(0.1, (await vt.computeDuration()) - first);
      const outDur = dur / k;
      let at = null;
      if ($('#ft-spsnd', dlg).checked && outDur <= SPEED_SOUND_MAX_S) {
        at = await input.getPrimaryAudioTrack().catch(() => null);
        if (at && !(await at.canDecode())) at = null;
      }
      const side = Math.min(1, JOIN_SIDE / Math.max(vt.displayWidth, vt.displayHeight));
      const W = Math.max(2, Math.round(vt.displayWidth * side / 2) * 2), H = Math.max(2, Math.round(vt.displayHeight * side / 2) * 2);
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      const vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
      if (!vcodec) throw Object.assign(new Error(t('This browser can\'t change the speed of videos. Chrome, Edge and Safari can.')), { mine: 1 });
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d');
      const vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(vsrc, { frameRate: 30 });
      let asrc = null;
      if (at) {
        const acodec = await M.getFirstEncodableAudioCodec(output.format.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: 48000 });
        if (acodec) { asrc = new M.AudioBufferSource({ codec: acodec, bitrate: M.QUALITY_HIGH }); output.addAudioTrack(asrc); }
      }
      await output.start();
      const sink = new M.VideoSampleSink(vt);
      let last = -1;
      for await (const smp of sink.samples()) {
        if (!dlg.open) { smp.close(); throw Object.assign(new Error(t('Stopped.')), { mine: 1 }); }
        const ts = (smp.timestamp - first) / k;
        const len = Math.max(1 / 30, (smp.duration || 1 / 30) / k);
        if (ts < 0 || (last >= 0 && ts - last < 1 / 30 - 0.002)) { smp.close(); continue; }
        g.fillStyle = '#000';
        g.fillRect(0, 0, W, H);
        smp.drawWithFit(g, { fit: 'contain' });
        smp.close();
        await vsrc.add(ts, Math.min(len, 1));
        last = ts;
        say(t('Changing the speed… {pct}%', { pct: Math.min(99, Math.round((ts / outDur) * 100)) }));
      }
      if (asrc) {
        const RATE = 48000;
        const ctx = new OfflineAudioContext(2, Math.max(1, Math.round(outDur * RATE)), RATE);
        const asink = new M.AudioBufferSink(at);
        for await (const w of asink.buffers()) {
          const when = (w.timestamp - first) / k;
          if (when >= outDur) break;
          const src = ctx.createBufferSource();
          src.buffer = w.buffer;
          src.playbackRate.value = k;
          src.connect(ctx.destination);
          if (when >= 0) src.start(when); else src.start(0, -when * k);
        }
        await asrc.add(await ctx.startRendering());
      }
      vsrc.close();
      asrc?.close();
      await output.finalize();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(sp.name)} (${k}x).mp4`, { type: 'video/mp4' });
      file.note = clock(outDur) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: {len}, {size}.', { len: clock(outDur), size: size(file.size) }));
      wsSend({ type: 'stat', kind: 'ftspeed' });
    } catch (err) {
      if (!err?.mine) console.warn('Speed', err);
      say(err?.mine ? err.message : t('This browser can\'t change the speed of this video. Chrome, Edge and Safari can.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- Photo from a video (2026-12-01): the moment on screen saved as a JPEG or PNG, as many as wanted ----
  function setFrameVideo(f) {
    if (!f) return toast(t('Choose a video'));
    if (fr) URL.revokeObjectURL(fr.url);
    fr = { file: f, url: URL.createObjectURL(f) };
    const v = $('.ft-fvid', dlg);
    v.onerror = () => say(t('This browser can\'t play this video.'));
    v.src = fr.url;
    $('.ft-frbox', dlg).hidden = false;
    results = [];
    say('');
    paint();
  }
  async function grabFrame() {
    const v = $('.ft-fvid', dlg);
    if (busy || !fr) return;
    if (!v.videoWidth) return say(t('Wait for the video to show, then try again.'));
    v.pause();
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const g = c.getContext('2d');
    const type = $('#ft-frfmt', dlg).value === 'image/png' ? 'image/png' : 'image/jpeg';
    if (type === 'image/jpeg') { g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(v, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, type, 0.92));
    if (!blob) return say(t('Something went wrong. Try again.'));
    const sec = v.currentTime;
    const stamp = (Math.floor(sec * 10) / 10).toFixed(1) + 's';
    const file = new File([blob], `${baseName(fr.file.name)} ${stamp}.${type === 'image/png' ? 'png' : 'jpg'}`, { type });
    file.note = `${c.width}×${c.height} · ${size(file.size)}`;
    results = results.filter((x) => x.name !== file.name).concat(file).slice(-MAX_FILES);
    say(t('{n} photos ready.', { n: results.length }));
    wsSend({ type: 'stat', kind: 'ftframe' });
    paint();
  }

  // ---- Photos to a video (2026-12-01): each photo a few seconds, fading into the next, as MP4 ----
  const SS_FPS = 30, SS_FADE = 0.6, SS_STEP = 0.5;
  // Photos to a video: mostly upright phone photos make a tall video, unless the shape was picked (2026-12-16)
  async function showShape() {
    const sel = $('#ft-ssshape', dlg);
    if (sel.dataset.picked) return;
    if (!sel.dataset.watch) { sel.dataset.watch = '1'; sel.addEventListener('change', () => { sel.dataset.picked = '1'; }); }
    let tall = 0, wide = 0;
    for (const f of ss.slice(0, 12)) {
      try { const b = await createImageBitmap(f, { imageOrientation: 'from-image' }); if (b.height > b.width * 1.1) tall++; else if (b.width > b.height * 1.1) wide++; b.close(); } catch {}
    }
    if (!sel.dataset.picked) sel.value = tall > wide ? 'tall' : wide >= tall && wide ? 'wide' : sel.value;
  }
  async function makeSlideshow() {
    if (busy || !ss.length) return;
    busy = true;
    paint();
    say(t('Making the video… {pct}%', { pct: 0 }));
    const sec = Number($('#ft-sssec', dlg).value) || 3;
    const shape = $('#ft-ssshape', dlg).value;
    let prev = null, cur = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M || !window.VideoEncoder) throw Object.assign(new Error(t('This browser can\'t make videos. Chrome, Edge and Safari can.')), { mine: 1 });
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      let [W, H] = shape === 'tall' ? [1080, 1920] : shape === 'sq' ? [1080, 1080] : [1920, 1080];
      let vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
      if (!vcodec) { W = W / 1.5; H = H / 1.5; vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H }); }
      if (!vcodec) throw Object.assign(new Error(t('This browser can\'t make videos. Chrome, Edge and Safari can.')), { mine: 1 });
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      const vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(vsrc, { frameRate: SS_FPS });
      await output.start();
      const draw = (bmp, alpha) => {
        if (!bmp) return;
        const k = Math.min(W / bmp.width, H / bmp.height);
        const w = bmp.width * k, h = bmp.height * k;
        g.globalAlpha = alpha;
        g.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
        g.globalAlpha = 1;
      };
      const black = () => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); };
      const total = ss.length * sec;
      let at = 0, used = 0, bad = 0;
      for (let i = 0; i < ss.length; i++) {
        if (!dlg.open) throw Object.assign(new Error(t('Stopped.')), { mine: 1 });
        try { cur = await createImageBitmap(ss[i], { imageOrientation: 'from-image' }); } catch { bad++; continue; }
        let hold = sec;
        if (prev) {
          const n = Math.round(SS_FADE * SS_FPS);
          for (let j = 1; j <= n; j++) {
            black();
            draw(prev, 1);
            draw(cur, j / n);
            await vsrc.add(at, 1 / SS_FPS);
            at += 1 / SS_FPS;
          }
          hold -= SS_FADE;
          prev.close?.();
        }
        // Still: one frame each half second (so the video can be moved through)
        black();
        draw(cur, 1);
        for (let x = 0; x < hold - 1e-6; x += SS_STEP) {
          const len = Math.min(SS_STEP, hold - x);
          await vsrc.add(at, len);
          at += len;
        }
        prev = cur;
        cur = null;
        used++;
        say(t('Making the video… {pct}%', { pct: Math.min(99, Math.round((at / total) * 100)) }));
      }
      if (!used) throw Object.assign(new Error(t('These pictures could not be opened in this browser.')), { mine: 1 });
      vsrc.close();
      await output.finalize();
      const buf = output.target.buffer;
      if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
      const file = new File([buf], `${baseName(ss[0].name)} (slideshow).mp4`, { type: 'video/mp4' });
      file.note = clock(at) + ' · ' + size(file.size);
      results = [file];
      say(bad ? t('{n} pictures ready. {bad} could not be opened in this browser.', { n: used, bad }) : t('Done: {n} photos in a {len} video.', { n: used, len: clock(at) }));
      wsSend({ type: 'stat', kind: 'ftshow', n: used });
    } catch (err) {
      if (!err?.mine) console.warn('Slideshow', err);
      say(err?.mine ? err.message : t('This browser can\'t make videos. Chrome, Edge and Safari can.'));
    } finally {
      prev?.close?.();
      cur?.close?.();
      busy = false;
      paint();
    }
  }

  // ---- Text to PDF (2026-12-01) ----
  // Lines that fit maxW: words kept together where they can, a word longer than a line broken anywhere (Chinese and
  // Japanese have no spaces). measure(text) gives a width.
  function wrapText(par, measure, maxW) {
    const out = [];
    let line = '';
    for (const word of par.split(/(?<=\s)/)) {
      if (measure((line + word).trimEnd()) <= maxW) { line += word; continue; }
      if (line.trim()) out.push(line.trimEnd());
      line = '';
      let w = word;
      while (measure(w) > maxW && w.length > 1) {
        let n = 1;
        while (n < w.length && measure(w.slice(0, n + 1)) <= maxW) n++;
        out.push(w.slice(0, n));
        w = w.slice(n);
      }
      line = w.trimStart();
    }
    out.push(line.trimEnd());
    return out;
  }
  // Letters Helvetica in a PDF can show (WinAnsi): the text stays text. Anything else is drawn as page pictures.
  const WIN_ANSI = /^[\t\n\x20-\x7e\xa0-\xffŒœŠšŸŽžƒˆ˜–—‘-‚“-„†-•…‰‹›€™]*$/;
  const RTL = /[֐-ࣿיִ-﷿ﹰ-ﻼ]/;
  async function textToPdf() {
    const text = $('#ft-tx', dlg).value.replace(/\r\n?/g, '\n').replace(/\t/g, '    ');
    if (busy || !text.trim()) return;
    busy = true;
    paint();
    say(t('Making the PDF…'));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument, StandardFonts, rgb } = window.PDFLib;
      const [PW, PH] = $('#ft-txsize', dlg).value === 'letter' ? [612, 792] : [595.28, 841.89];
      const fs = Number($('#ft-txfont', dlg).value) || 12;
      const M = 56, LH = fs * 1.45, maxW = PW - 2 * M, perPage = Math.max(1, Math.floor((PH - 2 * M) / LH));
      const doc = await PDFDocument.create();
      const pars = text.split('\n');
      let pages = 0, asText = WIN_ANSI.test(text);
      if (asText) {
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const lines = pars.flatMap((p) => wrapText(p, (s) => font.widthOfTextAtSize(s, fs), maxW));
        for (let i = 0; i < lines.length; i += perPage) {
          const page = doc.addPage([PW, PH]);
          lines.slice(i, i + perPage).forEach((ln, j) => { if (ln) page.drawText(ln, { x: M, y: PH - M - fs - j * LH, size: fs, font, color: rgb(0, 0, 0) }); });
          pages++;
        }
      } else {
        // Every language (Arabic, Chinese, Hindi…): each page drawn by the browser, which knows the letters, at 2×
        const S = 2;
        const c = document.createElement('canvas');
        c.width = Math.round(PW * S);
        c.height = Math.round(PH * S);
        const g = c.getContext('2d');
        const fontCss = `${fs * S}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", "Noto Sans Arabic", Tahoma, sans-serif`;
        g.font = fontCss;
        const lines = pars.flatMap((p) => wrapText(p, (s) => g.measureText(s).width, maxW * S).map((s) => ({ s, rtl: RTL.test(p) })));
        for (let i = 0; i < lines.length; i += perPage) {
          g.fillStyle = '#fff';
          g.fillRect(0, 0, c.width, c.height);
          g.fillStyle = '#000';
          g.font = fontCss;
          g.textBaseline = 'alphabetic';
          lines.slice(i, i + perPage).forEach((ln, j) => {
            if (!ln.s) return;
            g.direction = ln.rtl ? 'rtl' : 'ltr';
            g.textAlign = ln.rtl ? 'right' : 'left';
            g.fillText(ln.s, (ln.rtl ? PW - M : M) * S, (M + fs + j * LH) * S);
          });
          const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
          const img = await doc.embedJpg(new Uint8Array(await blob.arrayBuffer()));
          doc.addPage([PW, PH]).drawImage(img, { x: 0, y: 0, width: PW, height: PH });
          pages++;
          say(t('Making the PDF…') + ` ${pages}`);
        }
      }
      doc.setProducer('OmniBeam (pdf-lib)');
      const bytes = await doc.save();
      const name = ($('#ft-txname', dlg).value.trim() || text.trim().split('\n')[0].slice(0, 40).trim() || 'Text').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim() || 'Text';
      const file = new File([bytes], `${name}.pdf`, { type: 'application/pdf' });
      file.note = t('{n} pages', { n: pages }) + ' · ' + size(file.size);
      results = [file];
      say(asText ? t('Done: one PDF with {n} pages.', { n: pages }) : t('Done: one PDF with {n} pages. Its words are part of the page pictures, so they can\'t be selected.', { n: pages }));
      wsSend({ type: 'stat', kind: 'fttxpdf', n: pages });
    } catch (err) {
      console.warn('Text to PDF', err);
      say(t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }


  // ---- Fill in a PDF form (2026-12-09): the form's own boxes (AcroForm fields, read by pdf-lib) as boxes here ----
  // A name like "form1[0].Page1[0].First_Name[0]" is shown as "First Name". Text in Latin letters gets its look
  // made by pdf-lib (Helvetica) and can be made part of the page; other writing (Arabic, Chinese…) is kept as the
  // field's value and the PDF asks the viewer to draw it (NeedAppearances), since Helvetica has no such letters.
  const FORM_MAX = 400;
  const fieldLabel = (name) => {
    const last = String(name).split('.').filter(Boolean).map((p) => p.replace(/\[\d+\]$/, '')).filter((p) => p && !/^(form|page|topmostsubform|subform)\d*$/i.test(p)).pop() || String(name);
    return last.replace(/[_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim() || String(name);
  };
  async function setFormPdf(f) {
    if (!f || busy) return;
    fm = null;
    paint();
    say(t('Opening {name}…', { name: f.name }));
    try {
      await loadScript(PDFLIB);
      const { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList } = window.PDFLib;
      const bytes = new Uint8Array(await f.arrayBuffer());
      let doc;
      try { doc = await PDFDocument.load(bytes); } catch (err) {
        throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const fields = [];
      for (const fd of doc.getForm().getFields().slice(0, FORM_MAX)) {
        const name = fd.getName();
        const base = { name, label: fieldLabel(name) };
        try {
          if (fd instanceof PDFTextField) fields.push({ ...base, kind: 'text', value: fd.getText() || '', multi: fd.isMultiline(), max: fd.getMaxLength() || 0 });
          else if (fd instanceof PDFCheckBox) fields.push({ ...base, kind: 'check', value: fd.isChecked() });
          else if (fd instanceof PDFDropdown) fields.push({ ...base, kind: 'choice', options: fd.getOptions(), value: fd.getSelected()[0] || '' });
          else if (fd instanceof PDFOptionList) fields.push({ ...base, kind: 'choice', options: fd.getOptions(), value: fd.getSelected()[0] || '' });
          else if (fd instanceof PDFRadioGroup) fields.push({ ...base, kind: 'choice', options: fd.getOptions(), value: fd.getSelected() || '' });
        } catch {}
      }
      fm = { file: f, bytes, fields };
      say(fields.length ? t('{n} boxes to fill in.', { n: fields.length }) : t('This PDF has no boxes to fill in. To write on it anyway, use Sign a PDF.'));
    } catch (err) {
      console.warn('PDF form', err);
      say(err.message || t('Something went wrong. Try again.'));
    }
    paint();
  }
  function paintForm() {
    const n = $('.ft-fmname', dlg);
    n.hidden = !fm;
    if (fm) n.textContent = `${fm.file.name} · ${size(fm.file.size)}`;
    const box = $('.ft-fields', dlg);
    const key = fm ? fm.file.name + fm.file.size + fm.fields.length : '';
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...(fm ? fm.fields : []).map((fd, i) => {
        const id = `ft-fm-${i}`;
        const wrap = document.createElement('div');
        wrap.className = fd.kind === 'check' ? 'ft-fmrow ft-check' : 'ft-fmrow';
        if (fd.kind === 'check') {
          wrap.innerHTML = `<input type="checkbox" id="${id}"> <label for="${id}"></label>`;
          $('input', wrap).checked = !!fd.value;
        } else {
          wrap.innerHTML = `<label for="${id}"></label>` + (fd.kind === 'choice' ? `<select id="${id}"></select>` : fd.multi ? `<textarea id="${id}" rows="3"></textarea>` : `<input type="text" id="${id}" autocomplete="off">`);
          const el = $(`#${id}`, wrap);
          if (fd.kind === 'choice') {
            el.append(Object.assign(document.createElement('option'), { value: '', textContent: '—' }), ...fd.options.map((o) => Object.assign(document.createElement('option'), { value: o, textContent: o })));
          } else if (fd.max) el.maxLength = fd.max;
          el.value = fd.value;
        }
        $('label', wrap).textContent = fd.label;
        $('label', wrap).title = fd.name;
        $('input, select, textarea', wrap).dataset.i = i;
        return wrap;
      }));
    }
    $('.ft-fmflatrow', dlg).hidden = !fm?.fields.length;
    $('[data-act=form]', dlg).disabled = busy || !fm?.fields.length;
  }
  async function saveForm() {
    if (busy || !fm?.fields.length) return;
    busy = true;
    paint();
    say(t('Saving…'));
    try {
      const { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, PDFOptionList, PDFName, PDFBool } = window.PDFLib;
      const doc = await PDFDocument.load(fm.bytes);
      const form = doc.getForm();
      const values = {};
      for (const el of $('.ft-fields', dlg).querySelectorAll('[data-i]')) values[fm.fields[Number(el.dataset.i)].name] = el.type === 'checkbox' ? el.checked : el.value;
      let latin = true, filled = 0;
      for (const fd of form.getFields()) {
        const name = fd.getName();
        if (!(name in values)) continue;
        const v = values[name];
        try {
          if (fd instanceof PDFTextField) { fd.setText(v || undefined); if (!WIN_ANSI.test(v || '')) latin = false; }
          else if (fd instanceof PDFCheckBox) { if (v) fd.check(); else fd.uncheck(); }
          else if (fd instanceof PDFDropdown || fd instanceof PDFOptionList) { if (v) fd.select(v); else fd.clear(); }
          else if (fd instanceof PDFRadioGroup) { if (v) fd.select(v); else fd.clear(); }
          else continue;
          if (v) filled++;
        } catch (err) { console.warn('PDF form field', name, err); }
      }
      const flat = latin && $('#ft-fmflat', dlg).checked;
      if (latin) form.updateFieldAppearances();
      else form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True);
      if (flat) form.flatten();
      doc.setProducer('OmniBeam (pdf-lib)');
      const out = await doc.save({ updateFieldAppearances: false });
      const file = new File([out], `${baseName(fm.file.name)} (${t('filled in')}).pdf`, { type: 'application/pdf' });
      file.note = size(file.size);
      results = [file];
      say(t('Done: {n} boxes filled in.', { n: filled }) + (!latin && $('#ft-fmflat', dlg).checked ? ' ' + t('The answers stay changeable, since they use letters this tool can only keep as text.') : ''));
      wsSend({ type: 'stat', kind: 'ftform', n: filled });
    } catch (err) {
      console.warn('PDF form', err);
      say(t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Page numbers (2026-12-09): a number and/or a line of text on each page (pdf-lib) ----
  // Latin text is real PDF text (Helvetica); other writing is drawn by the browser as a small picture. Pages shown
  // turned (/Rotate) get it the right way up where the reader sees it.
  async function labelOn(doc, font, page, text, at, fs) {
    const { degrees, rgb } = window.PDFLib;
    const box = page.getCropBox();
    const rot = ((page.getRotation().angle % 360) + 360) % 360;
    const [vw, vh] = rot % 180 ? [box.height, box.width] : [box.width, box.height];
    const M = 28;
    // A point as seen -> the page's own coordinates
    const map = (vx, vy) => {
      const [x, y] = rot === 90 ? [box.width - vy, vx] : rot === 180 ? [box.width - vx, box.height - vy] : rot === 270 ? [vy, box.height - vx] : [vx, vy];
      return { x: box.x + x, y: box.y + y, rotate: degrees(rot) };
    };
    const startX = (w) => (at[1] === 'l' ? M : at[1] === 'r' ? vw - M - w : (vw - w) / 2);
    const base = at[0] === 'b' ? M - fs * 0.25 : vh - M - fs * 0.75; // the baseline, as seen
    if (WIN_ANSI.test(text)) {
      const w = font.widthOfTextAtSize(text, fs);
      page.drawText(text, { ...map(startX(w), base), size: fs, font, color: rgb(0.2, 0.2, 0.2) });
      return;
    }
    const S = 4;
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    const css = `${fs * S}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Tahoma, sans-serif`;
    g.font = css;
    c.width = Math.max(1, Math.ceil(g.measureText(text).width) + 4);
    c.height = Math.ceil(fs * S * 1.4);
    g.font = css;
    g.fillStyle = '#333';
    g.textBaseline = 'alphabetic';
    const rtl = RTL.test(text);
    g.direction = rtl ? 'rtl' : 'ltr';
    g.textAlign = rtl ? 'right' : 'left';
    g.fillText(text, rtl ? c.width - 2 : 2, fs * S * 1.05);
    const png = await doc.embedPng(await new Promise((r) => c.toBlob((b) => b.arrayBuffer().then(r), 'image/png')));
    const w = c.width / S, h = c.height / S;
    // The picture's bottom edge sits below the baseline by what is under the letters
    page.drawImage(png, { ...map(startX(w), base - (h - fs * 1.05)), width: w, height: h });
  }
  async function addPageNumbers() {
    if (busy || !pn) return;
    const fmt = $('#ft-pnfmt', dlg).value, pos = $('#ft-pnpos', dlg).value, own = $('#ft-pntext', dlg).value.trim();
    if (fmt === 'none' && !own) return;
    busy = true;
    paint();
    const f = pn;
    try {
      say(t('Opening {name}…', { name: f.name }));
      await loadScript(PDFLIB);
      const { PDFDocument, StandardFonts } = window.PDFLib;
      let doc;
      try { doc = await PDFDocument.load(new Uint8Array(await f.arrayBuffer())); } catch (err) {
        throw new Error(/encrypt/i.test(err?.message || '') ? t('{name} is locked with a password. Open it, save a copy without the password, and try again.', { name: f.name })
          : t('{name} could not be read as a PDF.', { name: f.name }));
      }
      const n = doc.getPageCount();
      if (n > MAX_PAGES) throw new Error(t('This PDF has {n} pages. Up to {max} can be changed here.', { n, max: MAX_PAGES }));
      const font = await doc.embedFont(StandardFonts.Helvetica);
      const fs = Number($('#ft-pnsize', dlg).value) || 11;
      const skip = $('#ft-pnskip', dlg).checked ? 1 : 0;
      const first = Math.max(0, Math.round(Number($('#ft-pnstart', dlg).value) || 0));
      const all = first + (n - skip) - 1;
      // The text goes on the other edge from the number, or where the number would be when there is none
      const textAt = fmt === 'none' ? pos : (pos[0] === 'b' ? 't' : 'b') + 'c';
      const pages = doc.getPages();
      for (let i = skip; i < n; i++) {
        const k = first + i - skip;
        if (fmt !== 'none') await labelOn(doc, font, pages[i], fmt === 'of' ? t('Page {n} of {all}', { n: k, all }) : fmt === 'slash' ? `${k} / ${all}` : String(k), pos, fs);
        if (own) await labelOn(doc, font, pages[i], own, textAt, fs);
        if (i % 20 === 0) say(t('Page {i} of {n}…', { i: i + 1, n }));
      }
      doc.setProducer('OmniBeam (pdf-lib)');
      const out = await doc.save({ useObjectStreams: true });
      const file = new File([out], `${baseName(f.name)} (${t('numbered')}).pdf`, { type: 'application/pdf' });
      file.note = t('{n} pages', { n }) + ' · ' + size(file.size);
      results = [file];
      say(t('Done: one PDF with {n} pages.', { n }));
      wsSend({ type: 'stat', kind: 'ftpnum', n });
    } catch (err) {
      console.warn('Page numbers', err);
      say(err.message || t('Something went wrong. Try again.'));
    } finally {
      busy = false;
      paint();
    }
  }

  // ---- Fit a video to a size (2026-12-09): encoded again (H.264 + AAC, Mediabunny) at the bitrate that fills the
  // size picked, smaller on screen when that bitrate is low. Browsers' encoders often go over the bitrate (a lot for
  // busy pictures), so when it still came out too big it's done again with less: a lower bitrate, then a smaller
  // picture, then 15 frames a second, up to 4 times ----
  const FIT_LOW = 150000; // below this many bits a second for the picture, the video wouldn't be worth watching
  const FIT_SIDES = [1080, 720, 540, 432, 360, 288, 240];
  function fitSide(bps) { return bps >= 4e6 ? 1080 : bps >= 1.8e6 ? 720 : bps >= 800e3 ? 540 : bps >= 400e3 ? 432 : 360; }
  async function fitVideo() {
    if (busy || !fv) return;
    const limit = Number($('#ft-fitmb', dlg).value) * 1000 * 1000;
    const f = fv;
    if (f.size <= limit) return say(t('This video is already smaller than {size}.', { size: size(limit) }));
    busy = true;
    paint();
    say(t('Making it fit… {pct}%', { pct: 0 }));
    let input = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M) throw Object.assign(new Error(t('This browser can\'t do that here')), { mine: 1 });
      input = new M.Input({ source: new M.BlobSource(f), formats: [M.MP4, M.QTFF, M.WEBM, M.MATROSKA] });
      const vt = await input.getPrimaryVideoTrack();
      if (!vt || !(await vt.canDecode())) throw Object.assign(new Error(t('This browser can\'t change this video. Chrome, Edge and Safari can.')), { mine: 1 });
      const at = await input.getPrimaryAudioTrack();
      const dur = await input.computeDuration();
      if (!isFinite(dur) || dur <= 0) throw Object.assign(new Error(t('This browser can\'t change this video. Chrome, Edge and Safari can.')), { mine: 1 });
      const sw = await vt.getSquarePixelWidth(), sh = await vt.getSquarePixelHeight();
      const [w, h] = (await vt.getRotation()) % 180 ? [sh, sw] : [sw, sh];
      const abr = at ? (limit / dur < 60000 ? 32000 : limit / dur < 200000 ? 64000 : 96000) : 0;
      // 6% for the MP4 itself and what the encoder goes over by
      let vbr = Math.floor((limit * 8 * 0.94) / dur - abr);
      if (vbr < FIT_LOW) throw Object.assign(new Error(t('This video is too long to fit in {size} and still be watchable. Trim it first, or pick a bigger size.', { size: size(limit) })), { mine: 1 });
      let file = null;
      let step = 0; // how many sizes smaller than fitSide() after a try that came out too big
      for (let tries = 0; tries < 4; tries++) {
        const side = FIT_SIDES[Math.min(FIT_SIDES.length - 1, FIT_SIDES.indexOf(fitSide(vbr)) + step)];
        const sz = Math.min(w, h) <= side ? {} : w < h ? { width: side } : { height: side };
        const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
        const conv = await M.Conversion.init({ input, output, showWarnings: false, tracks: 'primary',
          video: { ...sz, codec: 'avc', bitrate: vbr, forceTranscode: true, ...(tries >= 3 ? { frameRate: 15 } : {}) },
          audio: at ? { codec: 'aac', bitrate: abr, forceTranscode: true } : { discard: true } });
        if (!conv.isValid || !conv.utilizedTracks.some((tr) => tr.type === 'video')) throw Object.assign(new Error(t('This browser can\'t change this video. Chrome, Edge and Safari can.')), { mine: 1 });
        conv.onProgress = (p) => { if (!dlg.open) conv.cancel(); say(t('Making it fit… {pct}%', { pct: Math.round(p * 100) }) + (tries ? ` (${tries + 1})` : '')); };
        await conv.execute();
        const buf = output.target.buffer;
        if (!buf || !buf.byteLength) throw Object.assign(new Error(t('Something went wrong. Try again.')), { mine: 1 });
        file = new File([buf], `${baseName(f.name)} (${size(limit)}).mp4`, { type: 'video/mp4' });
        if (file.size <= limit) break;
        // Over by a little: less bitrate is enough; by more, a smaller picture too
        const over = file.size / limit;
        vbr = Math.max(FIT_LOW, Math.floor((vbr / over) * 0.9));
        if (over > 1.15 || tries >= 1) step++;
      }
      if (!file || file.size > limit) throw Object.assign(new Error(t('It could not be made smaller than {size}. Trim it first, or pick a bigger size.', { size: size(limit) })), { mine: 1 });
      file.note = `${size(f.size)} → ${size(file.size)}`;
      results = [file];
      say(t('Done: {a} → {b}.', { a: size(f.size), b: size(file.size) }));
      wsSend({ type: 'stat', kind: 'ftfit' });
    } catch (err) {
      if (!err?.mine) console.warn('Fit video', err);
      say(err?.mine ? err.message : t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    } finally {
      try { input && input.dispose(); } catch {}
      busy = false;
      paint();
    }
  }

  // ---- Remove the background (2026-12-09): U²-Net small (u2netp, Apache-2.0, public/bg/) run here by ONNX Runtime
  // Web (MIT, WebAssembly). The model sees the photo at 320×320 and gives how much each point belongs to what is in
  // front; that, smoothly enlarged, becomes the photo's see-through layer. About 20 MB the first time, then cached.
  const ORT = '/bg/ort.wasm.min.js?v=1.31.1';
  const BG_MODEL = '/bg/u2netp.onnx?v=1';
  const BG_SIDE = 320;
  const BG_MAXPX = 4096;
  let bgSession = null;
  async function bgModel() {
    if (bgSession) return bgSession;
    await loadScript(ORT);
    const ort = window.ort;
    if (!ort || typeof WebAssembly !== 'object') throw Object.assign(new Error(t('This browser can\'t do that here')), { mine: 1 });
    ort.env.wasm.wasmPaths = { mjs: `${location.origin}/bg/ort-wasm-simd-threaded.mjs?v=1.31.1`, wasm: `${location.origin}/bg/ort-wasm-simd-threaded.wasm?v=1.31.1` };
    ort.env.wasm.numThreads = 1;
    ort.env.logLevel = 'error';
    const res = await fetch(BG_MODEL);
    if (!res.ok) throw new Error('model ' + res.status);
    bgSession = await ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return bgSession;
  }
  // The same as a grey picture (white = kept), for joining with the person outline
  async function bgMaskRgb(session, bmp) {
    const m = await bgMask(session, bmp);
    const g = m.getContext('2d', { willReadFrequently: true });
    const d = g.getImageData(0, 0, m.width, m.height);
    for (let i = 0; i < d.data.length; i += 4) { const a = d.data[i + 3]; d.data[i] = d.data[i + 1] = d.data[i + 2] = a; d.data[i + 3] = 255; }
    g.putImageData(d, 0, 0);
    return m;
  }
  // The see-through layer for a picture: a BG_SIDE×BG_SIDE canvas, white where it's kept
  async function bgMask(session, bmp) {
    const ort = window.ort;
    const c = Object.assign(document.createElement('canvas'), { width: BG_SIDE, height: BG_SIDE });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(bmp, 0, 0, BG_SIDE, BG_SIDE);
    const px = g.getImageData(0, 0, BG_SIDE, BG_SIDE).data;
    const N = BG_SIDE * BG_SIDE;
    const data = new Float32Array(3 * N);
    let mx = 0;
    for (let i = 0; i < N; i++) mx = Math.max(mx, px[i * 4], px[i * 4 + 1], px[i * 4 + 2]);
    mx = mx || 255;
    const mean = [0.485, 0.456, 0.406], sd = [0.229, 0.224, 0.225];
    for (let i = 0; i < N; i++) for (let k = 0; k < 3; k++) data[k * N + i] = (px[i * 4 + k] / mx - mean[k]) / sd[k];
    const feeds = { [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, BG_SIDE, BG_SIDE]) };
    const out = await session.run(feeds);
    const pred = out[session.outputNames[0]].data;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < N; i++) { lo = Math.min(lo, pred[i]); hi = Math.max(hi, pred[i]); }
    const span = hi - lo || 1;
    const m = g.createImageData(BG_SIDE, BG_SIDE);
    for (let i = 0; i < N; i++) {
      const a = Math.round(((pred[i] - lo) / span) * 255);
      m.data[i * 4] = m.data[i * 4 + 1] = m.data[i * 4 + 2] = 255;
      m.data[i * 4 + 3] = a;
    }
    g.putImageData(m, 0, 0);
    return c;
  }
  // A strongly blurred copy of a picture: drawn at 1/24 of its size, then 1/6, then full size (smoothing blurs it)
  function softCopy(src, W, H) {
    let cur = src;
    for (const d of [24, 6]) {
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.round(W / d)), height: Math.max(2, Math.round(H / d)) });
      const g = c.getContext('2d');
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      g.drawImage(cur, 0, 0, c.width, c.height);
      cur = c;
    }
    return cur;
  }
  async function removeBackground() {
    if (busy || !bgp.length) return;
    busy = true;
    paint();
    const fill = $('#ft-bgfill', dlg).value;
    const own = $('#ft-bgcolour', dlg).value || '#4f8ef7';
    const made = [];
    let behind = null;
    try {
      if (fill === 'photo' && bgPhoto) { try { behind = await createImageBitmap(bgPhoto, { imageOrientation: 'from-image' }); } catch { throw Object.assign(new Error(t('This picture could not be opened.')), { mine: 1 }); } }
      say(t('Getting the tool ready…'));
      const session = await bgModel();
      for (let i = 0; i < bgp.length; i++) {
        if (!dlg.open) break;
        const f = bgp[i];
        say(t('Removing the background: {i} of {n}…', { i: i + 1, n: bgp.length }));
        let bmp;
        try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { continue; }
        const k = Math.min(1, BG_MAXPX / Math.max(bmp.width, bmp.height));
        const W = Math.max(1, Math.round(bmp.width * k)), H = Math.max(1, Math.round(bmp.height * k));
        // A photo of people (a face of some size): the person model, fitted to the photo's edges (2026-12-16);
        // anything else (a thing, a pet): the general model
        let alpha = null;
        try {
          await window.loadSuper3();
          const fc = (await window.Super3.faces(bmp)).filter((b) => b.s > 0.7);
          if (fc[0] && fc[0].w * fc[0].h > 0.004 * bmp.width * bmp.height) { await loadS4(); alpha = await window.Super4.personMatte(bmp, W, H, await bgMaskRgb(session, bmp)); }
        } catch (err) { console.warn('Person outline', err); }
        const c = Object.assign(document.createElement('canvas'), { width: W, height: H });
        const g = c.getContext('2d');
        g.drawImage(bmp, 0, 0, W, H);
        if (alpha) {
          const img = g.getImageData(0, 0, W, H);
          for (let p = 0; p < alpha.length; p++) img.data[p * 4 + 3] = Math.round(alpha[p] * 255);
          g.putImageData(img, 0, 0);
        } else {
          const mask = await bgMask(session, bmp);
          g.globalCompositeOperation = 'destination-in';
          g.imageSmoothingEnabled = true;
          g.imageSmoothingQuality = 'high';
          g.drawImage(mask, 0, 0, W, H);
        }
        if (fill === 'blur') {
          // The photo itself, blurred, behind the person (made small and big again: soft on every browser)
          g.globalCompositeOperation = 'destination-over';
          g.drawImage(softCopy(bmp, W, H), 0, 0, W, H);
        } else if (fill === 'photo' && behind) {
          g.globalCompositeOperation = 'destination-over';
          const k2 = Math.max(W / behind.width, H / behind.height);
          g.drawImage(behind, (W - behind.width * k2) / 2, (H - behind.height * k2) / 2, behind.width * k2, behind.height * k2);
        } else if (fill !== 'none') {
          g.globalCompositeOperation = 'destination-over';
          g.fillStyle = fill === 'colour' ? own : fill;
          g.fillRect(0, 0, W, H);
        }
        g.globalCompositeOperation = 'source-over';
        bmp.close?.();
        const type = fill === 'none' ? 'image/png' : 'image/jpeg';
        const blob = await new Promise((r) => c.toBlob(r, type, 0.92));
        if (i === 0) {
          const pv = $('.ft-bgprev', dlg);
          const s = Math.min(1, 480 / Math.max(W, H));
          pv.width = Math.round(W * s);
          pv.height = Math.round(H * s);
          const pg = pv.getContext('2d');
          pg.clearRect(0, 0, pv.width, pv.height);
          pg.drawImage(c, 0, 0, pv.width, pv.height);
          pv.hidden = false;
        }
        c.width = c.height = 0;
        if (!blob) continue;
        const tag = fill === 'blur' ? t('blurred background') : fill === 'photo' || fill === 'colour' ? t('new background') : t('no background');
        const file = new File([blob], `${baseName(f.name)} (${tag}).${fill === 'none' ? 'png' : 'jpg'}`, { type });
        file.note = size(file.size);
        made.push(file);
      }
      results = made;
      say(made.length ? t('Done: {n} pictures.', { n: made.length }) : t('These pictures could not be opened in this browser.'));
      if (made.length) wsSend({ type: 'stat', kind: fill === 'blur' ? 'ftbgblur' : 'ftbg', n: made.length });
    } catch (err) {
      if (!err?.mine) console.warn('Remove background', err);
      say(err?.mine ? err.message : t('This browser can\'t remove backgrounds. Chrome, Edge, Firefox and Safari can.'));
    } finally {
      busy = false;
      behind?.close?.();
      paint();
    }
  }

  // ---- What was made ----
  function sendOut() {
    const id = $('.ft-send select', dlg).value;
    const p = peers.get(id);
    if (!p) return toast(t('No device here yet'));
    if (!results.length) return;
    const files = results.slice();
    dlg.close();
    p.sendFiles(files);
  }
  function saveOut() {
    results.forEach((f, i) => setTimeout(() => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(f);
      a.download = f.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }, i * 300));
  }

  // ---- Every tool, one level up (2026-12-19) ----
  // Files dropped on the window or pasted (Ctrl+V) go into the tool on screen; a file held from Preview or a
  // result to use again waits in the bar on top until a tool is tapped. pick() above takes them instead of
  // opening the file chooser: the tool's own "Choose…" button is clicked, so each tool keeps its own rules.
  let queued = null;   // File[] the next pick() takes
  let refused = false; // that pick() found none it can use
  let taken = false;
  let held = null;     // File[] waiting for a tool
  let madeSeen = null;
  const PICKS = '[data-act^="add-"]:not([data-act="add-sign"]), [data-act=unzip], [data-act=ic-pick], [data-s6^="add-"], [data-s7=pick], [data-s8=pick], [data-s8=a], [data-s9=pick], [data-s11=pick], [data-s12=pick], [data-s13=pick], [data-s15=pick], [data-s16=pick], [data-s17=pick], [data-s18=pick], [data-s19=pick]';
  const RECENT_KEY = 'omnibeam-ft-recent';
  const KIND_EXT = { 'image/': /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif|dng|cr2|cr3|nef|arw|raf|orf|rw2)$/i, 'video/': /\.(mp4|m4v|mov|webm|mkv)$/i, 'audio/': /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i };
  function fits(f, accept) {
    if (!accept) return true;
    const type = (f.type || '').toLowerCase(), name = f.name || '';
    return accept.split(',').map((a) => a.trim().toLowerCase()).some((a) => {
      if (!a) return false;
      if (a[0] === '.') return name.toLowerCase().endsWith(a);
      if (a.endsWith('/*')) { const k = a.slice(0, -1); return type.startsWith(k) || (!type && !!KIND_EXT[k]?.test(name)); }
      return type === a;
    });
  }
  const groupOf = (f) => (isPdf(f) ? 'pdf' : /^image\//.test(f.type) || KIND_EXT['image/'].test(f.name) ? 'img'
    : /^(video|audio)\//.test(f.type) || KIND_EXT['video/'].test(f.name) || KIND_EXT['audio/'].test(f.name) ? 'av' : 'file');
  const tabName = (name) => $(`[data-tab=${name}]`, dlg)?.textContent || name;
  async function feed() {
    if (!held?.length) return false;
    if (busy) { say(t('Wait until this tool has finished.')); return false; }
    const name = tab;
    if (S6_TABS[name]) await mountS6(name);
    if (tab !== name || !held) return false;
    const pane = $(`[data-pane=${name}]`, dlg);
    const b = pane && [...pane.querySelectorAll(PICKS)].find((x) => !x.disabled && x.getClientRects().length);
    if (!b) { say(t('{tool} doesn\'t take files. Tap another tool.', { tool: tabName(name) })); return false; }
    const files = held;
    queued = files;
    refused = taken = false;
    b.click();
    queued = null;
    if (!taken) {
      say(files.length === 1 ? t('{tool} can\'t open {name}. Tap another tool.', { tool: tabName(name), name: files[0].name })
        : t('{tool} can\'t open these files. Tap another tool.', { tool: tabName(name) }));
      return false;
    }
    held = null;
    paintHeld();
    say(t('Added to {tool}.', { tool: tabName(name) }));
    return true;
  }
  function paintHeld() {
    const box = $('.ft-held', dlg);
    box.hidden = !held?.length;
    if (held?.length) $('span', box).textContent = '📎 ' + (held.length === 1 ? held[0].name : t('{n} files', { n: held.length })) + ' · ' + t('Tap the tool to use');
  }
  // Keep files until a tool is tapped, with the group that fits the first one open
  function hold(files, from) {
    files = [...(files || [])].filter((f) => f instanceof Blob).map((f) => (f instanceof File ? f : new File([f], f.name || 'file', { type: f.type })));
    if (!files.length) return;
    held = files;
    const cat = groupOf(files[0]);
    if (catOf(tab) !== cat) showTab(lastTab[cat] || CATS[cat][0]);
    paintHeld();
    say(t('Tap the tool to use'));
    if (from) wsSend({ type: 'stat', kind: from });
  }
  // Dropped or pasted: into the tool on screen when it takes them, else held for the right group
  async function take(files) {
    if (!files.length || busy) return;
    wsSend({ type: 'stat', kind: 'ftdrop' });
    const same = catOf(tab) === groupOf(files[0]);
    held = files;
    if (same && await feed()) return;
    hold(files);
  }
  function wireDrop() {
    let depth = 0;
    const has = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    dlg.addEventListener('dragenter', (e) => { if (!has(e)) return; e.preventDefault(); depth++; dlg.classList.add('ft-dropping'); });
    dlg.addEventListener('dragover', (e) => { if (!has(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
    dlg.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; dlg.classList.remove('ft-dropping'); } });
    dlg.addEventListener('drop', (e) => {
      depth = 0;
      dlg.classList.remove('ft-dropping');
      if (!has(e)) return;
      e.preventDefault();
      e.stopPropagation();
      take([...e.dataTransfer.files]);
    });
    dlg.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (!files.length) return;
      e.preventDefault();
      // A pasted screenshot is called image.png everywhere: name it by the date and time instead
      take(files.map((f) => (/^image\.\w+$/i.test(f.name) ? new File([f], `${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}.${f.name.split('.').pop()}`, { type: f.type }) : f)));
    });
  }
  // Tools used lately, newest first, as a row of chips on top
  function remember(name) {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((x) => typeof x === 'string' && catOf(x) && CATS[catOf(x)].includes(x)); } catch {}
    list = [name, ...list.filter((x) => x !== name)].slice(0, 5);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list)); } catch {}
    paintRecent();
  }
  function paintRecent() {
    const box = $('.ft-recent', dlg);
    let list = [];
    try { list = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter((x) => typeof x === 'string' && $(`[data-tab=${x}]`, dlg)); } catch {}
    box.hidden = !list.length;
    const label = Object.assign(document.createElement('small'), { textContent: t('Used lately') });
    box.replaceChildren(label, ...list.map((name) => {
      const b = Object.assign(document.createElement('button'), { type: 'button', textContent: tabName(name) });
      b.dataset.recent = name;
      return b;
    }));
  }
  function outRow(f, i) {
    const li = row(f, i, results.length, false);
    if (typeof previewKind === 'function' && previewKind(f)) {
      const n = $('.n', li);
      n.classList.add('pv');
      n.setAttribute('role', 'button');
      n.tabIndex = 0;
      n.dataset.act = 'pv';
      n.title = t('Preview');
      n.onclick = (e) => { e.stopPropagation(); previewOut(i); };
      n.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); previewOut(i); } };
    }
    return li;
  }
  function previewOut(i) {
    const f = results[i];
    if (!f) return;
    loadMedia().then(() => window.Media.preview({ name: f.name, size: f.size, mime: f.type, blob: f, fromTools: true }), (err) => toast(err.message));
  }
  function paintMore() {
    const more = $('.ft-more', dlg);
    if (!more) return;
    $('[data-act=out-link]', dlg).hidden = !window.OmniLink?.available?.();
    let canShare = false;
    try { canShare = !!results.length && isPhone && !!navigator.canShare?.({ files: results }); } catch {}
    $('[data-act=out-share]', dlg).hidden = !canShare;
    $('[data-act=out-zip]', dlg).hidden = results.length < 2;
    for (const b of more.querySelectorAll('button')) b.disabled = busy;
  }
  function chainOut() {
    if (!results.length || busy) return;
    const files = results.slice();
    results = [];
    paint();
    hold(files, 'ftchain');
  }
  function linkOut() {
    if (!results.length || !window.OmniLink?.available?.()) return;
    const files = results.slice();
    dlg.close();
    wsSend({ type: 'stat', kind: 'ftoutlink' });
    window.OmniLink.share(files);
  }
  async function shareOut() {
    if (!results.length) return;
    try {
      await navigator.share({ files: results.slice() });
      wsSend({ type: 'stat', kind: 'ftoutshare' });
    } catch (err) {
      if (err?.name !== 'AbortError') toast(t('Something went wrong. Try again.'));
    }
  }
  async function zipOut() {
    if (results.length < 2 || busy) return;
    busy = true;
    paint();
    say(t('Preparing ZIP…'));
    try {
      if (!window.More) await loadMore();
      const blob = await window.More.makeZip(results.map((f) => ({ name: f.name, blob: f })));
      const zip = new File([blob], window.More.zipName(results), { type: 'application/zip' });
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(zip), download: zip.name });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      say('');
      wsSend({ type: 'stat', kind: 'ftoutzip' });
    } catch (err) {
      console.warn('ZIP of results', err);
      say(t('Could not create the ZIP'));
    } finally {
      busy = false;
      paint();
    }
  }

  function open(peer = null, which = null) {
    dialog();
    target = peer || null;
    showTab(which || tab);
    say('');
    paint();
    paintRecent();
    paintHeld();
    if (!dlg.open) {
      dlg.showModal();
      // Start on the title, not on the first chip (on iPhone that drew a ring around Used lately)
      const h = $('#ft-title', dlg);
      h.tabIndex = -1;
      h.focus({ preventScroll: true });
    }
  }
  window.addEventListener('omnibeam-peer-left', () => { if (dlg?.open) paint(); });

  // ---- Blur faces and number plates, Sharpen and enlarge, Clean up the sound (2026-12-14): the work is in super3.js ----
  const loadS3 = () => window.loadSuper3();
  function s3Preview(key, c) {
    const pv = $(`[data-k=${key}]`, dlg);
    if (!c) { pv.hidden = true; return; }
    pv.width = c.width;
    pv.height = c.height;
    pv.getContext('2d').drawImage(c, 0, 0);
    pv.hidden = false;
  }
  async function blurFaces() {
    if (busy || !fcp.length) return;
    busy = true;
    paint();
    try {
      say(t('Getting the tool ready…'));
      await loadS3();
      const opts = { faces: $('#ft-fcface', dlg).checked, plates: $('#ft-fcplate', dlg).checked };
      const { files, found } = await window.Super3.blurFiles(fcp, opts, (i, n) => { if (i < n) say(t('Looking at photo {i} of {n}…', { i: i + 1, n })); });
      results = files;
      s3Preview('fc-prev', files[0]?.preview);
      say(files.length ? t('Done: {n} blurred in {p} photos. Check them before you share.', { n: found, p: files.length }) : t('These pictures could not be opened in this browser.'));
    } catch (err) {
      console.warn('Blur faces', err);
      say(err?.mine ? err.message : t('This browser can\'t do that here'));
    } finally { busy = false; paint(); }
  }
  async function sharpenPhoto() {
    if (busy || !shp) return;
    busy = true;
    paint();
    try {
      say(t('Getting the tool ready…'));
      await loadS3();
      const f = await window.Super3.sharpen(shp, (i, n) => say(t('Making it sharper: {p}%', { p: Math.round((i / n) * 100) })));
      results = [f];
      s3Preview('sh-prev', f.preview);
      say(t('Done: {size}.', { size: f.note }));
    } catch (err) {
      console.warn('Sharpen', err);
      say(err?.mine ? err.message : t('This browser can\'t do that here'));
    } finally { busy = false; paint(); }
  }
  async function cleanSound() {
    if (busy || !cln) return;
    busy = true;
    paint();
    try {
      say(t('Getting the tool ready…'));
      await loadS3();
      const f = await window.Super3.cleanSound(cln, (text) => say(text));
      f.note = size(f.size);
      results = [f];
      say(t('Done. Play it below or send it.'));
    } catch (err) {
      console.warn('Clean sound', err);
      say(err?.mine ? err.message : t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    } finally { busy = false; paint(); }
  }

  // ---- 2026-12-15: open RAR / 7z / TAR, Split a video for Status, Find duplicate photos, Passport photo (super4.js) ----
  const loadS4 = () => window.loadSuper4();
  const failSay = (err, what, fallback) => {
    if (!err?.mine) console.warn(what, err);
    say(err?.mine ? err.message : fallback);
  };
  async function openArchiveFile(f) {
    if (busy || !f) return;
    busy = true;
    paint();
    say(t('Opening {name}…', { name: f.name }));
    let arc = null;
    try {
      await loadS4();
      arc = await window.Super4.openArchive(f);
      const made = await arc.files((i, n) => say(t('Taking out file {i} of {n}…', { i: Math.max(1, i), n })));
      results = made;
      say(t('Done: {n} files taken out.', { n: made.length }));
      wsSend({ type: 'stat', kind: 'ftarc', n: made.length });
    } catch (err) {
      failSay(err, 'Archive', t('{name} could not be opened. It may be damaged, or packed in a way this can\'t read.', { name: f.name }));
    } finally {
      arc?.close();
      busy = false;
      paint();
    }
  }
  async function splitVideo() {
    if (busy || !spl) return;
    busy = true;
    paint();
    say(t('Getting the tool ready…'));
    try {
      await loadS4();
      const secs = Number($('#ft-svlen', dlg).value) || 60;
      const parts = await window.Super4.splitVideo(spl, secs, (i, n, p) => say(t('Making part {i} of {n}… {pct}%', { i: i + 1, n, pct: Math.round(p * 100) })), () => !dlg.open);
      results = parts;
      say(t('Done: {n} parts. Send them, or save them and post them in order.', { n: parts.length }));
    } catch (err) {
      failSay(err, 'Split video', t('This browser can\'t change this video. Chrome, Edge and Safari can.'));
    } finally { busy = false; paint(); }
  }
  // Find duplicate photos: the photos (and, on a computer, the folder they came from), then groups to tick
  function dupesReset() {
    for (const u of dup?.urls || []) URL.revokeObjectURL(u);
    $('.ft-dupes', dlg).hidden = true;
    $('.ft-dupes', dlg).replaceChildren();
  }
  function setDupes(items, root = null) {
    dupesReset();
    const max = 3000;
    dup = items.length ? { items: items.slice(0, max), root, found: null, keep: new Set(), extra: new Set(), urls: [] } : null;
    if (items.length > max) say(t('Only the first {n} photos are looked at.', { n: max }));
    paint();
  }
  async function pickDupesFolder() {
    let root;
    try { root = await window.showDirectoryPicker({ id: 'omnibeam-dupes', mode: 'readwrite' }); } catch { return; }
    say(t('Looking in the folder…'));
    try {
      await loadS4();
      const items = await window.Super4.folderPhotos(root, (n) => say(t('{n} photos found so far…', { n })));
      if (!items.length) return say(t('No photos in this folder.'));
      setDupes(items, root);
      say('');
    } catch (err) { failSay(err, 'Dupes folder', t('This folder could not be read.')); }
  }
  async function findDupes() {
    if (busy || !dup || dup.items.length < 2) return;
    busy = true;
    paint();
    dupesReset();
    try {
      say(t('Getting the tool ready…'));
      await loadS4();
      const found = await window.Super4.findDupes(dup.items, (i, n) => say(t('Looking at photo {i} of {n}…', { i: Math.min(n, i + 1), n })), () => !dlg.open);
      dup.found = found;
      dup.keep = new Set(dup.items.map((_, i) => i));
      dup.extra = new Set();
      for (const g of found.groups) for (const i of g.items) if (i !== g.keep) { dup.keep.delete(i); dup.extra.add(i); }
      paintDupes();
      const extra = dup.extra.size;
      say(found.groups.length || found.blurry.length
        ? t('Found {g} sets of duplicates ({n} extra photos) and {b} blurry photos. The ticked ones are kept.', { g: found.groups.length, n: extra, b: found.blurry.length })
        : t('No duplicates or blurry photos found.'));
    } catch (err) {
      failSay(err, 'Dupes', t('This browser can\'t do that here'));
    } finally { busy = false; paint(); }
  }
  function paintDupes() {
    const box = $('.ft-dupes', dlg);
    const { found, items } = dup;
    const thumb = (i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'ft-dthumb';
      b.dataset.i = i;
      const url = URL.createObjectURL(items[i].file);
      dup.urls.push(url);
      b.innerHTML = '<img alt="" loading="lazy" decoding="async"><span></span>';
      $('img', b).src = url;
      $('span', b).textContent = items[i].path || items[i].file.name;
      b.title = `${items[i].path || items[i].file.name} · ${size(items[i].file.size)}`;
      b.setAttribute('aria-pressed', String(dup.keep.has(i)));
      b.onclick = () => {
        if (dup.keep.has(i)) { dup.keep.delete(i); dup.extra.add(i); } else { dup.keep.add(i); dup.extra.delete(i); }
        b.setAttribute('aria-pressed', String(dup.keep.has(i)));
        paint();
      };
      return b;
    };
    const section = (title, list) => {
      const d = document.createElement('div');
      d.className = 'ft-dgroup';
      d.innerHTML = '<h5></h5><div class="ft-thumbs"></div>';
      $('h5', d).textContent = title;
      $('.ft-thumbs', d).append(...list.map(thumb));
      return d;
    };
    const parts = found.groups.slice(0, 300).map((g, k) => section(`${k + 1}. ${g.same ? t('The same photo') : t('Look almost the same')}`, [g.keep, ...g.items.filter((i) => i !== g.keep)]));
    if (found.blurry.length) parts.push(section(t('Blurry photos'), found.blurry.slice(0, 300)));
    box.replaceChildren(...parts);
    box.hidden = !parts.length;
  }
  // The photos ticked, ready to send or save (the others left out)
  function dupesKeep() {
    if (!dup?.found) return;
    results = dup.items.filter((_, i) => dup.keep.has(i)).map((it) => it.file);
    say(t('{n} photos kept, {x} left out.', { n: results.length, x: dup.items.length - results.length }));
    paint();
  }
  async function dupesMove() {
    if (busy || !dup?.root || !dup.extra.size) return;
    busy = true;
    paint();
    try {
      const n = await window.Super4.moveExtras(dup.root, [...dup.extra].map((i) => dup.items[i]));
      say(t('Moved {n} photos to the folder "{folder}" inside {name}.', { n, folder: window.Super4.EXTRA_DIR, name: dup.root.name }));
      wsSend({ type: 'stat', kind: 'ftdupesmove', n });
      dup.items = dup.items.filter((it) => it.dir !== null);
      dup.found = null;
      dupesReset();
    } catch (err) { failSay(err, 'Dupes move', t('The photos could not be moved. Check that the folder may be changed.')); }
    finally { busy = false; paint(); }
  }
  // Passport photo: the face is found as soon as the photo is chosen; the preview follows the size and sliders
  async function setPassport(f) {
    if (!f || busy) return;
    psp?.bmp?.close?.();
    psp = { file: f };
    $('#ft-ppzoom', dlg).value = '1';
    $('#ft-ppup', dlg).value = '0';
    $('.ft-ppprev', dlg).hidden = true;
    busy = true;
    paint();
    try {
      say(t('Looking for the face…'));
      await loadS4();
      const got = await window.Super4.passportFace(f);
      if (psp?.file !== f) return;
      Object.assign(psp, got);
      passportPreview();
      psp.notes = got.notes || [];
      passportSay();
    } catch (err) {
      psp = null;
      failSay(err, 'Passport face', t('This browser can\'t do that here'));
    } finally { busy = false; paint(); }
  }
  // What to check: the notes about the photo (turned, tilted, small) and the sides where the photo ends too soon
  function passportSay() {
    const edges = psp?.edges;
    const notes = (psp?.notes || []).slice();
    if (edges?.top || edges?.side) notes.push(t('The photo ends too close to the head, so the edge is filled in. A photo with more space around the head is better.'));
    else if (edges?.bottom) notes.push(t('The photo ends above the shoulders, so the bottom is filled in. A photo that shows the shoulders is better.'));
    say(notes.length ? notes.join(' ') : t('Check the preview, then tap Make the passport photo.'));
  }
  function passportPreview() {
    if (!psp?.face || !window.Super4) return;
    const c = window.Super4.passportCanvas(psp.bmp, psp.face, $('#ft-ppsize', dlg).value, Number($('#ft-ppzoom', dlg).value), Number($('#ft-ppup', dlg).value));
    psp.edges = c.edges;
    if (!busy) passportSay();
    const pv = $('.ft-ppprev', dlg);
    const k = Math.min(1, 300 / c.height);
    pv.width = Math.round(c.width * k);
    pv.height = Math.round(c.height * k);
    const g = pv.getContext('2d');
    g.drawImage(c, 0, 0, pv.width, pv.height);
    // Guides: where the top of the head and the chin should be
    g.strokeStyle = 'rgba(46,158,91,.8)';
    g.setLineDash([4, 4]);
    for (const y of window.Super4.passportGuides($('#ft-ppsize', dlg).value, Number($('#ft-ppzoom', dlg).value), Number($('#ft-ppup', dlg).value))) { g.beginPath(); g.moveTo(0, y * pv.height); g.lineTo(pv.width, y * pv.height); g.stroke(); }
    c.width = c.height = 0;
    pv.hidden = false;
  }
  async function makePassport() {
    if (busy || !psp?.face) return;
    busy = true;
    paint();
    try {
      say(t('Getting the tool ready…'));
      await window.Super3.session('person');
      const preset = $('#ft-ppsize', dlg).value;
      say(t('Making the background plain…'));
      const photo = await window.Super4.passportPhoto(psp.bmp, psp.face, preset, {
        zoom: Number($('#ft-ppzoom', dlg).value), up: Number($('#ft-ppup', dlg).value), fill: $('#ft-ppbg', dlg).value,
      });
      const sheet = window.Super4.passportSheet(photo);
      results = await window.Super4.passportFiles(psp.file, photo, sheet, preset);
      const pv = $('.ft-ppprev', dlg);
      pv.getContext('2d').drawImage(photo, 0, 0, pv.width, pv.height);
      say(t('Done: the photo and a sheet of {n} to print.', { n: sheet.n }));
    } catch (err) {
      failSay(err, 'Passport', t('This browser can\'t remove backgrounds. Chrome, Edge, Firefox and Safari can.'));
    } finally { busy = false; paint(); }
  }

  // ID card copy (2026-12-15): each side's corners are found when the photo is chosen, and can be dragged
  async function setIdSide(name, f) {
    if (!f || busy) return;
    busy = true;
    paint();
    try {
      say(t('Finding the card…'));
      if (!window.IdCopy) await window.loadSuper5();
      ic[name] = await window.IdCopy.loadSide(f);
      say(ic[name].found ? t('Check the corners, then tap Make the copy.') : t('The card\'s edges were not found: drag the four corners onto it.'));
    } catch (err) {
      failSay(err, 'ID copy', t('This picture could not be opened in this browser.'));
    } finally { busy = false; paintId(); paint(); }
  }
  function idTurn(name) {
    const side = ic[name];
    if (!side) return;
    side.quad = window.IdCopy.turn(side.quad);
    ic.eds[name]?.draw();
  }
  function paintId() {
    for (const name of ['front', 'back']) {
      const el = $(`.ft-icside[data-side=${name}]`, dlg);
      const side = ic[name];
      const cv = $('.ft-iced', el);
      cv.hidden = !side;
      $('[data-act=ic-turn]', el).hidden = !side;
      const x = $('[data-act=ic-x]', el);
      if (x) x.hidden = !side;
      if (side) ic.eds[name] = window.IdCopy.editor(cv, side);
      else delete ic.eds[name];
    }
    $('[data-k=ic-drag]', dlg).hidden = !ic.front && !ic.back;
  }
  async function makeIdCopy() {
    if (busy || !ic.front) return;
    busy = true;
    paint();
    try {
      say(t('Making the copy…'));
      await obSleep(30);
      const opts = { card: $('#ft-iccard', dlg).value, paper: $('#ft-icpaper', dlg).value, size: $('#ft-icsize', dlg).value, tone: $('#ft-ictone', dlg).value };
      const page = window.IdCopy.makePage([ic.front, ic.back], opts);
      results = await window.IdCopy.pageFiles(page, opts);
      page.width = page.height = 0;
      say(ic.back ? t('Done: both sides on one page, as a PDF and a picture.') : t('Done: the card on one page, as a PDF and a picture.'));
    } catch (err) {
      failSay(err, 'ID copy', t('This browser can\'t do that here'));
    } finally { busy = false; paint(); }
  }

  // A /#tool=<tab> link from a File tools page (app.js openToolFromLink): only a tool that exists opens
  const openTab = (name) => Object.values(CATS).flat().includes(name) && (open(null, name), true);
  window.FileTools = { open, openTab, merge, resize, gifLzw, setPagesPdf, setGifVideo, setSignPdf, setSmall: (f) => { small = f; paint(); }, shrinkPdf, clRows, setCollage: (fs) => { cl = fs.slice(0, CL_MAX); paint(); }, makeCollage, setToPdf: (fs) => { tp = fs.slice(0, TP_MAX); paint(); }, photosToPdf, setToPics: (f) => { ti = f; paint(); }, pdfToPictures, setMark: (fs, text, pos) => { wm = fs.slice(0, MAX_FILES); if (text != null) $('#ft-wmtext', dlg).value = text; if (pos) $('#ft-wmpos', dlg).value = pos; paint(); }, addWatermark, drawMark, setZip: (fs) => { zp = fs.slice(0, ZIP_MAX_FILES); paint(); }, packZip, unzipFile, setLock: (fs, pw) => { lk = fs.slice(0, MAX_FILES); if (pw != null) $('#ft-lkpw', dlg).value = pw; paint(); }, lockFiles, setJoin: (fs) => { jn = fs.slice(0, JOIN_MAX); paint(); }, joinVideos, setFixVideo, fixVideo, setPdfText: (f) => { pt = f; paint(); }, pdfToText, setRename: (fs, name, num) => { rn = fs.slice(0, MAX_FILES); if (name != null) $('#ft-rnname', dlg).value = name; if (num != null) $('#ft-rnnum', dlg).checked = num; paint(); }, renameFiles, setSound, trimSound, setSpeed: (f, k, sound) => { sp = f; if (k) $('#ft-spx', dlg).value = String(k); if (sound != null) $('#ft-spsnd', dlg).checked = sound; paint(); }, changeSpeed, setFrameVideo, grabFrame, setShow: (fs, sec, shape) => { ss = fs.slice(0, SS_MAX); if (sec) $('#ft-sssec', dlg).value = String(sec); if (shape) $('#ft-ssshape', dlg).value = shape; paint(); }, makeSlideshow, setText: (text, name) => { $('#ft-tx', dlg).value = text; if (name != null) $('#ft-txname', dlg).value = name; paint(); }, textToPdf, wrapText, setFormPdf, saveForm, formFields: () => fm?.fields || [], setPageNumbers: (f) => { pn = f; paint(); }, addPageNumbers, setFit: (f, mb) => { fv = f; const sel = $('#ft-fitmb', dlg); if (mb && ![...sel.options].some((o) => o.value === String(mb))) sel.append(Object.assign(document.createElement('option'), { value: String(mb), textContent: `${mb} MB` })); if (mb) sel.value = String(mb); paint(); }, fitVideo, setBackground: (fs, fill) => { bgp = fs.slice(0, BG_MAX); if (fill) $('#ft-bgfill', dlg).value = fill; paint(); }, removeBackground, setFaces: (fs, faces = true, plates = true) => { fcp = fs.slice(0, BG_MAX); $('#ft-fcface', dlg).checked = faces; $('#ft-fcplate', dlg).checked = plates; paint(); }, blurFaces, setSharpen: (f) => { shp = f; paint(); }, sharpenPhoto, setClean: (f) => { cln = f; paint(); }, cleanSound, setSplit: (f, secs) => { spl = f; if (secs) $('#ft-svlen', dlg).value = String(secs); paint(); }, splitVideo, setDupes, findDupes, dupesKeep, dupes: () => dup, setPassport, makePassport, setIdSide, idSides: () => ic, makeIdCopy, idTurn, openArchiveFile, s6: (name) => (S6_TABS[name] ? mountS6(name) : Promise.resolve(null)), signAt: (x, y) => { if (sg) { sg.marks.push({ p: sg.at, x, y, w: 0.3, date: !!$('#ft-sgdate', dlg).checked }); paintSign(); } }, add: (kind, files) => { if (kind === 'pdf') pdfs = pdfs.concat(files); else pics = pics.concat(files); paint(); }, results: () => results, hold: (files, from) => { dialog(); hold(files, from); }, held: () => held, fits };
})();
