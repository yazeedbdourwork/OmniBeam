// OmniBeam: a shared whiteboard to draw on together with other devices (More… on a device → Whiteboard).
// Loaded by app.js when first used. Everyone sees the same board: what one draws shows on the others as it is drawn.
// The board is always 1600 × 1000 points, so a drawing lands in the same place everywhere; each screen can zoom in
// and move around on it (pinch, Ctrl + wheel, the + / − buttons, or the Move tool).
// Tools: pen, highlighter, eraser, line, arrow, rectangle, circle, text, laser pointer; 6 colours and any colour;
// 3 sizes; Undo and Redo (your own; Ctrl+Z, Ctrl+Y); pictures (button, paste or drop); pages, each with its own
// background (plain, grid, lined, chalkboard); Save picture and Send as picture (to everyone on the board).
// 2026-11-30 (v3): drawing keeps showing on the other devices after a connection drops for a moment, and a device
// that dropped off (or closed the board and opened it again) comes back on the board by itself, without a new invite.
// 2026-11-29 (v2): more than two devices. The one that started the board can add others ("Add a device"); it passes
// everything between them (each device keeps only one connection: to it). Each device sees the others' pointers.
// The board is kept on this device (IndexedDB 'omnibeam-board', one per device you draw with, the last 10) and comes
// back the next time you open the whiteboard with the same device. New board empties it for everyone.
// Nothing is kept on the server: everything goes over the encrypted device connections.
// Messages {t:'wb', a}: 'open' asks the other device to open the board (it is asked first: Open / Not now);
// 'here' it is open; 'no' not now; 'bye' closed it; 'who' {n:[names]} who else is on the board (from the starter);
// 'all' {s:[items], pages, first} what it already has (in parts); 'pt' {id, pg, c, w, e, h, p:[x, y, …]} new points
// of a line; 'add' {o:item} a shape, text, picture or a line back (Redo); 'img' {id, i, n, d} a picture's data in
// parts; 'del' {id}; 'clear' {pg} one page (none: all, v1); 'new' a new empty board; 'page' {id, bg} a page added or
// its background; 'ptr' {x, y, pg, l (laser), off, n (name), who} where someone points.
// An item: { id, pg (page id), k: 's' line (default) | 'l' straight line | 'a' arrow | 'r' rectangle | 'o' circle |
// 't' text | 'i' picture, c colour, w width (text: letter size), e eraser, h highlighter, p points, x text }.
// 2026-12-25 (v4, "super upgrade"): Select (move, resize, recolour, duplicate, bring to front, delete anyone's
// item; drag a box to pick several), sticky notes, triangle and diamond, Fill and Dashed, an eraser that takes whole
// lines away, stamps (emoji), smoother pen lines, Shift for straight lines / squares, "Show everyone this page",
// Save all pages as one PDF, a dotted paper, pasted text becomes text, one key per tool (V P H E X L A R O T N S K,
// Space to move), Delete, Ctrl+D, Ctrl+A, arrow keys. Undo and Redo also take back moves, changes and deletes.
// New messages: 'mod' {o:[items], top} items changed (or brought to front); 'rm' {ids} items taken away (anyone's);
// 'go' {pg} everyone to this page. New item kinds 'g' triangle, 'd' diamond, 'n' sticky note {p:[x, y, w, h],
// c paper colour, w letter size, x text}; f fill, ds dashed.
// 2026-12-27 (v5): Mind map (M): tap the board for a main idea, tap an idea (or Tab while typing, or + on its
// bar) for a new idea that branches from it, Enter while typing for one next to it. The ideas are sticky notes
// with mm (a rounded bubble) and par (the idea it branches from); the curved lines are drawn from par, so they
// follow when an idea is moved. Older versions show the ideas as plain notes.
// It uses app.js's helpers ($, t, toast, peers, randomHex, escapeHtml…) directly.
'use strict';
(function () {
  const W = 1600, H = 1000;
  const COLORS = ['#111111', '#e5383b', '#1e6ff2', '#1a9a4b', '#f4a100', '#8e44ad'];
  const SIZES = [4, 10, 24];
  const TEXT_SIZES = [32, 56, 96];
  const BGS = ['plain', 'grid', 'lined', 'dots', 'chalk'];
  const KINDS = ['s', 'l', 'a', 'r', 'o', 'g', 'd', 't', 'i', 'n'];
  const STAMPS = ['👍', '❤️', '⭐', '✅', '❌', '❓', '😂', '🎉', '👉', '🔥'];
  const NOTE = { '#111111': '#fff176', '#e5383b': '#ffab91', '#1e6ff2': '#90caf9', '#1a9a4b': '#a5d6a7', '#f4a100': '#ffcc80', '#8e44ad': '#ce93d8' };
  const NOTE_W = 260, NOTE_FONT = 28;
  const TOOL_KEYS = { v: 'select', p: 'pen', h: 'hl', e: 'erase', x: 'wipe', l: 'line', a: 'arrow', r: 'rect', o: 'circle', t: 'text', n: 'note', m: 'mind', s: 'stamp', k: 'laser' };
  const MIND_FONT = 26, MIND_ROOT = 32;
  const SHAPES = { line: 'l', arrow: 'a', rect: 'r', circle: 'o', tri: 'g', dia: 'd' };
  const MAX_ITEMS = 3000;
  const MAX_POINTS = 4000; // per line
  const MAX_PAGES = 20;
  const MAX_MEMBERS = 5; // other devices on one board
  const MAX_IMGS = 30;
  const IMG_CHUNK = 24000;
  const KEEP = 10; // boards kept on this device
  const ICON = {
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/><path d="M14 6l3 3"/>',
    hl: '<path d="M9 14l-3 6h6l1-3"/><path d="M9 14l8-10 4 3-8 10z"/>',
    erase: '<path d="M7 20h12"/><path d="M4 15l9-9 6 6-7 7H8z"/>',
    line: '<path d="M5 19L19 5"/>',
    arrow: '<path d="M5 19L19 5M10 5h9v9"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1"/>',
    circle: '<circle cx="12" cy="12" r="8"/>',
    text: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>',
    laser: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
    hand: '<path d="M8 12V5a1.5 1.5 0 013 0v6M11 11V3.5a1.5 1.5 0 013 0V11M14 11V5a1.5 1.5 0 013 0v8c0 4-2.5 7-6 7s-5-2-7-5l-1.5-2.5a1.5 1.5 0 012.5-1.6L8 13"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9a5 5 0 000 10h3"/>',
    clear: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    pic: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M21 16l-5-5-8 8"/>',
    send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4z"/>',
    save: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    add: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c.5-4 3.5-6 7-6s6.5 2 7 6M19 8v6M16 11h6"/>',
    new: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M12 11v6M9 14h6"/>',
    close: '<path d="M18 6L6 18M6 6l12 12"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    select: '<path d="M5 3l14 8-6 1.5L10 19z"/>',
    wipe: '<path d="M4 20h16"/><path d="M8 16l-3-3 8-8 6 6-5 5"/><path d="M10 9l5 5"/>',
    tri: '<path d="M12 4l9 16H3z"/>',
    dia: '<path d="M12 3l9 9-9 9-9-9z"/>',
    note: '<path d="M4 4h16v11l-5 5H4z"/><path d="M15 20v-5h5"/>',
    mind: '<rect x="8" y="9.5" width="8" height="5" rx="2.5"/><circle cx="4" cy="5" r="2"/><circle cx="20" cy="5" r="2"/><circle cx="20" cy="19" r="2"/><path d="M9 10L5.5 6.3M15 10l3.5-3.7M15 14l3.5 3.7"/>',
    idea: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    stamp: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 007 0M9 9.5h.01M15 9.5h.01"/>',
    fill: '<rect x="4" y="6" width="16" height="12" rx="1" fill="currentColor" fill-opacity=".35"/>',
    dash: '<path d="M3 12h3M10 12h4M18 12h3"/>',
    dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/>',
    front: '<rect x="8" y="8" width="12" height="12" rx="1" fill="currentColor" fill-opacity=".35"/><path d="M4 15V5a1 1 0 011-1h10"/>',
    del: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    pdf: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13h6M9 17h4"/>',
    prev: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
  const STYLE = `
.board-dialog { width: 100vw; height: 100dvh; max-width: 100vw; max-height: 100dvh; margin: 0; padding: 0; border: 0; border-radius: 0; display: flex; flex-direction: column; overflow: hidden; }
.board-dialog:not([open]) { display: none; }
#dlg-board.board-dialog:modal { margin: 0; width: 100vw; height: 100vh; height: 100dvh; max-height: 100vh; max-height: 100dvh; }
.board-dialog svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.wb-head { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid rgba(127,127,127,.25); flex-wrap: wrap; }
.wb-head .wb-name { flex: 1 1 150px; min-width: 0; }
.wb-head h3 { margin: 0; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-who { display: block; font-size: 12px; opacity: .75; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wb-who:empty { display: none; }
.wb-head .hb { height: 36px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 13px; padding: 0 9px; }
.wb-head .hb[hidden] { display: none; }
.wb-head select { height: 36px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; font: inherit; font-size: 13px; padding: 0 6px; }
.wb-head select option { color: #111; }
@media (max-width: 900px) { .wb-head .hb span { display: none; } }
.wb-tools { display: flex; align-items: center; gap: 5px; padding: 6px 10px; flex-wrap: wrap; border-bottom: 1px solid rgba(127,127,127,.18); }
.wb-tools .sw { width: 28px; height: 28px; border-radius: 50%; border: 3px solid transparent; cursor: pointer; padding: 0; box-shadow: inset 0 0 0 1px rgba(127,127,127,.4); flex: none; }
.wb-tools .sw[aria-pressed="true"] { border-color: var(--accent, #5248e8); }
.wb-tools .wb-pick { width: 30px; height: 30px; padding: 0; border: 0; border-radius: 50%; background: conic-gradient(red, yellow, lime, cyan, blue, magenta, red); cursor: pointer; flex: none; }
.wb-tools .wb-pick::-webkit-color-swatch-wrapper { padding: 3px; }
.wb-tools .wb-pick::-webkit-color-swatch { border-radius: 50%; border: 0; }
.wb-tools .wb-pick[data-on="1"] { outline: 3px solid var(--accent, #5248e8); }
.wb-tools .sz, .wb-tools .tl { min-width: 34px; height: 34px; border-radius: 10px; border: 1px solid rgba(127,127,127,.35); background: transparent; color: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 4px; font: inherit; font-size: 13px; padding: 0 6px; flex: none; }
.wb-tools .sz i { display: block; border-radius: 50%; background: currentColor; }
.wb-tools [aria-pressed="true"].sz, .wb-tools [aria-pressed="true"].tl { background: var(--accent, #5248e8); color: #fff; border-color: transparent; }
.wb-tools .tl:disabled { opacity: .4; cursor: default; }
.wb-tools .wb-row { display: contents; }
.wb-tools .sep { width: 1px; height: 24px; background: rgba(127,127,127,.3); margin: 0 2px; flex: none; }
.wb-stage { flex: 1; position: relative; background: rgba(127,127,127,.14); overflow: hidden; touch-action: none; min-height: 0; }
.wb-stage canvas { position: absolute; left: 0; top: 0; touch-action: none; display: block; }
.wb-stage canvas.wb-ink { cursor: crosshair; }
.wb-stage[data-tool="hand"] canvas.wb-ink { cursor: grab; }
.wb-stage[data-tool="text"] canvas.wb-ink { cursor: text; }
.wb-stage canvas.wb-over { pointer-events: none; }
.wb-paper { position: absolute; background: #fff; box-shadow: 0 1px 6px rgba(0,0,0,.2); pointer-events: none; }
.wb-paper[data-bg="grid"] { background-image: linear-gradient(rgba(60,110,200,.18) 1px, transparent 1px), linear-gradient(90deg, rgba(60,110,200,.18) 1px, transparent 1px); }
.wb-paper[data-bg="lined"] { background-image: linear-gradient(transparent calc(100% - 1px), rgba(60,110,200,.28) 1px); }
.wb-paper[data-bg="dots"] { background-image: radial-gradient(circle, rgba(60,110,200,.38) 1.4px, transparent 1.6px); }
.wb-paper[data-bg="chalk"] { background: #1f3a2e; }
.wb-stage[data-tool="select"] canvas.wb-ink { cursor: default; }
.wb-stage[data-tool="note"] canvas.wb-ink, .wb-stage[data-tool="stamp"] canvas.wb-ink { cursor: copy; }
.wb-stage[data-tool="wipe"] canvas.wb-ink { cursor: cell; }
.wb-stamps { display: flex; gap: 2px; flex: none; }
.wb-stamps[hidden] { display: none; }
.wb-stamps button { width: 34px; height: 34px; border: 1px solid transparent; border-radius: 9px; background: transparent; font-size: 20px; line-height: 1; cursor: pointer; padding: 0; }
.wb-stamps button[aria-pressed="true"] { border-color: var(--accent, #5248e8); background: rgba(82,72,232,.12); }
.wb-selbar { position: absolute; z-index: 3; display: flex; gap: 2px; padding: 3px; border-radius: 11px; background: rgba(28,28,34,.9); color: #fff; transform: translate(-50%, -100%); white-space: nowrap; }
.wb-selbar[hidden] { display: none; }
.wb-selbar button { width: 34px; height: 34px; border: 0; border-radius: 8px; background: transparent; color: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; }
.wb-selbar button:hover { background: rgba(255,255,255,.16); }
.wb-text.wb-note-edit { border-radius: 6px; border-style: solid; box-shadow: 0 2px 8px rgba(0,0,0,.25); overflow: auto; color: #222; }
.wb-note { position: absolute; top: 10px; left: 50%; transform: translateX(-50%); padding: 6px 14px; border-radius: 10px; background: rgba(20,20,26,.8); color: #fff; font-size: 13px; pointer-events: none; max-width: calc(100% - 24px); text-align: center; z-index: 2; }
.wb-note[hidden] { display: none; }
.wb-zoom, .wb-pages { position: absolute; bottom: 10px; display: flex; align-items: center; gap: 4px; padding: 4px; border-radius: 12px; background: rgba(28,28,34,.82); color: #fff; z-index: 2; font-size: 13px; }
.wb-zoom { right: 10px; }
.wb-pages { left: 10px; }
.wb-zoom button, .wb-pages button { width: 32px; height: 32px; border: 0; border-radius: 9px; background: transparent; color: inherit; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; padding: 0; }
.wb-zoom button:hover, .wb-pages button:hover { background: rgba(255,255,255,.14); }
.wb-pages button:disabled { opacity: .35; cursor: default; }
.wb-zoom output, .wb-pages output { min-width: 44px; text-align: center; padding: 0 2px; white-space: nowrap; }
.wb-text { position: absolute; z-index: 3; min-width: 120px; min-height: 1.4em; padding: 2px 4px; border: 2px dashed var(--accent, #5248e8); background: rgba(255,255,255,.9); color: #111; font-family: system-ui, sans-serif; line-height: 1.2; resize: none; overflow: hidden; outline: none; }
.wb-ptr { position: absolute; z-index: 2; pointer-events: none; transform: translate(-50%, -50%); }
.wb-ptr i { display: block; width: 12px; height: 12px; border-radius: 50%; border: 2px solid #fff; box-shadow: 0 0 0 1px rgba(0,0,0,.3); }
.wb-ptr b { position: absolute; left: 12px; top: 10px; font-size: 11px; font-weight: 600; color: #fff; padding: 1px 6px; border-radius: 6px; white-space: nowrap; }
.wb-list { display: flex; flex-direction: column; gap: 6px; margin: 10px 0; }
.wb-list button { text-align: start; }
@media (max-width: 640px) {
  .wb-head, .wb-tools .wb-row { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
  .wb-head { padding-top: calc(6px + env(safe-area-inset-top, 0px)); }
  .wb-tools { flex-direction: column; flex-wrap: nowrap; align-items: stretch; padding: 4px 0; gap: 4px; }
  .wb-tools .wb-row { display: flex; align-items: center; gap: 5px; padding: 0 10px; }
  .wb-tools > .sep { display: none; }
  .wb-head::-webkit-scrollbar, .wb-tools .wb-row::-webkit-scrollbar { display: none; }
  .wb-head .wb-name { flex: 1 0 110px; }
  .wb-head .hb { padding: 0 7px; flex: none; }
  .wb-head select { max-width: 96px; flex: none; }
  .wb-head .btn { flex: none; }
}
`;
  let styled = false;
  let dlg = null, stage = null, ink = null, ctx = null, over = null, octx = null, paper = null;
  let dpr = 1;
  const view = { s: 1, fit: 1, z: 1, ox: 0, oy: 0 };
  // Who is on the board
  let hub = false;          // this device started it (and passes things between the others)
  const members = new Map(); // id -> peer, the devices this one is connected with on the board
  const invited = new Map(); // id -> peer, asked to open it (hub)
  let others = [];          // names of everyone else on the board (from the hub, for a guest)
  let key = '';             // kept-board key
  // The board
  let pages = [];           // [{ id, bg }]
  let page = 0;             // the page shown here (index)
  let items = [];           // in drawing order, all pages
  const imgs = new Map();   // picture id -> data URL
  const imgEls = new Map(); // picture id -> loaded <img>
  const imgParts = new Map(); // picture id -> { n, parts: [] } still arriving
  const live = new Map();   // id -> line still being drawn by someone else
  let undos = [], redos = [];
  // Tools
  let tool = 'pen', color = COLORS[0], size = 0; // size: 0 1 2 (SIZES, TEXT_SIZES)
  let mine = null, pending = [], flushTimer = 0, shape = null;
  let fill = false, dash = false, stamp = STAMPS[0];
  let sel = new Set();      // ids of the items picked with Select
  let drag = null;          // Select: { mode: 'move' | 'size' | 'box', at, before, box, was, moved, sent }
  let wiped = null;         // whole-line eraser: items taken away in this stroke
  let spaceHand = false;    // Space held: move the board
  let modTimer = 0;
  const pointers = new Map(); // pointerId -> {x, y} (screen) for pinch
  let pinch = null, pan = null;
  const ptrs = new Map();   // who -> { name, x, y, pg, at, trail: [[x, y, at]] }
  let myTrail = [];
  let lastPtr = 0;
  let overRaf = 0, redrawRaf = 0, saveTimer = 0;
  const asked = new Map();  // peer id -> time we showed an invite (not twice at once)
  // Devices on this board whose connection to OmniBeam dropped (a phone's screen off, Wi-Fi changing). When one comes
  // back (as a new device card) it is asked again on its own and goes on drawing, with no new invite to answer.
  const lost = new Map();   // name -> { pair, at }
  let lostTimer = 0;
  const LOST_FOR = 10 * 60 * 1000;
  const pairOf = (p) => (p.pairSecret ? String(p.pairSecret).slice(0, 16) : '');
  // A device that was on this board just now, or the one this board is kept for
  function known(p) {
    const l = lost.get(p.info.name);
    if (l && Date.now() - l.at < LOST_FOR && (!l.pair || !pairOf(p) || l.pair === pairOf(p))) return true;
    return !!key && keyOf(p) === key;
  }
  let askDlg = null;

  function addStyle() {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = STYLE;
    document.head.appendChild(s);
  }
  const pgId = () => pages[page]?.id;
  const onPage = (x) => x.pg === pgId();
  const nameColor = (name) => {
    let h = 0;
    for (const c of String(name)) h = (h * 31 + c.charCodeAt(0)) % 360;
    return `hsl(${h} 75% 45%)`;
  };
  // 2026-11-30 (v3): a board message is never lost when the connection between two devices dropped for a moment
  // (a phone's screen going off, Wi-Fi changing): it waits here, the connection is made again, and it goes out in
  // order. Before, it was thrown away without a word and the drawing stopped showing on the other device.
  const outbox = new Map(); // peer id -> [messages] waiting for the connection
  const live_ = (p) => peers.get(p.info.id) || p;
  function sendTo(p, obj) {
    p = live_(p);
    const msg = { t: 'wb', ...obj };
    const q = outbox.get(p.info.id);
    if (!q && (p.direct || p.relayed)) {
      try { p.sendJson(msg); return true; } catch {}
    }
    if (peers.get(p.info.id) !== p) return false; // gone (it is joined again when it comes back)
    if (q) { if (q.length < 20000 && obj.a !== 'ptr') q.push(msg); return true; }
    outbox.set(p.info.id, obj.a === 'ptr' ? [] : [msg]); // (a pointer is not kept: only where it is now matters)
    // Only one of the two starts the connection (both at once can leave a connection that works one way only)
    setTimeout(() => reconnect(p), first(p) ? 0 : 2500);
    return true;
  }
  const first = (p) => String(me.id) < String(p.info.id);
  async function reconnect(p, tries = 0) {
    try { await p.connect(); } catch {}
    const q = outbox.get(p.info.id);
    if (!q) return;
    if (peers.get(p.info.id) !== p) { outbox.delete(p.info.id); return; }
    if (!p.direct && !p.relayed) {
      if (tries < 6) setTimeout(() => reconnect(p, tries + 1), 1500 * (tries + 1));
      else outbox.delete(p.info.id);
      return;
    }
    outbox.delete(p.info.id);
    for (let i = 0; i < q.length; i++) {
      try { p.sendJson(q[i]); } catch { outbox.set(p.info.id, q.slice(i)); setTimeout(() => reconnect(p, tries + 1), 1500); return; }
    }
  }
  // To everyone on the board (a guest: to the hub), except one
  function send(obj, except) {
    let ok = false;
    for (const p of members.values()) if (p !== except && sendTo(p, obj)) ok = true;
    return ok;
  }
  function note(text) {
    const el = $('.wb-note', dlg);
    el.textContent = text || '';
    el.hidden = !text;
  }
  function changed() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(keep, 1500);
    paintButtons();
  }

  // ---- The window ----
  function dialog() {
    if (dlg) return dlg;
    addStyle();
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-board';
    dlg.className = 'board-dialog';
    dlg.setAttribute('aria-labelledby', 'wb-title');
    const sw = COLORS.map((c, i) => `<button type="button" class="sw" data-color="${c}" style="background:${c}" aria-pressed="${i ? 'false' : 'true'}"></button>`).join('');
    const sz = SIZES.map((s, i) => `<button type="button" class="sz" data-size="${i}" aria-pressed="${i ? 'false' : 'true'}"><i style="width:${Math.min(18, s)}px;height:${Math.min(18, s)}px"></i></button>`).join('');
    const tools = ['select', 'pen', 'hl', 'erase', 'wipe', 'line', 'arrow', 'rect', 'circle', 'tri', 'dia', 'text', 'note', 'mind', 'stamp', 'laser', 'hand']
      .map((k) => `<button type="button" class="tl" data-tool="${k}" aria-pressed="${k === 'pen'}">${svg(k)}</button>`).join('');
    const hb = (act, icon) => `<button type="button" class="hb" data-act="${act}">${svg(icon)}<span></span></button>`;
    dlg.innerHTML = `<div class="wb-head"><div class="wb-name"><h3 id="wb-title"></h3><span class="wb-who" role="status" aria-live="polite"></span></div>
        ${hb('invite', 'add')}${hb('picture', 'pic')}<select class="wb-bg">${BGS.map((b) => `<option value="${b}"></option>`).join('')}</select>
        ${hb('send', 'send')}${hb('save', 'save')}${hb('pdf', 'pdf')}${hb('new', 'new')}
        <button type="button" class="btn ghost small" data-act="close"></button></div>
      <div class="wb-tools"><div class="wb-row">${tools}</div><span class="sep"></span><div class="wb-row"><button type="button" class="tl" data-act="undo">${svg('undo')}</button>
        <button type="button" class="tl" data-act="redo">${svg('redo')}</button>
        <button type="button" class="tl" data-act="clear">${svg('clear')}</button><span class="sep"></span>${sw}<input type="color" class="wb-pick" value="#ff6699"><span class="sep"></span>${sz}<span class="sep"></span><button type="button" class="tl" data-act="fill" aria-pressed="false">${svg('fill')}</button><button type="button" class="tl" data-act="dash" aria-pressed="false">${svg('dash')}</button>
        <div class="wb-stamps" hidden>${STAMPS.map((x, i) => `<button type="button" data-stamp="${x}" aria-pressed="${!i}">${x}</button>`).join('')}</div></div></div>
      <div class="wb-stage" data-tool="pen"><div class="wb-paper"></div><canvas class="wb-ink"></canvas><canvas class="wb-over"></canvas>
        <div class="wb-note" hidden></div>
        <div class="wb-selbar" hidden><button type="button" data-act="idea" hidden>${svg('idea')}</button><button type="button" data-act="dup">${svg('dup')}</button><button type="button" data-act="front">${svg('front')}</button><button type="button" data-act="del">${svg('del')}</button></div>
        <div class="wb-pages"><button type="button" data-act="prev">${svg('prev')}</button><output></output><button type="button" data-act="next">${svg('next')}</button><button type="button" data-act="addpage">${svg('plus')}</button><button type="button" data-act="follow">${svg('eye')}</button></div>
        <div class="wb-zoom"><button type="button" data-act="zout">${svg('minus')}</button><output></output><button type="button" data-act="zin">${svg('plus')}</button><button type="button" data-act="zfit">${svg('fit')}</button></div>
        <input type="file" accept="image/*" hidden></div>`;
    const label = (el, text) => { el.setAttribute('aria-label', text); el.title = text; const sp = $('span', el); if (sp) sp.textContent = text; };
    const names = { select: 'Select', pen: 'Pen', hl: 'Highlighter', erase: 'Eraser', wipe: 'Erase whole lines', line: 'Line', arrow: 'Arrow', rect: 'Rectangle', circle: 'Circle', tri: 'Triangle', dia: 'Diamond', text: 'Text', note: 'Sticky note', mind: 'Mind map', stamp: 'Stamp', laser: 'Laser pointer', hand: 'Move and zoom' };
    const keyOfTool = Object.fromEntries(Object.entries(TOOL_KEYS).map(([k, v]) => [v, k.toUpperCase()]));
    for (const b of dlg.querySelectorAll('[data-tool]')) {
      const k = b.dataset.tool;
      label(b, t(names[k]));
      if (keyOfTool[k]) b.title += ` (${keyOfTool[k]})`;
    }
    const acts = { idea: 'Add an idea', invite: 'Add a device', picture: 'Add a picture', send: 'Send as picture', save: 'Save picture', pdf: 'Save all pages as PDF', new: 'New board', undo: 'Undo', redo: 'Redo', clear: 'Clear', prev: 'Previous page', next: 'Next page', addpage: 'Add a page', follow: 'Show everyone this page', zout: 'Zoom out', zin: 'Zoom in', zfit: 'Fit to screen', fill: 'Fill', dash: 'Dashed', dup: 'Duplicate', front: 'Bring to front', del: 'Delete' };
    for (const [act, text] of Object.entries(acts)) label($(`[data-act=${act}]`, dlg), t(text));
    for (const b of dlg.querySelectorAll('[data-stamp]')) b.setAttribute('aria-label', t('Stamp'));
    $('[data-act=close]', dlg).textContent = t('Close');
    const bg = $('.wb-bg', dlg);
    label(bg, t('Background'));
    const bgNames = { plain: 'Plain', grid: 'Grid', lined: 'Lined', dots: 'Dots', chalk: 'Chalkboard' };
    for (const o of bg.options) o.textContent = t(bgNames[o.value]);
    for (const b of dlg.querySelectorAll('.sw')) b.setAttribute('aria-label', t('Colour'));
    label($('.wb-pick', dlg), t('More colours'));
    SIZES.forEach((s, i) => dlg.querySelectorAll('.sz')[i].setAttribute('aria-label', [t('Thin'), t('Medium'), t('Thick')][i]));
    stage = $('.wb-stage', dlg);
    paper = $('.wb-paper', dlg);
    ink = $('canvas.wb-ink', dlg);
    over = $('canvas.wb-over', dlg);
    ink.setAttribute('aria-label', t('Whiteboard'));
    ink.setAttribute('role', 'img');
    ctx = ink.getContext('2d');
    octx = over.getContext('2d');
    dlg.addEventListener('click', onClick);
    bg.addEventListener('change', () => setBg(bg.value));
    $('.wb-pick', dlg).addEventListener('input', (e) => { pickColor(e.target.value, null); });
    const fileIn = $('input[type=file]', dlg);
    fileIn.addEventListener('change', () => { const f = fileIn.files[0]; fileIn.value = ''; if (f) addPicture(f); });
    dlg.addEventListener('close', onClose);
    // Escape takes the selection away first; only the next one closes the board
    dlg.addEventListener('cancel', (e) => { if (sel.size || $('.wb-text', dlg)) { e.preventDefault(); sel.clear(); paintLater(); } });
    document.addEventListener('keydown', (e) => { if (dlg.open && !dlg.querySelector('dialog[open]')) onKey(e); });
    dlg.addEventListener('paste', (e) => {
      if (e.target.closest?.('.wb-text')) return;
      const f = [...(e.clipboardData?.files || [])].find((x) => /^image\//.test(x.type));
      if (f) { e.preventDefault(); addPicture(f); return; }
      // Copied words become text on the board, in the middle of what is shown
      const text = (e.clipboardData?.getData('text/plain') || '').replace(/\r/g, '').trim().slice(0, 500);
      if (!text) return;
      e.preventDefault();
      const r = stage.getBoundingClientRect();
      const fs = TEXT_SIZES[size];
      const lines = text.split('\n');
      const tw = Math.max(...lines.map((l) => measure(l, fs)));
      const x = Math.round(Math.max(0, Math.min(W - tw, (r.width / 2 - view.ox) / view.s - tw / 2)));
      const y = Math.round(Math.max(0, Math.min(H - fs * 1.2 * lines.length, (r.height / 2 - view.oy) / view.s - fs * 0.6 * lines.length)));
      addMine({ id: randomHex(6), pg: pgId(), k: 't', c: color, w: fs, p: [x, y], x: text, me: 1 });
    });
    stage.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
    stage.addEventListener('drop', (e) => {
      const f = [...(e.dataTransfer?.files || [])].find((x) => /^image\//.test(x.type));
      if (!f) return;
      e.preventDefault();
      e.stopPropagation();
      addPicture(f, boardPoint(e));
    });
    ink.addEventListener('pointerdown', down);
    ink.addEventListener('pointermove', move);
    ink.addEventListener('pointerup', up);
    ink.addEventListener('pointercancel', up);
    ink.addEventListener('pointerleave', () => { if (!mine && !shape) send({ a: 'ptr', off: 1 }); });
    ink.addEventListener('dblclick', (e) => {
      if (tool !== 'select' && tool !== 'note' && tool !== 'text') return;
      const s = hit(...boardPoint(e));
      if (s && (s.k === 't' || s.k === 'n')) { e.preventDefault(); editItem(s); }
    });
    document.addEventListener('keyup', (e) => { if (e.key === ' ' && spaceHand) { spaceHand = false; stage.dataset.tool = tool; } });
    ink.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', fit);
    document.body.append(dlg);
    return dlg;
  }
  function onClick(e) {
    const b = e.target.closest('button');
    if (!b || !dlg.contains(b)) return;
    if (b.closest('.wb-confirm')) return;
    if (b.dataset.color) pickColor(b.dataset.color, b);
    else if (b.dataset.size) {
      size = Number(b.dataset.size);
      pressed('.sz', b);
      if (selected().length) changeSel((s) => { if (s.k === 't') s.w = TEXT_SIZES[size]; else if (s.k !== 'i' && s.k !== 'n') s.w = SIZES[size]; });
    } else if (b.dataset.stamp) { stamp = b.dataset.stamp; pressed('[data-stamp]', b); }
    else if (b.dataset.tool) setTool(b.dataset.tool);
    else {
      const act = b.dataset.act;
      if (act === 'undo') undo();
      else if (act === 'redo') redo();
      else if (act === 'clear') clearAsk();
      else if (act === 'save') savePicture();
      else if (act === 'send') sendPicture();
      else if (act === 'picture') $('input[type=file]', dlg).click();
      else if (act === 'new') newAsk();
      else if (act === 'invite') pickDevice();
      else if (act === 'prev') goPage(page - 1);
      else if (act === 'next') goPage(page + 1);
      else if (act === 'addpage') addPage();
      else if (act === 'zin') zoomAt(view.z * 1.4);
      else if (act === 'zout') zoomAt(view.z / 1.4);
      else if (act === 'zfit') { view.z = 1; fit(); }
      else if (act === 'fill' || act === 'dash') toggle(act);
      else if (act === 'idea') ideaFromSel();
      else if (act === 'dup') duplicate();
      else if (act === 'front') toFront();
      else if (act === 'del') removeSel();
      else if (act === 'follow') follow();
      else if (act === 'pdf') savePdf();
      else if (act === 'close') dlg.close();
    }
  }
  function onClose() {
    send({ a: 'bye' });
    keep();
    lost.clear();
    clearInterval(lostTimer);
    lostTimer = 0;
    members.clear();
    invited.clear();
    others = [];
    live.clear();
    ptrs.clear();
    mine = null;
    shape = null;
    sel.clear();
    drag = null;
    hub = false;
    $('.wb-text', dlg)?.remove();
  }
  function onKey(e) {
    if (e.target.closest?.('.wb-text, input, select, textarea') || e.target.closest?.('.wb-confirm')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    else if (mod && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redo(); }
    else if (mod && (e.key === '+' || e.key === '=')) { e.preventDefault(); zoomAt(view.z * 1.4); }
    else if (mod && e.key === '-') { e.preventDefault(); zoomAt(view.z / 1.4); }
    else if (mod && e.key === '0') { e.preventDefault(); view.z = 1; fit(); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicate(); }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); setTool('select'); sel = new Set(items.filter((x) => onPage(x) && !x.e).map((x) => x.id)); paintLater(); }
    else if (mod || e.altKey) return;
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selected().length) { e.preventDefault(); removeSel(); }
    else if ((e.key === 'Tab' || e.key === 'Enter') && selected().length === 1 && selected()[0].mm) { e.preventDefault(); ideaFromSel(e.key === 'Enter'); }
    else if (e.key === 'Escape' && sel.size) { e.preventDefault(); sel.clear(); paintLater(); }
    else if (/^Arrow/.test(e.key) && selected().length) {
      e.preventDefault();
      const d = e.shiftKey ? 20 : 2;
      const dx = e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0, dy = e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0;
      changeSel((s) => xform(s, (x, y) => [x + dx, y + dy], 1));
    } else if (e.key === ' ' && !spaceHand && !e.repeat) { e.preventDefault(); spaceHand = true; stage.dataset.tool = 'hand'; }
    else if (!e.shiftKey && TOOL_KEYS[e.key.toLowerCase()]) { e.preventDefault(); setTool(TOOL_KEYS[e.key.toLowerCase()]); }
  }
  function pressed(sel, on) {
    for (const b of dlg.querySelectorAll(sel)) b.setAttribute('aria-pressed', String(b === on));
  }
  function pickColor(c, btn) {
    color = c;
    pressed('.sw', btn);
    $('.wb-pick', dlg).dataset.on = btn ? '0' : '1';
    if (selected().length) return changeSel((s) => { if (s.k === 'n') s.c = pastel(c); else if (s.k !== 'i') s.c = c; });
    if (['erase', 'wipe', 'hand', 'laser', 'select', 'stamp'].includes(tool)) setTool('pen');
  }
  function setTool(k) {
    tool = k;
    pressed('[data-tool]', $(`[data-tool=${k}]`, dlg));
    stage.dataset.tool = k;
    $('.wb-stamps', dlg).hidden = k !== 'stamp';
    if (k !== 'select' && sel.size) { sel.clear(); paintLater(); }
  }
  // Fill and Dashed: for what is drawn next, and for what is selected
  function toggle(act) {
    if (act === 'fill') fill = !fill; else dash = !dash;
    $(`[data-act=${act}]`, dlg).setAttribute('aria-pressed', String(act === 'fill' ? fill : dash));
    const on = act === 'fill' ? fill : dash;
    if (selected().length) changeSel((s) => {
      if (act === 'fill' && s.k && 'rogd'.includes(s.k)) { if (on) s.f = 1; else delete s.f; }
      if (act === 'dash' && !['t', 'i', 'n'].includes(s.k) && !s.e && !s.h) { if (on) s.ds = 1; else delete s.ds; }
    });
  }
  // A sticky note's paper for a pen colour
  function pastel(c) {
    if (NOTE[c]) return NOTE[c];
    const n = parseInt(c.slice(1), 16);
    const mix = (v) => Math.round(v + (255 - v) * 0.55);
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => mix(v).toString(16).padStart(2, '0')).join('');
  }
  function paintButtons() {
    if (!dlg) return;
    $('[data-act=undo]', dlg).disabled = !undos.length;
    $('[data-act=redo]', dlg).disabled = !redos.length;
    $('.wb-pages output', dlg).textContent = t('Page {n} of {total}', { n: page + 1, total: pages.length });
    $('[data-act=prev]', dlg).disabled = page <= 0;
    $('[data-act=next]', dlg).disabled = page >= pages.length - 1;
    $('[data-act=addpage]', dlg).disabled = pages.length >= MAX_PAGES;
    $('.wb-bg', dlg).value = pages[page]?.bg || 'plain';
    $('[data-act=invite]', dlg).hidden = !hub && members.size > 0;
  }

  // ---- The view: zoom and move ----
  function fit() {
    if (!dlg?.open) return;
    const r = stage.getBoundingClientRect();
    dpr = Math.min(3, window.devicePixelRatio || 1);
    for (const c of [ink, over]) {
      c.width = Math.max(1, Math.round(r.width * dpr));
      c.height = Math.max(1, Math.round(r.height * dpr));
      c.style.width = r.width + 'px';
      c.style.height = r.height + 'px';
    }
    view.fit = Math.max(0.05, Math.min((r.width - 16) / W, (r.height - 70) / H, (r.height - 16) / H));
    if (view.z <= 1) {
      view.z = 1;
      view.s = view.fit;
      view.ox = (r.width - W * view.s) / 2;
      view.oy = Math.max(8, (r.height - H * view.s) / 2 - 20);
    } else {
      view.s = view.fit * view.z;
      clampView();
    }
    placePaper();
    redraw();
  }
  function clampView() {
    const r = stage.getBoundingClientRect();
    const bw = W * view.s, bh = H * view.s;
    view.ox = bw < r.width ? (r.width - bw) / 2 : Math.min(40, Math.max(r.width - bw - 40, view.ox));
    view.oy = bh < r.height ? (r.height - bh) / 2 : Math.min(40, Math.max(r.height - bh - 40, view.oy));
  }
  function zoomAt(z, cx, cy) {
    const r = stage.getBoundingClientRect();
    z = Math.max(1, Math.min(6, z));
    if (cx == null) { cx = r.width / 2; cy = r.height / 2; }
    const bx = (cx - view.ox) / view.s, by = (cy - view.oy) / view.s;
    view.z = z;
    if (z === 1) return fit();
    view.s = view.fit * z;
    view.ox = cx - bx * view.s;
    view.oy = cy - by * view.s;
    clampView();
    placePaper();
    redraw();
  }
  function panBy(dx, dy) {
    if (view.z <= 1) return;
    view.ox += dx;
    view.oy += dy;
    clampView();
    placePaper();
    scheduleRedraw();
  }
  function placePaper() {
    paper.style.left = view.ox + 'px';
    paper.style.top = view.oy + 'px';
    paper.style.width = W * view.s + 'px';
    paper.style.height = H * view.s + 'px';
    paper.dataset.bg = pages[page]?.bg || 'plain';
    paper.style.backgroundSize = paper.dataset.bg === 'chalk' || paper.dataset.bg === 'plain' ? '' : `${50 * view.s}px ${50 * view.s}px`;
    $('.wb-zoom output', dlg).textContent = Math.round(view.z * 100) + '%';
    paintPtrs();
    if (sel.size) paintLater();
  }
  function boardPoint(e) {
    const r = stage.getBoundingClientRect();
    return [Math.round((e.clientX - r.left - view.ox) / view.s), Math.round((e.clientY - r.top - view.oy) / view.s)];
  }
  function onWheel(e) {
    e.preventDefault();
    const r = stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) zoomAt(view.z * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top);
    else panBy(-e.deltaX, -e.deltaY);
  }

  // ---- Drawing ----
  const chalk = (pg) => (pages.find((x) => x.id === pg) || {}).bg === 'chalk';
  const shown = (c, onChalk) => (onChalk && c === '#111111' ? '#f4f4f4' : c);
  function drawItem(c, s, from = 0) {
    const p = s.p;
    if (!p || !p.length) return;
    const col = shown(s.c, chalk(s.pg));
    c.save();
    c.globalCompositeOperation = s.e ? 'destination-out' : 'source-over';
    c.strokeStyle = c.fillStyle = col;
    c.lineCap = c.lineJoin = 'round';
    const k = s.k || 's';
    if (s.ds && k !== 't' && k !== 'i' && k !== 'n') c.setLineDash([s.w * 2.2 + 4, s.w * 1.8 + 6]);
    if (k === 's') {
      c.lineWidth = s.e ? s.w * 2.5 : s.h ? s.w * 3 : s.w;
      if (s.h) c.globalAlpha = 0.35;
      if (p.length <= 2) {
        c.beginPath();
        c.arc(p[0], p[1], c.lineWidth / 2, 0, Math.PI * 2);
        c.fill();
      } else if (!from && p.length > 6) {
        // The whole line: smooth curves through the middle of each step (a few new points: straight bits, see below)
        c.beginPath();
        c.moveTo(p[0], p[1]);
        for (let i = 2; i < p.length - 2; i += 2) c.quadraticCurveTo(p[i], p[i + 1], (p[i] + p[i + 2]) / 2, (p[i + 1] + p[i + 3]) / 2);
        c.lineTo(p[p.length - 2], p[p.length - 1]);
        c.stroke();
      } else {
        const start = s.h || s.ds ? 0 : Math.max(0, from - 2);
        c.beginPath();
        c.moveTo(p[start], p[start + 1]);
        for (let i = start + 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
        c.stroke();
      }
    } else if (k === 'n' && s.mm) {
      // An idea of a mind map: a rounded bubble, the words in the middle
      const [x, y, w, h] = p;
      const r = Math.min(h / 2, 30);
      c.shadowColor = 'rgba(0,0,0,.18)';
      c.shadowBlur = 8;
      c.shadowOffsetY = 2;
      c.fillStyle = s.c;
      c.beginPath();
      if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h);
      c.fill();
      c.shadowColor = 'transparent';
      c.lineWidth = s.par ? 2 : 4;
      c.strokeStyle = s.par ? mindLine(s.c) : '#5248e8';
      c.stroke();
      c.fillStyle = '#1d1d27';
      c.font = `${s.par ? 500 : 700} ${s.w}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      c.textBaseline = 'middle';
      c.textAlign = 'center';
      const ls = wrap(c, s.x || '', w - 32).slice(0, 8);
      ls.forEach((line, i) => c.fillText(line, x + w / 2, y + h / 2 + (i - (ls.length - 1) / 2) * s.w * 1.2));
    } else if (k === 'n') {
      // A sticky note: coloured paper with a soft shadow, the words wrapped inside
      const [x, y, w, h] = p;
      c.shadowColor = 'rgba(0,0,0,.22)';
      c.shadowBlur = 10;
      c.shadowOffsetY = 3;
      c.fillStyle = s.c;
      c.fillRect(x, y, w, h);
      c.shadowColor = 'transparent';
      c.fillStyle = '#222';
      c.font = `${s.w}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      c.textBaseline = 'top';
      c.save();
      c.beginPath();
      c.rect(x, y, w, h);
      c.clip();
      wrap(c, s.x || '', w - 28).forEach((line, i) => c.fillText(line, x + 14, y + 14 + i * s.w * 1.25));
      c.restore();
    } else if (k === 't') {
      c.font = `${s.w}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      c.textBaseline = 'top';
      String(s.x || '').split('\n').forEach((line, i) => c.fillText(line, p[0], p[1] + i * s.w * 1.2));
    } else if (k === 'i') {
      const im = imgEls.get(s.id);
      if (im) c.drawImage(im, p[0], p[1], p[2], p[3]);
      else { c.fillStyle = 'rgba(127,127,127,.25)'; c.fillRect(p[0], p[1], p[2], p[3]); }
    } else {
      c.lineWidth = s.w;
      const [x1, y1, x2, y2] = p;
      c.beginPath();
      if (k === 'l' || k === 'a') {
        c.moveTo(x1, y1);
        c.lineTo(x2, y2);
        if (k === 'a') {
          const ang = Math.atan2(y2 - y1, x2 - x1), len = Math.max(16, s.w * 4);
          c.moveTo(x2, y2);
          c.lineTo(x2 - len * Math.cos(ang - 0.45), y2 - len * Math.sin(ang - 0.45));
          c.moveTo(x2, y2);
          c.lineTo(x2 - len * Math.cos(ang + 0.45), y2 - len * Math.sin(ang + 0.45));
        }
      } else if (k === 'r') c.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
      else if (k === 'o') c.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.abs(x2 - x1) / 2 || 1, Math.abs(y2 - y1) / 2 || 1, 0, 0, Math.PI * 2);
      else if (k === 'g') { c.moveTo((x1 + x2) / 2, Math.min(y1, y2)); c.lineTo(Math.max(x1, x2), Math.max(y1, y2)); c.lineTo(Math.min(x1, x2), Math.max(y1, y2)); c.closePath(); }
      else if (k === 'd') { const mx = (x1 + x2) / 2, my = (y1 + y2) / 2; c.moveTo(mx, Math.min(y1, y2)); c.lineTo(Math.max(x1, x2), my); c.lineTo(mx, Math.max(y1, y2)); c.lineTo(Math.min(x1, x2), my); c.closePath(); }
      if (s.f && k !== 'l' && k !== 'a') { c.globalAlpha = 0.3; c.fill(); c.globalAlpha = 1; }
      c.stroke();
    }
    c.restore();
  }
  // Words broken into lines that fit a width (a sticky note)
  const mctx = document.createElement('canvas').getContext('2d');
  function measure(text, fs) {
    mctx.font = `${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    return mctx.measureText(text).width;
  }
  function wrap(c, text, width) {
    const out = [];
    for (const para of String(text).split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (line && c.measureText(next).width > width && word.trim()) { out.push(line.trimEnd()); line = word.trimStart(); }
        else line = next;
        // A very long word: cut it where it no longer fits
        while (c.measureText(line).width > width && line.length > 1) {
          let n = line.length - 1;
          while (n > 1 && c.measureText(line.slice(0, n)).width > width) n--;
          out.push(line.slice(0, n));
          line = line.slice(n);
        }
      }
      out.push(line);
    }
    return out;
  }
  // ---- Select: what is where ----
  // The box around an item [x1, y1, x2, y2]
  function bbox(s) {
    const p = s.p, k = s.k || 's';
    if (k === 'i' || k === 'n') return [p[0], p[1], p[0] + p[2], p[1] + p[3]];
    if (k === 't') {
      const lines = String(s.x || '').split('\n');
      return [p[0], p[1], p[0] + Math.max(10, ...lines.map((l) => measure(l, s.w))), p[1] + lines.length * s.w * 1.2];
    }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    for (let i = 0; i + 1 < p.length; i += 2) { x1 = Math.min(x1, p[i]); x2 = Math.max(x2, p[i]); y1 = Math.min(y1, p[i + 1]); y2 = Math.max(y2, p[i + 1]); }
    const m = (s.h ? s.w * 1.5 : s.w / 2) + 2;
    return [x1 - m, y1 - m, x2 + m, y2 + m];
  }
  function boxOf(list) {
    if (!list.length) return null;
    const b = list.map(bbox);
    return [Math.min(...b.map((x) => x[0])), Math.min(...b.map((x) => x[1])), Math.max(...b.map((x) => x[2])), Math.max(...b.map((x) => x[3]))];
  }
  const segDist = (x, y, ax, ay, bx, by) => {
    const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
    const k = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
    return Math.hypot(x - ax - k * dx, y - ay - k * dy);
  };
  // Is the point on the item (lines: near the line itself; the rest: inside its box)
  function onItem(s, x, y, r) {
    const k = s.k || 's';
    const [x1, y1, x2, y2] = bbox(s);
    if (x < x1 - r || x > x2 + r || y < y1 - r || y > y2 + r) return false;
    if (k !== 's' && k !== 'l' && k !== 'a') {
      if (k === 't' || k === 'i' || k === 'n' || s.f) return true;
      // An empty shape: near its outline (or anywhere inside when it is small)
      if (x2 - x1 < 60 || y2 - y1 < 60) return true;
      const m = s.w / 2 + r + 4;
      return x < x1 + m || x > x2 - m || y < y1 + m || y > y2 - m || k === 'g' || k === 'd';
    }
    const p = s.p, m = (s.h ? s.w * 1.5 : s.w / 2) + r;
    if (p.length <= 2) return Math.hypot(x - p[0], y - p[1]) <= m;
    for (let i = 0; i + 3 < p.length; i += 2) if (segDist(x, y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= m) return true;
    return false;
  }
  // The top item at a point of the page shown here (not the eraser's lines)
  function hit(x, y, r = 6 / view.s) {
    const pg = pgId();
    for (let i = items.length - 1; i >= 0; i--) { const s = items[i]; if (s.pg === pg && !s.e && s !== mine && onItem(s, x, y, r)) return s; }
    return null;
  }
  const selected = () => items.filter((x) => sel.has(x.id) && onPage(x));
  const copy = (s) => JSON.parse(JSON.stringify(s));
  // Move or resize an item: fn(x, y) gives the new place of a point, k how much bigger
  function xform(s, fn, k) {
    const p = s.p, kind = s.k || 's';
    if (kind === 'i' || kind === 'n' || kind === 't') {
      [p[0], p[1]] = fn(p[0], p[1]).map(Math.round);
      if (kind !== 't') { p[2] = Math.max(20, Math.round(p[2] * k)); p[3] = Math.max(20, Math.round(p[3] * k)); }
      if (kind !== 'i' && k !== 1) s.w = Math.max(kind === 'n' ? 12 : 8, Math.min(kind === 'n' ? 80 : 200, Math.round(s.w * k)));
      return;
    }
    for (let i = 0; i + 1 < p.length; i += 2) [p[i], p[i + 1]] = fn(p[i], p[i + 1]).map(Math.round);
  }
  function inkTransform(c) {
    c.setTransform(dpr * view.s, 0, 0, dpr * view.s, dpr * view.ox, dpr * view.oy);
  }
  function redraw() {
    if (!ctx) return;
    cancelAnimationFrame(redrawRaf);
    redrawRaf = 0;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, ink.width, ink.height);
    inkTransform(ctx);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    const pg = pgId();
    drawLinks(ctx, pg);
    for (const s of items) if (s.pg === pg && s.id !== editing) drawItem(ctx, s);
    ctx.restore();
  }
  function scheduleRedraw() {
    if (!redrawRaf) redrawRaf = requestAnimationFrame(redraw);
  }
  // A few more points of a line that is on the page shown here
  function drawMore(s, from) {
    if (s.pg !== pgId()) return;
    if (s.h || redrawRaf) return scheduleRedraw();
    inkTransform(ctx);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.clip();
    drawItem(ctx, s, from);
    ctx.restore();
  }
  // The layer above: a shape being drawn, laser trails, the others' pointers
  function paintOver() {
    overRaf = 0;
    octx.setTransform(1, 0, 0, 1, 0, 0);
    octx.clearRect(0, 0, over.width, over.height);
    inkTransform(octx);
    if (shape) drawItem(octx, shape);
    paintSel();
    const now = Date.now();
    let again = false;
    const trail = (pts, col) => {
      const keep = pts.filter((q) => now - q[2] < 800);
      if (keep.length > 1) {
        octx.save();
        octx.lineCap = octx.lineJoin = 'round';
        for (let i = 1; i < keep.length; i++) {
          octx.globalAlpha = Math.max(0, 1 - (now - keep[i][2]) / 800);
          octx.strokeStyle = col;
          octx.shadowColor = col;
          octx.shadowBlur = 12;
          octx.lineWidth = 6;
          octx.beginPath();
          octx.moveTo(keep[i - 1][0], keep[i - 1][1]);
          octx.lineTo(keep[i][0], keep[i][1]);
          octx.stroke();
        }
        octx.restore();
      }
      if (keep.length) again = true;
      return keep;
    };
    myTrail = trail(myTrail, '#ff2d55');
    for (const p of ptrs.values()) if (p.pg === pgId()) p.trail = trail(p.trail, '#ff2d55');
    if (again) overRaf = requestAnimationFrame(paintOver);
  }
  // The dashed box around what is selected, its resize corner, and the small bar above it
  function paintSel() {
    const bar = $('.wb-selbar', dlg);
    for (const id of sel) if (!items.some((x) => x.id === id)) sel.delete(id);
    const list = selected();
    const box = list.length ? boxOf(list) : null;
    const u = 1 / view.s;
    octx.save();
    octx.strokeStyle = '#5248e8';
    octx.lineWidth = 1.5 * u;
    octx.setLineDash([6 * u, 4 * u]);
    for (const x of list.length > 1 ? list : []) { const b = bbox(x); octx.globalAlpha = 0.5; octx.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); }
    octx.globalAlpha = 1;
    if (box) {
      octx.strokeRect(box[0] - 4 * u, box[1] - 4 * u, box[2] - box[0] + 8 * u, box[3] - box[1] + 8 * u);
      octx.setLineDash([]);
      octx.fillStyle = '#fff';
      octx.lineWidth = 2 * u;
      octx.fillRect(box[2] - 3 * u, box[3] - 3 * u, 14 * u, 14 * u);
      octx.strokeRect(box[2] - 3 * u, box[3] - 3 * u, 14 * u, 14 * u);
    }
    if (drag?.mode === 'box') {
      const [a, b] = drag.at, [c, d] = drag.to || drag.at;
      octx.setLineDash([]);
      octx.fillStyle = 'rgba(82,72,232,.1)';
      octx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
      octx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    }
    octx.restore();
    bar.hidden = !box || (drag && drag.mode !== 'box' && drag.moved);
    $('[data-act=idea]', bar).hidden = !(list.length === 1 && list[0].mm);
    if (box) {
      const r = stage.getBoundingClientRect();
      const top = view.oy + box[1] * view.s - 12;
      bar.style.left = Math.max(70, Math.min(r.width - 70, view.ox + ((box[0] + box[2]) / 2) * view.s)) + 'px';
      bar.style.top = Math.max(48, top) + 'px';
    }
  }
  function paintLater() {
    if (!overRaf) overRaf = requestAnimationFrame(paintOver);
  }
  function paintPtrs() {
    if (!stage) return;
    const now = Date.now();
    for (const el of stage.querySelectorAll('.wb-ptr')) if (!ptrs.has(el.dataset.who)) el.remove();
    for (const [who, p] of ptrs) {
      let el = stage.querySelector(`.wb-ptr[data-who="${CSS.escape(who)}"]`);
      if (!el) {
        el = document.createElement('div');
        el.className = 'wb-ptr';
        el.dataset.who = who;
        el.innerHTML = '<i></i><b></b>';
        stage.append(el);
      }
      const col = nameColor(p.name);
      $('i', el).style.background = col;
      $('b', el).style.background = col;
      $('b', el).textContent = p.name;
      el.hidden = p.off || p.pg !== pgId() || now - p.at > 8000;
      el.style.left = view.ox + p.x * view.s + 'px';
      el.style.top = view.oy + p.y * view.s + 'px';
    }
  }
  function sendPtr(x, y, laser) {
    if (!members.size) return;
    const now = Date.now();
    if (!laser && now - lastPtr < 70) return;
    lastPtr = now;
    send({ a: 'ptr', x, y, pg: pgId(), ...(laser ? { l: 1 } : {}) });
  }

  function down(e) {
    if (e.button > 0) return;
    try { ink.setPointerCapture?.(e.pointerId); } catch {}
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) return startPinch();
    if (pointers.size > 2) return;
    const [x, y] = boardPoint(e);
    if (tool === 'hand' || spaceHand) { pan = { x: e.clientX, y: e.clientY }; return; }
    if (tool === 'laser') { myTrail.push([x, y, Date.now()]); sendPtr(x, y, true); paintLater(); return; }
    if (tool === 'select') return selDown(x, y, e.shiftKey);
    if (tool === 'mind') {
      e.preventDefault();
      const s = hit(x, y);
      // (a second tap of a double tap on the same idea does not make one more)
      if (s && s.mm && s.id === lastIdea.par && Date.now() - lastIdea.at < 450) return;
      if (s && s.mm) return addIdea(s);
      if (s && s.k === 'n') return editItem(s);
      return addIdea(null, x, y);
    }
    if (tool === 'text' || tool === 'note') {
      e.preventDefault();
      const s = hit(x, y);
      if (s && s.k === (tool === 'text' ? 't' : 'n')) return editItem(s);
      return tool === 'text' ? textBox(x, y) : addNote(x, y);
    }
    if (tool === 'stamp') {
      const fs = Math.round(TEXT_SIZES[size] * 1.4);
      addMine({ id: randomHex(6), pg: pgId(), k: 't', c: '#111111', w: fs, p: [Math.round(x - fs / 2), Math.round(y - fs * 0.6)], x: stamp, me: 1 });
      return;
    }
    if (tool === 'wipe') { wiped = []; wipeAt(x, y); return; }
    if (SHAPES[tool]) {
      const k = SHAPES[tool];
      shape = { id: randomHex(6), pg: pgId(), k, c: color, w: SIZES[size], p: [x, y, x, y], ...(fill && 'rogd'.includes(k) ? { f: 1 } : {}), ...(dash ? { ds: 1 } : {}), me: 1 };
      paintLater();
      return;
    }
    mine = { id: randomHex(6), pg: pgId(), c: color, w: SIZES[size], e: tool === 'erase' ? 1 : 0, ...(tool === 'hl' ? { h: 1 } : {}), ...(dash && tool === 'pen' ? { ds: 1 } : {}), p: [x, y], me: 1 };
    items.push(mine);
    drawMore(mine, 0);
    pending = [x, y];
    flush();
  }
  function move(e) {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch) return movePinch();
    if (pan) { panBy(e.clientX - pan.x, e.clientY - pan.y); pan = { x: e.clientX, y: e.clientY }; return; }
    const [x, y] = boardPoint(e);
    if (tool === 'laser' && pointers.size) { myTrail.push([x, y, Date.now()]); sendPtr(x, y, true); paintLater(); return; }
    if (drag) { selMove(x, y); sendPtr(x, y); return; }
    if (wiped) { wipeAt(x, y); sendPtr(x, y); return; }
    if (shape) {
      let [x2, y2] = [x, y];
      // Shift: straight lines every 45°, squares and circles
      if (e.shiftKey) {
        const dx = x - shape.p[0], dy = y - shape.p[1];
        if (shape.k === 'l' || shape.k === 'a') {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), len = Math.hypot(dx, dy);
          x2 = Math.round(shape.p[0] + len * Math.cos(ang));
          y2 = Math.round(shape.p[1] + len * Math.sin(ang));
        } else {
          const m = Math.max(Math.abs(dx), Math.abs(dy));
          x2 = shape.p[0] + Math.sign(dx || 1) * m;
          y2 = shape.p[1] + Math.sign(dy || 1) * m;
        }
      }
      shape.p[2] = x2;
      shape.p[3] = y2;
      paintLater();
      sendPtr(x, y);
      return;
    }
    sendPtr(x, y);
    if (!mine) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const from = mine.p.length;
    for (const ev of evs.length ? evs : [e]) {
      if (mine.p.length >= MAX_POINTS * 2) break;
      const [px, py] = boardPoint(ev);
      const lx = mine.p[mine.p.length - 2], ly = mine.p[mine.p.length - 1];
      if (Math.abs(px - lx) + Math.abs(py - ly) < 2) continue;
      mine.p.push(px, py);
      pending.push(px, py);
    }
    if (mine.p.length > from) drawMore(mine, from);
    if (!flushTimer) flushTimer = setTimeout(flush, 40);
  }
  function up(e) {
    pointers.delete(e.pointerId);
    if (pinch) { if (pointers.size < 2) pinch = null; return; }
    pan = null;
    if (drag) return selUp();
    if (wiped) {
      if (wiped.length) { pushOp({ do: 'put', items: wiped }); changed(); }
      wiped = null;
      return;
    }
    if (shape) {
      const s = shape;
      shape = null;
      paintLater();
      if (Math.abs(s.p[2] - s.p[0]) + Math.abs(s.p[3] - s.p[1]) < 6) return;
      addMine(s);
      return;
    }
    if (!mine) return;
    flush();
    // (the whole line again, now with smooth curves)
    if (mine.p.length > 6 || mine.h) scheduleRedraw();
    pushOp({ do: 'rm', ids: [mine.id] });
    mine = null;
    trim();
    changed();
  }
  function startPinch() {
    // A second finger: zoom and move, not draw (the line just started is taken back)
    if (mine) {
      const i = items.indexOf(mine);
      if (i >= 0) items.splice(i, 1);
      send({ a: 'del', id: mine.id });
      mine = null;
      redraw();
    }
    shape = null;
    pan = null;
    const [a, b] = [...pointers.values()];
    const r = stage.getBoundingClientRect();
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: view.z, cx: (a.x + b.x) / 2 - r.left, cy: (a.y + b.y) / 2 - r.top };
  }
  function movePinch() {
    const [a, b] = [...pointers.values()];
    if (!a || !b) return;
    const r = stage.getBoundingClientRect();
    const cx = (a.x + b.x) / 2 - r.left, cy = (a.y + b.y) / 2 - r.top;
    zoomAt(pinch.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.d), pinch.cx, pinch.cy);
    panBy(cx - pinch.cx, cy - pinch.cy);
    pinch.cx = cx;
    pinch.cy = cy;
    pinch.z = view.z;
    pinch.d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
  }
  function flush() {
    clearTimeout(flushTimer);
    flushTimer = 0;
    if (!mine || !pending.length) return;
    send({ a: 'pt', id: mine.id, pg: mine.pg, c: mine.c, w: mine.w, e: mine.e, ...(mine.h ? { h: 1 } : {}), p: pending });
    pending = [];
  }
  const wire = ({ me, ...o }) => o;
  // A shape, text or picture of this device: on the board, to the others, and in Undo
  function addMine(s) {
    items.push(s);
    send({ a: 'add', o: wire(s) });
    if (s.k === 'i') sendImg(s.id);
    pushOp({ do: 'rm', ids: [s.id] });
    if (s.pg === pgId()) redraw();
    trim();
    changed();
  }
  function trim() {
    if (items.length > MAX_ITEMS) { items = items.slice(-MAX_ITEMS); redraw(); }
  }
  // ---- Undo and Redo ----
  // Each step is what to do to take it back: 'rm' {ids} (something was added), 'put' {items} (something was taken
  // away), 'set' {items} (something was moved or changed: how it was). Doing one gives the step that undoes it.
  function pushOp(op) {
    undos.push(op);
    if (undos.length > 300) undos.shift();
    redos = [];
  }
  function runOp(op) {
    let touched = [];
    let back = null;
    if (op.do === 'rm') {
      const ids = new Set(op.ids);
      touched = items.filter((x) => ids.has(x.id));
      if (!touched.length) return null;
      items = items.filter((x) => !ids.has(x.id));
      send({ a: 'rm', ids: touched.map((x) => x.id) });
      back = { do: 'put', items: touched.map(copy) };
    } else if (op.do === 'put') {
      touched = op.items.filter((x) => pages.some((pg) => pg.id === x.pg) && !items.some((y) => y.id === x.id)).map(copy);
      if (!touched.length) return null;
      for (const x of touched) {
        items.push(x);
        send({ a: 'add', o: wire(x) });
        if (x.k === 'i') sendImg(x.id);
      }
      back = { do: 'rm', ids: touched.map((x) => x.id) };
    } else if (op.do === 'set') {
      const now = op.items.map((x) => items.find((y) => y.id === x.id)).filter(Boolean);
      if (!now.length) return null;
      back = { do: 'set', items: now.map(copy) };
      touched = op.items.filter((x) => now.some((y) => y.id === x.id)).map(copy);
      for (const x of touched) replaceItem(x);
      sendMod(touched);
    }
    const pg = touched[0]?.pg;
    if (pg && pg !== pgId()) goPage(pages.findIndex((x) => x.id === pg));
    redraw();
    paintLater();
    changed();
    return back;
  }
  function undo() {
    while (undos.length) { const back = runOp(undos.pop()); if (back) { redos.push(back); paintButtons(); return; } }
    paintButtons();
  }
  function redo() {
    while (redos.length) { const back = runOp(redos.pop()); if (back) { undos.push(back); paintButtons(); return; } }
    paintButtons();
  }
  // An item changed here (or from another device): in its place in the drawing order
  function replaceItem(c) {
    const i = items.findIndex((x) => x.id === c.id);
    if (i >= 0) { if (items[i].me) c.me = 1; else delete c.me; items[i] = c; } else items.push(c);
  }
  const sendMod = (list, top) => { if (list.length) send({ a: 'mod', o: list.map(wire), ...(top ? { top: 1 } : {}) }); };

  // ---- Select: move, resize, change, duplicate, delete ----
  function selDown(x, y, shift) {
    const list = selected(), box = boxOf(list), u = 1 / view.s;
    if (box && x >= box[2] - 8 * u && x <= box[2] + 18 * u && y >= box[3] - 8 * u && y <= box[3] + 18 * u) {
      drag = { mode: 'size', at: [x, y], before: list.map(copy), box };
      return paintLater();
    }
    const s = hit(x, y);
    if (s) {
      const was = sel.has(s.id);
      if (shift) { if (was) sel.delete(s.id); else sel.add(s.id); }
      else if (!was) sel = new Set([s.id]);
      drag = { mode: 'move', at: [x, y], before: selected().map(copy), was: was && !shift && sel.size === 1 ? s : null };
    } else if (box && !shift && x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) {
      drag = { mode: 'move', at: [x, y], before: list.map(copy) };
    } else {
      if (!shift) sel.clear();
      drag = { mode: 'box', at: [x, y], base: new Set(sel) };
    }
    paintLater();
  }
  function selMove(x, y) {
    if (drag.mode === 'box') {
      drag.to = [x, y];
      const [a, b] = drag.at;
      const r = [Math.min(a, x), Math.min(b, y), Math.max(a, x), Math.max(b, y)];
      sel = new Set(drag.base);
      for (const s of items) {
        if (!onPage(s) || s.e) continue;
        const q = bbox(s);
        if (q[0] < r[2] && q[2] > r[0] && q[1] < r[3] && q[3] > r[1]) sel.add(s.id);
      }
      return paintLater();
    }
    const dx = x - drag.at[0], dy = y - drag.at[1];
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4 / view.s) return;
    drag.moved = true;
    let fn, k = 1;
    if (drag.mode === 'move') fn = (a, b) => [a + dx, b + dy];
    else {
      const [x1, y1, x2, y2] = drag.box;
      const bw = Math.max(10, x2 - x1), bh = Math.max(10, y2 - y1);
      k = Math.max(0.1, Math.min(10, (bw + dx + bh + dy) / (bw + bh)));
      fn = (a, b) => [x1 + (a - x1) * k, y1 + (b - y1) * k];
    }
    drag.now = drag.before.map((b) => { const c = copy(b); xform(c, fn, k); return c; });
    for (const c of drag.now) replaceItem(c);
    scheduleRedraw();
    paintLater();
    // (the others see it move, a few times a second)
    if (!modTimer) modTimer = setTimeout(() => { modTimer = 0; if (drag?.now) sendMod(drag.now); }, 70);
  }
  function selUp() {
    const d = drag;
    drag = null;
    clearTimeout(modTimer);
    modTimer = 0;
    if (d.mode !== 'box' && d.moved && d.now) {
      sendMod(d.now);
      pushOp({ do: 'set', items: d.before });
      changed();
    } else if (d.was && !d.moved && (d.was.k === 't' || d.was.k === 'n')) editItem(d.was);
    paintLater();
  }
  // Change what is selected (colour, size, fill, dashed, a nudge with the arrow keys), with Undo
  function changeSel(fn) {
    const before = selected().map(copy);
    const after = [];
    for (const b of before) { const c = copy(b); fn(c); if (JSON.stringify(c) !== JSON.stringify(b)) after.push(c); }
    if (!after.length) return;
    for (const c of after) replaceItem(c);
    sendMod(after);
    pushOp({ do: 'set', items: before.filter((b) => after.some((c) => c.id === b.id)) });
    redraw();
    paintLater();
    changed();
  }
  function changeItem(old, patch) {
    const before = copy(old), after = { ...copy(old), ...patch };
    replaceItem(after);
    sendMod([after]);
    pushOp({ do: 'set', items: [before] });
    redraw();
    paintLater();
    changed();
  }
  function duplicate() {
    const list = selected();
    if (!list.length) return;
    if (items.length + list.length > MAX_ITEMS) return toast(t('This board is full.'));
    const made = [];
    for (const s of list) {
      const c = copy(s);
      c.id = randomHex(6);
      c.me = 1;
      xform(c, (a, b) => [a + 30, b + 30], 1);
      if (c.k === 'i') { imgs.set(c.id, imgs.get(s.id)); if (imgEls.has(s.id)) imgEls.set(c.id, imgEls.get(s.id)); }
      items.push(c);
      send({ a: 'add', o: wire(c) });
      if (c.k === 'i') sendImg(c.id);
      made.push(c.id);
    }
    pushOp({ do: 'rm', ids: made });
    sel = new Set(made);
    redraw();
    paintLater();
    changed();
  }
  function toFront() {
    const list = selected();
    if (!list.length) return;
    items = items.filter((x) => !sel.has(x.id)).concat(list);
    sendMod(list, true);
    redraw();
    changed();
  }
  function removeItems(list) {
    if (!list.length) return;
    const ids = new Set(list.map((x) => x.id));
    items = items.filter((x) => !ids.has(x.id));
    send({ a: 'rm', ids: [...ids] });
    pushOp({ do: 'put', items: list.map(copy) });
    for (const id of ids) sel.delete(id);
    redraw();
    paintLater();
    changed();
  }
  const removeSel = () => removeItems(selected());
  // The eraser for whole lines: what it touches goes away at once (one Undo brings it all back)
  function wipeAt(x, y) {
    const s = hit(x, y, SIZES[size] / 2 + 6 / view.s);
    if (!s) return;
    items = items.filter((q) => q !== s);
    wiped.push(copy(s));
    send({ a: 'rm', ids: [s.id] });
    redraw();
  }

  // ---- Text and sticky notes ----
  let editing = null; // the id of the text or note being typed in (not drawn under the box)
  function editItem(s) {
    sel.clear();
    paintLater();
    if (s.k === 'n') return noteBox(s);
    textBox(s.p[0], s.p[1], s);
  }
  function textBox(x, y, old) {
    $('.wb-text', dlg)?.blur();
    const ta = document.createElement('textarea');
    ta.className = 'wb-text';
    ta.maxLength = 500;
    ta.rows = 1;
    ta.placeholder = t('Type here');
    ta.setAttribute('aria-label', t('Text'));
    const fs = old ? old.w : TEXT_SIZES[size];
    const c = old ? old.c : color;
    ta.style.font = `${fs * view.s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    ta.style.color = shown(c, chalk(pgId())) === '#f4f4f4' ? '#111' : c;
    ta.style.left = view.ox + x * view.s - 6 + 'px';
    ta.style.top = view.oy + y * view.s - 4 + 'px';
    if (old) { ta.value = old.x || ''; editing = old.id; redraw(); }
    const grow = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; ta.style.width = 'auto'; ta.style.width = Math.max(120, ta.scrollWidth + 8) + 'px'; };
    let done = false;
    const pg = pgId();
    const finish = (save) => {
      if (done) return;
      done = true;
      const text = ta.value.replace(/\s+$/, '');
      ta.remove();
      editing = null;
      const now = old && items.find((q) => q.id === old.id);
      if (now) {
        if (save && !text.trim()) removeItems([now]);
        else if (save && text !== now.x) changeItem(now, { x: text });
        else redraw();
      } else if (save && text.trim()) addMine({ id: randomHex(6), pg, k: 't', c, w: fs, p: [x, y], x: text, me: 1 });
    };
    ta.addEventListener('input', grow);
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    ta.addEventListener('blur', () => finish(true));
    stage.append(ta);
    grow();
    setTimeout(() => { ta.focus(); if (old) ta.select(); }, 0);
  }
  // A sticky note where the board was tapped, ready to type in
  function addNote(x, y) {
    if (items.length >= MAX_ITEMS) return toast(t('This board is full.'));
    const n = { id: randomHex(6), pg: pgId(), k: 'n', c: pastel(color), w: NOTE_FONT, p: [Math.round(Math.max(0, Math.min(W - NOTE_W, x - NOTE_W / 2))), Math.round(Math.max(0, Math.min(H - NOTE_W, y - NOTE_W / 2))), NOTE_W, NOTE_W], x: '', me: 1 };
    addMine(n);
    noteBox(n);
  }
  // ---- Mind map ----
  // The colour of the line to an idea: its bubble's colour, darker
  function mindLine(c) {
    const n = parseInt(String(c).slice(1), 16) || 0;
    return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v * 0.62).toString(16).padStart(2, '0')).join('');
  }
  // The box that fits an idea's words, around the same middle
  function mindBox(s, text) {
    const fs = s.w || MIND_FONT;
    mctx.font = `${s.par ? 500 : 700} ${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    const one = Math.max(...String(text || ' ').split('\n').map((l) => mctx.measureText(l).width));
    const w = Math.round(Math.max(150, Math.min(380, one + 40)));
    const lines = Math.min(8, wrap(mctx, text || ' ', w - 32).length);
    const h = Math.round(Math.max(fs * 2.3, lines * fs * 1.2 + fs * 1.1));
    const cx = s.p[0] + s.p[2] / 2, cy = s.p[1] + s.p[3] / 2;
    return [Math.round(Math.max(0, Math.min(W - w, cx - w / 2))), Math.round(Math.max(0, Math.min(H - h, cy - h / 2))), w, h];
  }
  const midOf = (s) => [s.p[0] + s.p[2] / 2, s.p[1] + s.p[3] / 2];
  // The curved lines from each idea to the one it branches from
  function drawLinks(c, pg) {
    const byId = new Map();
    for (const s of items) if (s.mm && s.pg === pg) byId.set(s.id, s);
    c.save();
    c.lineCap = 'round';
    for (const s of byId.values()) {
      const par = s.par && byId.get(s.par);
      if (!par || par === s) continue;
      const [x1, y1] = midOf(par), [x2, y2] = midOf(s);
      const horiz = Math.abs(x2 - x1) >= Math.abs(y2 - y1);
      c.strokeStyle = mindLine(s.c);
      c.lineWidth = par.par ? 3 : 5;
      c.beginPath();
      c.moveTo(x1, y1);
      if (horiz) c.bezierCurveTo((x1 + x2) / 2, y1, (x1 + x2) / 2, y2, x2, y2);
      else c.bezierCurveTo(x1, (y1 + y2) / 2, x2, (y1 + y2) / 2, x2, y2);
      c.stroke();
    }
    c.restore();
  }
  // Where a new idea from par goes: around a main idea, or on the far side of par from the idea it came from,
  // in the first place that is free
  function ideaPlace(par, w, h) {
    const pg = par.pg;
    const [cx, cy] = midOf(par);
    const kids = items.filter((q) => q.mm && q.par === par.id && q.pg === pg);
    const up = par.par && items.find((q) => q.id === par.par);
    const tries = [];
    if (!up) {
      for (let ring = 0; ring < 3; ring++) for (let i = 0; i < 8; i++) tries.push([-Math.PI / 2 + ((kids.length + i) % 8) * (Math.PI / 4) + ring * Math.PI / 8, 290 + ring * 120]);
    } else {
      const [ux, uy] = midOf(up);
      const a0 = Math.atan2(cy - uy, cx - ux);
      for (let ring = 0; ring < 3; ring++) for (const d of [0, 1, -1, 2, -2, 3, -3]) tries.push([a0 + d * 0.42, 250 + ring * 110]);
    }
    const boxes = items.filter((q) => q.pg === pg && q.k === 'n').map((q) => q.p);
    const free = (x, y) => x >= 0 && y >= 0 && x + w <= W && y + h <= H && !boxes.some((b) => x < b[0] + b[2] + 14 && x + w + 14 > b[0] && y < b[1] + b[3] + 14 && y + h + 14 > b[1]);
    let first = null;
    for (const [a, r] of tries) {
      const x = Math.round(cx + Math.cos(a) * r - w / 2), y = Math.round(cy + Math.sin(a) * r * 0.72 - h / 2);
      const xc = Math.max(0, Math.min(W - w, x)), yc = Math.max(0, Math.min(H - h, y));
      first ||= [xc, yc];
      if (free(x, y)) return [x, y];
    }
    return first;
  }
  // A new idea: from par (a branch), or a main idea where the board was tapped; then typing in it
  let lastIdea = { at: 0, par: '' };
  function addIdea(par, x, y) {
    if (items.length >= MAX_ITEMS) return toast(t('This board is full.'));
    lastIdea = { at: Date.now(), par: par ? par.id : '' };
    $('.wb-text', dlg)?.blur();
    const fs = par ? MIND_FONT : MIND_ROOT;
    const w = 170, h = Math.round(fs * 2.3);
    let c;
    if (!par) c = '#ffffff';
    else if (!par.par) {
      // Each branch from the main idea in its own colour
      const n = items.filter((q) => q.mm && q.par === par.id).length;
      c = pastel(COLORS[1 + (n % (COLORS.length - 1))]);
    } else c = par.c;
    const at = par ? ideaPlace(par, w, h) : [Math.round(Math.max(0, Math.min(W - w, x - w / 2))), Math.round(Math.max(0, Math.min(H - h, y - h / 2)))];
    const n = { id: randomHex(6), pg: par ? par.pg : pgId(), k: 'n', mm: 1, ...(par ? { par: par.id } : {}), c, w: fs, p: [at[0], at[1], w, h], x: '', me: 1 };
    addMine(n);
    noteBox(n);
    if (!par) try { wsSend({ type: 'stat', kind: 'mindmap' }); } catch {}
    return n;
  }
  function ideaFromSel(sibling) {
    const list = selected();
    if (list.length !== 1 || !list[0].mm) return;
    const s = list[0];
    const par = sibling && s.par ? items.find((q) => q.id === s.par) : null;
    sel.clear();
    addIdea(par || s);
  }
  function noteBox(n) {
    $('.wb-text', dlg)?.blur();
    const ta = document.createElement('textarea');
    ta.className = 'wb-text wb-note-edit';
    ta.maxLength = 500;
    ta.placeholder = t('Type here');
    ta.setAttribute('aria-label', t('Sticky note'));
    ta.value = n.x || '';
    Object.assign(ta.style, {
      left: view.ox + n.p[0] * view.s + 'px', top: view.oy + n.p[1] * view.s + 'px',
      width: n.p[2] * view.s + 'px', height: n.p[3] * view.s + 'px', minWidth: '0', boxSizing: 'border-box',
      padding: 12 * view.s + 'px', background: n.c, font: `${n.w * view.s}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`, lineHeight: '1.25',
    });
    if (n.mm) Object.assign(ta.style, { textAlign: 'center', borderRadius: Math.min(n.p[3] / 2, 30) * view.s + 'px', paddingTop: Math.max(4, (n.p[3] - n.w * 1.25) / 2) * view.s + 'px' });
    if (n.mm) ta.setAttribute('aria-label', t('Mind map'));
    editing = n.id;
    redraw();
    let done = false;
    const finish = (save) => {
      if (done) return;
      done = true;
      ta.remove();
      editing = null;
      const now = items.find((q) => q.id === n.id);
      const text = ta.value.replace(/\s+$/, '');
      // An idea of a mind map left empty goes away again; one with words gets the size that fits them
      if (now && now.mm && save && !text.trim()) removeItems([now]);
      else if (now && save && text !== (now.x || '')) changeItem(now, now.mm ? { x: text, p: mindBox(now, text) } : { x: text });
      else redraw();
      return now;
    };
    // (Enter makes a new line in a note; Escape or a tap outside ends it. In a mind map: Tab a new idea from this
    // one, Enter one next to it, Shift+Enter a new line)
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') { e.preventDefault(); finish(true); }
      else if (n.mm && (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey))) {
        e.preventDefault();
        const sib = e.key === 'Enter';
        finish(true);
        const now = items.find((q) => q.id === n.id);
        if (!now) return;
        const par = sib && now.par ? items.find((q) => q.id === now.par) : null;
        addIdea(sib && par ? par : now);
      }
    });
    ta.addEventListener('blur', () => finish(true));
    stage.append(ta);
    if (n.mm) ta.focus(); // at once: the next idea is typed straight after Tab or Enter
    setTimeout(() => ta.focus(), 0);
  }

  // ---- Pictures ----
  async function addPicture(file, at) {
    if (imgs.size >= MAX_IMGS) return toast(t('This board is full.'));
    let url;
    try { url = await shrink(file); } catch { return toast(t('Could not add this picture.')); }
    const id = randomHex(6);
    const im = await loadImg(url).catch(() => null);
    if (!im) return toast(t('Could not add this picture.'));
    imgs.set(id, url);
    imgEls.set(id, im);
    // As big as half the board at most, in the middle of what is shown (or where it was dropped)
    const r = stage.getBoundingClientRect();
    const k = Math.min((W * 0.5) / im.naturalWidth, (H * 0.6) / im.naturalHeight) / view.z;
    const w = Math.round(im.naturalWidth * k), h = Math.round(im.naturalHeight * k);
    const cx = at ? at[0] : (r.width / 2 - view.ox) / view.s, cy = at ? at[1] : (r.height / 2 - view.oy) / view.s;
    const x = Math.round(Math.max(0, Math.min(W - w, cx - w / 2))), y = Math.round(Math.max(0, Math.min(H - h, cy - h / 2)));
    if (tool === 'hand' || tool === 'text') setTool('pen');
    addMine({ id, pg: pgId(), k: 'i', p: [x, y, w, h], me: 1 });
  }
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close?.();
    let url = c.toDataURL('image/jpeg', 0.82);
    if (url.length > 900000) url = c.toDataURL('image/jpeg', 0.6);
    return url;
  }
  function loadImg(url) {
    return new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = url; });
  }
  function sendImg(id, to) {
    const d = imgs.get(id);
    if (!d) return;
    const n = Math.ceil(d.length / IMG_CHUNK);
    for (let i = 0; i < n; i++) {
      const msg = { a: 'img', id, i, n, d: d.slice(i * IMG_CHUNK, (i + 1) * IMG_CHUNK) };
      if (to) sendTo(to, msg); else send(msg);
    }
  }
  function gotImgPart(msg) {
    const id = okId(msg.id);
    const n = Number(msg.n), i = Number(msg.i);
    if (!id || imgs.has(id) || !(n > 0 && n <= 150) || !(i >= 0 && i < n) || typeof msg.d !== 'string') return false;
    let st = imgParts.get(id);
    if (!st) { st = { n, parts: [] }; imgParts.set(id, st); }
    if (st.n !== n) return false;
    st.parts[i] = msg.d;
    if (st.parts.filter((x) => typeof x === 'string').length < n) return false;
    imgParts.delete(id);
    const url = st.parts.join('');
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) || imgs.size >= MAX_IMGS * 2) return false;
    imgs.set(id, url);
    loadImg(url).then((im) => { imgEls.set(id, im); scheduleRedraw(); changed(); }, () => imgs.delete(id));
    return true;
  }

  // ---- Pages and backgrounds ----
  function newPage(bg = 'plain') { return { id: randomHex(4), bg }; }
  function goPage(i) {
    if (i < 0 || i >= pages.length) return;
    page = i;
    $('.wb-text', dlg)?.remove();
    placePaper();
    redraw();
    paintButtons();
    paintLater();
  }
  function addPage() {
    if (pages.length >= MAX_PAGES) return;
    const p = newPage(pages[page]?.bg || 'plain');
    pages.splice(page + 1, 0, p);
    send({ a: 'page', id: p.id, bg: p.bg, after: pages[page].id });
    goPage(page + 1);
    changed();
  }
  function setBg(bg) {
    if (!BGS.includes(bg) || !pages[page]) return;
    pages[page].bg = bg;
    send({ a: 'page', id: pages[page].id, bg });
    placePaper();
    redraw();
    changed();
  }
  function gotPage(msg) {
    const id = okId(msg.id);
    if (!id) return;
    const bg = BGS.includes(msg.bg) ? msg.bg : 'plain';
    const had = pages.find((x) => x.id === id);
    if (had) had.bg = bg;
    else if (pages.length < MAX_PAGES) {
      const after = pages.findIndex((x) => x.id === msg.after);
      pages.splice(after >= 0 ? after + 1 : pages.length, 0, { id, bg });
      if (after >= 0 && after < page) page++;
    }
    placePaper();
    redraw();
    paintButtons();
    changed();
  }

  // ---- Clear, New board ----
  async function clearAsk() {
    const pg = pgId();
    if (!items.some((x) => x.pg === pg)) return;
    if (!(await confirmBox(t('Clear this page for everyone?'), t('Clear')))) return;
    items = items.filter((x) => x.pg !== pg);
    live.clear();
    redraw();
    send({ a: 'clear', pg });
    changed();
  }
  async function newAsk() {
    if (items.length && !(await confirmBox(t('Start a new board? The drawing is cleared for everyone.'), t('New board')))) return;
    emptyBoard();
    send({ a: 'new' });
    changed();
  }
  // (the first page has the same id everywhere, so two new boards are the same board)
  function emptyBoard() {
    pages = [{ id: '0000', bg: 'plain' }];
    page = 0;
    items = [];
    sel.clear();
    imgs.clear();
    imgEls.clear();
    live.clear();
    undos = [];
    redos = [];
    placePaper();
    redraw();
    paintButtons();
  }
  // A small yes/no inside the board (the board is already a modal dialog)
  function confirmBox(text, yes) {
    return new Promise((resolve) => {
      const box = document.createElement('dialog');
      box.className = 'wb-confirm';
      box.innerHTML = '<p></p><div class="row"><button type="button" class="btn ghost" data-v="0"></button><button type="button" class="btn" data-v="1"></button></div>';
      $('p', box).textContent = text;
      $('[data-v="0"]', box).textContent = t('Cancel');
      $('[data-v="1"]', box).textContent = yes;
      box.onclick = (e) => { const v = e.target.closest('[data-v]')?.dataset.v; if (v) box.close(v); };
      box.onclose = () => { resolve(box.returnValue === '1'); box.remove(); };
      dlg.append(box);
      box.showModal();
    });
  }

  // ---- Save and send as a picture ----
  function render(pg) {
    const out = document.createElement('canvas');
    out.width = W;
    out.height = H;
    const o = out.getContext('2d');
    const bg = (pages.find((x) => x.id === pg) || {}).bg || 'plain';
    o.fillStyle = bg === 'chalk' ? '#1f3a2e' : '#fff';
    o.fillRect(0, 0, W, H);
    if (bg === 'grid' || bg === 'lined') {
      o.strokeStyle = bg === 'grid' ? 'rgba(60,110,200,.18)' : 'rgba(60,110,200,.28)';
      o.lineWidth = 1;
      o.beginPath();
      for (let y = 50; y < H; y += 50) { o.moveTo(0, y + 0.5); o.lineTo(W, y + 0.5); }
      if (bg === 'grid') for (let x = 50; x < W; x += 50) { o.moveTo(x + 0.5, 0); o.lineTo(x + 0.5, H); }
      o.stroke();
    } else if (bg === 'dots') {
      o.fillStyle = 'rgba(60,110,200,.38)';
      for (let y = 25; y < H; y += 50) for (let x = 25; x < W; x += 50) { o.beginPath(); o.arc(x, y, 1.5, 0, Math.PI * 2); o.fill(); }
    }
    // The ink on its own layer (the eraser takes only ink away), then on the paper
    const layer = document.createElement('canvas');
    layer.width = W;
    layer.height = H;
    const l = layer.getContext('2d');
    drawLinks(l, pg);
    for (const s of items) if (s.pg === pg) drawItem(l, s);
    o.drawImage(layer, 0, 0);
    return new Promise((resolve) => out.toBlob(resolve, 'image/png'));
  }
  const fileName = () => {
    const n = pages.length > 1 ? ` (${page + 1})` : '';
    return `OmniBeam whiteboard ${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}${n}.png`;
  };
  async function savePicture() {
    const blob = await render(pgId());
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName();
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  async function sendPicture() {
    const to = [...members.values()].filter((p) => peers.get(p.info.id) === p);
    if (!to.length) return toast(t('No one is drawing with you right now.'));
    const blob = await render(pgId());
    if (!blob) return;
    const file = new File([blob], fileName(), { type: 'image/png' });
    for (const p of to) p.sendFiles([file]);
    toast(t('Sent the whiteboard to {name}', { name: to.map((p) => p.info.name).join(', ') }));
  }

  // All pages in one PDF (pdf-lib, loaded the first time), one landscape page each
  async function savePdf() {
    const btn = $('[data-act=pdf]', dlg);
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      await loadScript('/pdf-lib.js?v=1.17.1');
      const doc = await window.PDFLib.PDFDocument.create();
      doc.setTitle(t('Whiteboard'));
      doc.setProducer('OmniBeam (pdf-lib)');
      for (const pg of pages) {
        const blob = await render(pg.id);
        const img = await doc.embedPng(new Uint8Array(await blob.arrayBuffer()));
        const pdfPage = doc.addPage([842, 526.25]);
        pdfPage.drawImage(img, { x: 0, y: 0, width: 842, height: 526.25 });
      }
      const bytes = await doc.save();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
      a.download = `OmniBeam whiteboard ${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.pdf`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch (err) {
      console.warn('Whiteboard PDF', err);
      toast(t('Could not make the PDF. Try again.'));
    } finally { btn.disabled = false; }
  }
  // Everyone on the board goes to the page shown here
  function follow() {
    if (!members.size) return toast(t('No one is drawing with you right now.'));
    send({ a: 'go', pg: pgId() });
    toast(t('Everyone now sees page {n}', { n: page + 1 }));
  }

  // ---- Kept on this device ----
  function idb() {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open('omnibeam-board', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('b');
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  async function idbDo(mode, fn) {
    const db = await idb();
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction('b', mode);
        const req = fn(tx.objectStore('b'));
        tx.oncomplete = () => resolve(req?.result);
        tx.onerror = () => reject(tx.error);
      });
    } finally { db.close(); }
  }
  const keyOf = (p) => (p.pairSecret ? 'p:' + String(p.pairSecret).slice(0, 16) : 'n:' + p.info.name);
  async function keep() {
    clearTimeout(saveTimer);
    if (!key) return;
    try {
      const used = new Set(items.filter((x) => x.k === 'i').map((x) => x.id));
      const data = { at: Date.now(), pages, page, items, imgs: [...imgs].filter(([id]) => used.has(id)) };
      const k = key;
      await idbDo('readwrite', (st) => (items.length ? st.put(data, k) : st.delete(k)));
      // The last few boards only
      const all = await idbDo('readonly', (st) => st.getAllKeys());
      if (all && all.length > KEEP) {
        const dated = [];
        for (const x of all) dated.push([x, (await idbDo('readonly', (st) => st.get(x)))?.at || 0]);
        dated.sort((a, b) => b[1] - a[1]);
        for (const [x] of dated.slice(KEEP)) await idbDo('readwrite', (st) => st.delete(x));
      }
    } catch {}
  }
  async function restore(k) {
    key = k;
    let data = null;
    try { data = await idbDo('readonly', (st) => st.get(k)); } catch {}
    emptyBoard();
    if (!data || !Array.isArray(data.pages) || !data.pages.length) return;
    pages = data.pages.filter((x) => okId(x.id)).slice(0, MAX_PAGES).map((x) => ({ id: x.id, bg: BGS.includes(x.bg) ? x.bg : 'plain' }));
    if (!pages.length) pages = [{ id: '0000', bg: 'plain' }];
    page = Math.max(0, Math.min(pages.length - 1, Number(data.page) || 0));
    items = (data.items || []).filter((x) => pages.some((p) => p.id === x.pg)).slice(-MAX_ITEMS);
    for (const [id, url] of data.imgs || []) {
      imgs.set(id, url);
      loadImg(url).then((im) => { imgEls.set(id, im); scheduleRedraw(); }, () => {});
    }
    placePaper();
    redraw();
    paintButtons();
  }

  // ---- With the other devices ----
  function paintWho() {
    if (!dlg) return;
    const names = hub || !others.length ? [...members.values()].map((p) => p.info.name) : others;
    const waiting = [...invited.values()].map((p) => p.info.name);
    const all = names.length ? names : waiting;
    $('#wb-title', dlg).textContent = all.length ? t('Whiteboard with {name}', { name: all.join(', ') }) : t('Whiteboard');
    paintButtons();
    return names;
  }
  function whoText() {
    const names = paintWho();
    const el = $('.wb-who', dlg);
    if (names.length === 1) el.textContent = t('{name} is here', { name: names[0] });
    else if (names.length > 1) el.textContent = t('With {names}', { names: names.join(', ') });
  }
  // Tell everyone who is on the board (from the hub)
  function tellWho() {
    if (!hub) return;
    for (const p of members.values()) sendTo(p, { a: 'who', n: [me.name, ...[...members.values()].filter((x) => x !== p).map((x) => x.info.name)] });
  }
  async function open(p, opts = {}) {
    dialog();
    // Already drawing as the one who started it: this device joins the board
    if (dlg.open && (hub || !members.size) && !opts.guest && !members.has(p.info.id)) return addDevice(p);
    if (dlg.open && members.has(p.info.id)) return;
    if (dlg.open) dlg.close();
    hub = !opts.guest;
    members.clear();
    invited.clear();
    others = [];
    invited.set(p.info.id, p);
    if (!dlg.open) dlg.showModal();
    view.z = 1;
    setTool(tool);
    $('.wb-who', dlg).textContent = '';
    await restore(keyOf(p));
    fit();
    paintWho();
    note(t('Waiting for {name} to open the whiteboard…', { name: p.info.name }));
    try {
      await p.connect();
      if (!invited.has(p.info.id) || !dlg.open) return;
      sendTo(p, { a: 'open' });
      wsSend({ type: 'stat', kind: 'board' });
    } catch {
      note(t('Could not connect to {name}. Keep OmniBeam open on both devices and try again.', { name: p.info.name }));
    }
  }
  async function addDevice(p) {
    if (members.size + invited.size >= MAX_MEMBERS) return toast(t('Up to {n} devices can draw together.', { n: MAX_MEMBERS + 1 }));
    hub = true;
    invited.set(p.info.id, p);
    paintWho();
    note(t('Waiting for {name} to open the whiteboard…', { name: p.info.name }));
    try {
      await p.connect();
      if (!invited.has(p.info.id) || !dlg.open) return;
      sendTo(p, { a: 'open' });
    } catch {
      invited.delete(p.info.id);
      note(t('Could not connect to {name}. Keep OmniBeam open on both devices and try again.', { name: p.info.name }));
    }
  }
  function pickDevice() {
    const list = [...peers.values()].filter((p) => !p.isTv && !members.has(p.info.id) && !invited.has(p.info.id));
    const box = document.createElement('dialog');
    box.className = 'wb-confirm';
    box.innerHTML = '<h3></h3><div class="wb-list"></div><div class="row"><button type="button" class="btn ghost" data-v="0"></button></div>';
    $('h3', box).textContent = t('Add a device to this whiteboard');
    $('[data-v="0"]', box).textContent = t('Cancel');
    const wrap = $('.wb-list', box);
    if (!list.length) wrap.innerHTML = `<p class="muted">${escapeHtml(t('No other devices are here right now.'))}</p>`;
    for (const p of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ghost';
      b.dataset.id = p.info.id;
      b.textContent = p.info.name;
      wrap.append(b);
    }
    box.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      box.close();
      const p = b.dataset.id && peers.get(b.dataset.id);
      if (p) addDevice(p);
    };
    box.onclose = () => box.remove();
    dlg.append(box);
    box.showModal();
  }
  // Everything on this device (to a device that just came)
  function shareAll(to) {
    const list = items.filter((x) => x !== mine).map(wire);
    const head = { pages };
    for (let i = 0; i < list.length || i === 0; i += 40) sendTo(to, { a: 'all', s: list.slice(i, i + 40), first: i === 0 ? 1 : 0, ...(i === 0 ? head : {}) });
    for (const x of list) if (x.k === 'i') sendImg(x.id, to);
  }
  const okColor = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c.toLowerCase() : '#111111');
  const okNum = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
  const okPoints = (p) => (Array.isArray(p) ? p.slice(0, MAX_POINTS * 2).map((v) => okNum(v, -50, W + 50)) : []);
  const okId = (id) => (typeof id === 'string' && /^[0-9a-f]{4,16}$/.test(id) ? id : null);
  function okItem(s) {
    const id = okId(s?.id);
    if (!id) return null;
    const k = KINDS.includes(s.k) ? s.k : 's';
    const pg = okId(s.pg) && pages.some((x) => x.id === s.pg) ? s.pg : pages[0].id;
    const st = { id, pg, c: okColor(s.c), w: okNum(s.w, 1, 60), p: okPoints(s.p) };
    if (k !== 's') st.k = k;
    if (s.ds && !['t', 'i', 'n'].includes(k) && !s.e && !s.h) st.ds = 1;
    if (s.f && 'rogd'.includes(k)) st.f = 1;
    if (k === 's') { if (s.e) st.e = 1; if (s.h) st.h = 1; if (st.p.length % 2) st.p.pop(); if (!st.p.length) return null; }
    else if (k === 'n') { if (st.p.length < 4) return null; st.p.length = 4; st.p[2] = okNum(st.p[2], 20, W); st.p[3] = okNum(st.p[3], 20, H); st.w = okNum(s.w, 12, 80); st.x = String(s.x || '').slice(0, 500); if (s.mm) { st.mm = 1; if (okId(s.par) && s.par !== id) st.par = s.par; } }
    else if (k === 't') { st.w = okNum(s.w, 8, 200); st.x = String(s.x || '').slice(0, 500); if (st.p.length < 2 || !st.x.trim()) return null; st.p.length = 2; }
    else if (k === 'i') { if (st.p.length < 4) return null; st.p.length = 4; st.p[2] = okNum(st.p[2], 1, W * 2); st.p[3] = okNum(st.p[3], 1, H * 2); delete st.c; delete st.w; }
    else { if (st.p.length < 4) return null; st.p.length = 4; }
    return st;
  }
  function addRemote(s) {
    if (!s || items.some((x) => x.id === s.id)) return null;
    const st = okItem(s);
    if (!st) return null;
    items.push(st);
    return st;
  }

  function invite(p) {
    if (Date.now() - (asked.get(p.info.id) || 0) < 15000) return;
    asked.set(p.info.id, Date.now());
    addStyle();
    if (!askDlg) {
      askDlg = document.createElement('dialog');
      askDlg.id = 'dlg-board-ask';
      askDlg.innerHTML = '<h3></h3><p class="muted"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      $('[data-act=no]', askDlg).textContent = t('Not now');
      $('[data-act=yes]', askDlg).textContent = t('Open the whiteboard');
      document.body.append(askDlg);
    }
    $('h3', askDlg).textContent = t('Whiteboard');
    $('p', askDlg).textContent = t('{name} wants to draw with you on a shared whiteboard.', { name: p.info.name });
    askDlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      askDlg.close();
      if (act === 'yes' && peers.get(p.info.id) === p) open(p, { guest: !(dlg?.open && hub) });
      else if (act === 'no') { try { p.sendJson({ t: 'wb', a: 'no' }); } catch {} }
    };
    // (on top of the board when it is open)
    if (dlg?.open && askDlg.parentNode !== dlg) dlg.append(askDlg);
    else if (!dlg?.open && askDlg.parentNode !== document.body) document.body.append(askDlg);
    if (!askDlg.open) askDlg.showModal();
    if (document.hidden) notify(t('Whiteboard'), t('{name} wants to draw with you on a shared whiteboard.', { name: p.info.name }));
    messageSound?.();
  }
  function join(p) {
    invited.delete(p.info.id);
    lost.delete(p.info.name);
    const fresh = !members.has(p.info.id);
    members.set(p.info.id, p);
    note('');
    if (fresh && members.size > 1) toast(t('{name} joined', { name: p.info.name }));
    // The same device with a new card (it reconnected): the old one is not on the board any more
    for (const [id, x] of members) if (id !== p.info.id && x.info.name === p.info.name && peers.get(id) !== x) members.delete(id);
    whoText();
    shareAll(p);
    tellWho();
  }
  // What an incoming message changes; true when it should go on to the others (hub)
  function apply(p, msg) {
    if (msg.a === 'all' && Array.isArray(msg.s)) {
      if (msg.first && Array.isArray(msg.pages)) for (const pg of msg.pages.slice(0, MAX_PAGES)) if (!pages.some((x) => x.id === pg.id)) gotPage({ id: pg.id, bg: pg.bg });
      let added = false;
      for (const s of msg.s.slice(0, 200)) if (addRemote(s)) added = true;
      if (added) { trim(); redraw(); changed(); }
      return true;
    }
    if (msg.a === 'pt') {
      const id = okId(msg.id);
      if (!id) return false;
      let s = live.get(id) || items.find((x) => x.id === id && !x.me && (x.k || 's') === 's');
      if (!s) {
        s = addRemote({ ...msg, k: 's' });
        if (s) { live.set(id, s); drawMore(s, 0); }
        if (live.size > 20) live.delete(live.keys().next().value);
        changed();
        return !!s;
      }
      const from = s.p.length;
      const more = okPoints(msg.p);
      if (s.p.length + more.length > MAX_POINTS * 2) return false;
      s.p.push(...more.slice(0, more.length - (more.length % 2)));
      drawMore(s, from);
      changed();
      return true;
    }
    if (msg.a === 'add') {
      const s = addRemote(msg.o);
      if (s) { if (s.pg === pgId()) redraw(); trim(); changed(); }
      return !!s;
    }
    if (msg.a === 'img') return gotImgPart(msg) || true;
    if (msg.a === 'del') {
      const i = items.findIndex((x) => x.id === msg.id && !x.me);
      if (i >= 0) { items.splice(i, 1); redraw(); changed(); }
      return i >= 0;
    }
    if (msg.a === 'clear') {
      const pg = okId(msg.pg);
      items = pg ? items.filter((x) => x.pg !== pg) : [];
      live.clear();
      redraw();
      toast(t('{name} cleared the whiteboard', { name: msg.n || p.info.name }));
      changed();
      return true;
    }
    if (msg.a === 'new') {
      emptyBoard();
      toast(t('{name} started a new board', { name: msg.n || p.info.name }));
      changed();
      return true;
    }
    if (msg.a === 'page') { gotPage(msg); return true; }
    if (msg.a === 'mod' && Array.isArray(msg.o)) {
      const list = [];
      for (const o of msg.o.slice(0, 500)) { const st = okItem(o); if (st && (items.some((x) => x.id === st.id) || items.length < MAX_ITEMS)) { replaceItem(st); list.push(st); } }
      if (msg.top && list.length) { const ids = new Set(list.map((x) => x.id)); items = items.filter((x) => !ids.has(x.id)).concat(items.filter((x) => ids.has(x.id))); }
      if (list.some(onPage)) { scheduleRedraw(); paintLater(); }
      if (list.length) changed();
      return list.length > 0;
    }
    if (msg.a === 'rm' && Array.isArray(msg.ids)) {
      const ids = new Set(msg.ids.slice(0, 3000).filter(okId));
      const before = items.length;
      items = items.filter((x) => !ids.has(x.id));
      if (items.length === before) return false;
      for (const id of ids) { sel.delete(id); live.delete(id); }
      redraw();
      paintLater();
      changed();
      return true;
    }
    if (msg.a === 'go') {
      const i = pages.findIndex((x) => x.id === msg.pg);
      if (i < 0) return false;
      if (i !== page) goPage(i);
      toast(t('{name} brought you to page {n}', { name: msg.n || p.info.name, n: i + 1 }));
      return true;
    }
    if (msg.a === 'ptr') {
      const who = typeof msg.who === 'string' ? msg.who.slice(0, 64) : p.info.id;
      const name = typeof msg.n === 'string' ? msg.n.slice(0, 60) : p.info.name;
      const at = Date.now();
      const q = ptrs.get(who) || { name, trail: [] };
      q.name = name;
      q.at = at;
      q.off = !!msg.off;
      if (!msg.off) {
        q.x = okNum(msg.x, -50, W + 50);
        q.y = okNum(msg.y, -50, H + 50);
        q.pg = okId(msg.pg) || pages[0].id;
        if (msg.l) { q.trail.push([q.x, q.y, at]); paintLater(); }
      }
      ptrs.set(who, q);
      paintPtrs();
      return true;
    }
    return false;
  }

  function onMsg(p, msg) {
    if (IS_TV) return;
    const open_ = !!dlg?.open;
    const isMember = open_ && (members.has(p.info.id) || invited.has(p.info.id));
    if (msg.a === 'open') {
      // (also a device that was on this board and came back, or opened it again: no new invite on top of the drawing)
      if (open_ && (invited.has(p.info.id) || isMember || known(p))) {
        if (!isMember && members.size + invited.size >= MAX_MEMBERS + (invited.has(p.info.id) ? 1 : 0)) return invite(p);
        lost.delete(p.info.name);
        sendTo(p, { a: 'here', ...(hub && members.size ? { hub: 1 } : {}) });
        join(p);
      } else invite(p);
      return;
    }
    if (msg.a === 'here') {
      if (open_ && (invited.has(p.info.id) || isMember)) {
        lost.delete(p.info.name);
        // It already passes the board between other devices: it stays the one in the middle
        if (msg.hub && !members.size && invited.size <= 1) hub = false;
        join(p);
      }
      return;
    }
    if (msg.a === 'no') {
      if (open_ && invited.delete(p.info.id)) { note(t('{name} said not now.', { name: p.info.name })); paintWho(); }
      return;
    }
    if (!isMember) return;
    if (msg.a === 'bye') {
      members.delete(p.info.id);
      invited.delete(p.info.id);
      ptrs.delete(p.info.id);
      paintPtrs();
      if (hub && members.size) { toast(t('{name} closed the whiteboard', { name: p.info.name })); whoText(); tellWho(); }
      else { $('.wb-who', dlg).textContent = t('{name} closed the whiteboard', { name: p.info.name }); paintButtons(); }
      return;
    }
    if (msg.a === 'who') {
      if (!hub && Array.isArray(msg.n)) { others = msg.n.slice(0, 8).map((x) => String(x).slice(0, 60)); whoText(); }
      return;
    }
    const pass = apply(p, msg);
    // The one who started the board passes it on to the others
    if (pass && hub && members.size > 1) {
      const fwd = { ...msg };
      if (msg.a === 'ptr' || msg.a === 'clear' || msg.a === 'new' || msg.a === 'go') { fwd.n = p.info.name; fwd.who = p.info.id; }
      if (msg.a === 'all') fwd.pages = pages;
      send(fwd, p);
    }
  }
  window.addEventListener('omnibeam-peer-left', (e) => {
    if (!dlg?.open) return;
    const p = members.get(e.detail) || invited.get(e.detail);
    if (!p) return;
    const wasMember = members.has(e.detail);
    members.delete(e.detail);
    invited.delete(e.detail);
    outbox.delete(e.detail);
    ptrs.delete(e.detail);
    paintPtrs();
    if (hub && members.size) { whoText(); tellWho(); }
    if (wasMember) {
      lost.set(p.info.name, { pair: pairOf(p), at: Date.now() });
      if (!lostTimer) lostTimer = setInterval(findLost, 1500);
      $('.wb-who', dlg).textContent = t('Waiting for {name} to come back…', { name: p.info.name });
      paintButtons();
    } else $('.wb-who', dlg).textContent = t('{name} left', { name: p.info.name });
  });
  // A device that dropped off the board is back: ask it again (it joins by itself)
  function findLost() {
    if (!dlg?.open) return;
    for (const [name, l] of lost) {
      if (Date.now() - l.at > LOST_FOR) { lost.delete(name); continue; }
      const p = [...peers.values()].find((x) => x.info.name === name && !members.has(x.info.id) && (!l.pair || !pairOf(x) || l.pair === pairOf(x)));
      if (!p) continue;
      // Both look for each other; one asks first and the other only if that didn't come (see sendTo). Asked again
      // every few seconds until it answers.
      if (l.seenId !== p.info.id) { l.seenId = p.info.id; l.seen = Date.now(); }
      if (!first(p) && Date.now() - l.seen < 6000) continue;
      if (Date.now() - (l.asked || 0) < 5000) continue;
      l.asked = Date.now();
      invited.set(p.info.id, p);
      sendTo(p, { a: 'open', back: 1 });
    }
    if (!lost.size) { clearInterval(lostTimer); lostTimer = 0; }
  }

  window.Board = {
    open,
    onMsg,
    strokes: () => items,
    pages: () => pages.map((x) => ({ ...x })),
    page: () => page,
    view: () => ({ ...view }),
    members: () => [...members.values()].map((p) => p.info.name),
    hasImage: (id) => imgEls.has(id),
    selected: () => [...sel],
    // The colour at a point of the board as this screen shows it ([r, g, b, a])
    pixel: (x, y) => [...ctx.getImageData(Math.round((view.ox + x * view.s) * dpr), Math.round((view.oy + y * view.s) * dpr), 1, 1).data],
  };
})();
