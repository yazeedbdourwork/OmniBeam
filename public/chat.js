// OmniBeam: the chat view of one device, loaded by app.js when it is first opened (More… on a device -> Chat, the
// Chat button of a paired device, or the small number on a card). It shows what was sent to and received from that
// device, messages and files, in time order, like a messenger: what came in on one side, what this device sent on
// the other (the sides follow the page's direction, so they swap in Arabic and Urdu). Received photos show a small
// picture and every received file can be saved or previewed; sent files show their name and how the send went.
// It is the only place to write and read messages (every "Send message" opens it; a message that arrives while it is
// closed opens it by itself, or shows a small banner that opens it when the person is busy with something else).
// The head has Ring (to find that device), Pin a note, the message sound (on/off) and Clear chat. A pinned note (a
// Wi-Fi password, an address) stays at the top of the chat, on this device only, until it is unpinned: also after
// the messages are cleared or too old. A message that is only a link has an Open link button. The box at the bottom sends a message or files to that
// device; a paired device that is offline gets them as soon as it opens OmniBeam (like its greyed card). Everything comes from the history kept on this device (see Chat view in
// app.js): nothing new is stored, and nothing goes to the server.
// Messenger look (2026-11-24): coloured bubbles with tails, grouped when close together; ticks on sent messages
// (✓ sent, ✓✓ arrived, blue ✓✓ read: the other device says so when the message reaches it and when its chat is on
// screen); "typing…"; reactions and Reply (with a quote of the message answered) shared with the other device;
// a message menu (long-press, right-click or the small arrow: react, Reply, Copy, Pin, Delete for me); an emoji
// panel; the round Send button (the paper clip while the box is empty); photos filling their bubble; a wallpaper;
// "↓ New messages" when scrolled up; a small card for links (made here from the address: no page is fetched); big
// emoji. Older versions of OmniBeam ignore ticks, typing and reactions, and show a reply as a plain message.
// More (2026-11-25): voice and video calls (call.js), search in the chat, "Media, files and links", Forward a message
// or file to another device, Translate a message (the browser's own on-device translator, where it has one),
// disappearing messages (a timer for the chat, set on both devices), Send later, and a photo editor (edit.js) when
// one photo is chosen. The head keeps calls, search and ⋮ (Ring, Pin a note, sound, Clear chat… are in ⋮).
// More (2026-11-28), in ⋮: Share location (now, or live for 15 min / 1 h / 8 h while this page stays open: a map card
// that moves; map pictures from OpenStreetMap) and Send a contact (a card with Save contact: on Android the phone's
// "new contact" screen opens filled in, elsewhere a .vcf file the contacts app opens). Both are sent as ordinary
// messages (see LOC_RE and contactOf), so older versions, notifications, the TV and offline devices show them as text.
// More (2026-11-29), with chatplus.js: Create a poll and Export chat in ⋮, a Stickers tab (and GIF) in the emoji
// panel, small pictures of the photos in a transfer's question, and the words of a voice message under it (Voice
// messages with text, in ⋮: the browser's speech service writes them down while recording).
// Edit (2026-11-29, in the message menu, or ↑ in an empty box): fix a message already sent, within a day, while the
// other device is here: {t:'edit', id, text}; both devices show the new words with "edited" (Sent.edit, Messages.edit).
// More (2026-11-29c): Star a message (message menu; ⋮ -> Starred messages lists them, on this device only), text
// styles (*bold* _italic_ ~strike~ `code`, fmtText in app.js), View-once photo (⋮: the photo can be opened one time,
// then it is deleted; see onOncePhoto in app.js) and Walkie-talkie (⋮: hold the button and talk, walkie.js).
// More (2026-11-30), with chatmore.js: Send an event in ⋮ (a calendar card: Add to calendar / Google Calendar),
// Remind me in the message menu (⏰ next to its time; Reminders in app.js shows it then), Lock chat in ⋮ (ChatLock in
// app.js: the chat PIN or fingerprint to open it; Hide it too), and read ticks / Last seen kept private (Privacy).
'use strict';
(function () {
  const STYLE = `
.chat-dialog { width: min(640px, 100vw); max-width: 100vw; height: min(820px, 100dvh); max-height: 100dvh; padding: 0; display: flex; flex-direction: column; overflow: hidden; }
.chat-dialog:not([open]) { display: none; }
@media (max-width: 640px) { .chat-dialog { width: 100vw; height: 100dvh; margin: 0; border-radius: 0; } }
.chat-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-bottom: 1px solid var(--border, rgba(127,127,127,.25)); }
.chat-head .avatar { width: 38px; height: 38px; border-radius: 50%; display: flex; align-items: center; justify-content: center; flex: none; color: #fff; }
.chat-head .avatar svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 2; }
.chat-head .avatar .emoji { font-size: 22px; }
.chat-head .chat-who { flex: 1; min-width: 0; }
.chat-head .chat-who b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat-head .chat-who small { opacity: .75; }
.chat-thread { flex: 1; overflow-y: auto; padding: 12px; display: flex; flex-direction: column; gap: 6px; overscroll-behavior: contain; background-color: rgba(127,127,127,.06); background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cg fill='none' stroke='%23808080' stroke-opacity='.16' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M20 30h18l6 6v22H20z M38 30v6h6'/%3E%3Cpath d='M112 22l14 8-14 8 3-8z'/%3E%3Cpath d='M70 92c0-5 7-5 7 0 0-5 7-5 7 0 0 5-7 9-7 11-0-2-7-6-7-11z'/%3E%3Ccircle cx='130' cy='110' r='7'/%3E%3Cpath d='M24 120l6 6 12-12'/%3E%3Cpath d='M90 140h20M100 130v20'/%3E%3Cpath d='M66 30a8 8 0 0 1 16 0'/%3E%3C/g%3E%3C/svg%3E"); background-size: 160px 160px; }
.chat-day { align-self: center; font-size: 12px; opacity: .7; padding: 2px 10px; border-radius: 999px; background: rgba(127,127,127,.15); margin: 8px 0 2px; }
.chat-empty { margin: auto; text-align: center; opacity: .75; max-width: 30ch; }
.bubble { position: relative; max-width: min(78%, 440px); padding: 7px 10px 5px; border-radius: 18px; background: var(--bubble-in); color: inherit; overflow-wrap: anywhere; unicode-bidi: plaintext; box-shadow: 0 1px 1.5px rgba(0,0,0,.13); -webkit-touch-callout: none; transition: transform .15s; }
.chat-dialog { --bubble-in: #fff; --bubble-out: #6c5ce7; --bubble-out-fg: #fff; --tick-read: #53bdeb; }
:root[data-theme="dark"] .chat-dialog { --bubble-in: #3a3e4b; --bubble-out: #6f63e8; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .chat-dialog { --bubble-in: #3a3e4b; --bubble-out: #6f63e8; } }
.bubble.in { align-self: flex-start; }
.bubble.out { align-self: flex-end; background: var(--bubble-out); color: var(--bubble-out-fg); }
.bubble.in .msg-text a { color: var(--accent, #6c5ce7); }
.bubble.out a, .bubble.out .link-btn { color: inherit !important; text-decoration: underline; }
.bubble.grp { margin-top: -3px; }
.bubble.in.grp { border-start-start-radius: 6px; }
.bubble.out.grp { border-start-end-radius: 6px; }
.bubble.in.more-next { border-end-start-radius: 6px; }
.bubble.out.more-next { border-end-end-radius: 6px; }
.bubble.tail.in { border-end-start-radius: 4px; }
.bubble.tail.out { border-end-end-radius: 4px; }
.bubble.tail::after { content: ""; position: absolute; bottom: 0; width: 10px; height: 14px; background: inherit; }
.bubble.tail.in::after { left: -5px; clip-path: polygon(100% 0, 100% 100%, 0 100%); border-bottom-left-radius: 3px; }
.bubble.tail.out::after { right: -5px; clip-path: polygon(0 0, 100% 100%, 0 100%); border-bottom-right-radius: 3px; }
[dir=rtl] .bubble.tail.in::after { left: auto; right: -5px; clip-path: polygon(0 0, 100% 100%, 0 100%); }
[dir=rtl] .bubble.tail.out::after { right: auto; left: -5px; clip-path: polygon(100% 0, 100% 100%, 0 100%); }
.bubble.big-emoji { background: none; box-shadow: none; padding: 0 2px; }
.bubble.big-emoji::after { display: none; }
.bubble.big-emoji .msg-text { font-size: 44px; line-height: 1.15; }
.bubble.big-emoji .chat-meta { background: rgba(0,0,0,.35); color: #fff; padding: 1px 6px; border-radius: 8px; opacity: 1; }
.bubble.has-react { margin-bottom: 14px; }
.bubble .chat-react { position: absolute; bottom: -15px; right: 10px; display: flex; gap: 1px; padding: 1px 5px; border-radius: 999px; background: var(--bubble-in); color: var(--fg, #222); box-shadow: 0 1px 3px rgba(0,0,0,.25); font-size: 14px; line-height: 20px; cursor: pointer; border: 0; font-family: inherit; }
.bubble.in .chat-react { right: auto; left: 10px; }
[dir=rtl] .bubble .chat-react { right: auto; left: 10px; }
[dir=rtl] .bubble.in .chat-react { left: auto; right: 10px; }
.bubble .chat-react .n { font-size: 11px; margin-inline-start: 2px; opacity: .8; }
.bubble-more { position: absolute; top: 2px; right: 2px; width: 24px; height: 24px; border: 0; border-radius: 50%; padding: 0; background: inherit; color: inherit; font-size: 13px; line-height: 24px; cursor: pointer; opacity: 0; transition: opacity .15s; }
[dir=rtl] .bubble-more { right: auto; left: 2px; }
.bubble:hover .bubble-more, .bubble-more:focus { opacity: .9; }
@media (hover: none) { .bubble-more { pointer-events: none; } }
.bubble .chat-quote { display: block; width: 100%; text-align: start; border: 0; border-inline-start: 3px solid var(--accent, #6c5ce7); border-radius: 8px; background: rgba(127,127,127,.16); color: inherit; font: inherit; font-size: 12.5px; padding: 4px 8px; margin: 2px 0 5px; cursor: pointer; overflow: hidden; }
.bubble.out .chat-quote { background: rgba(255,255,255,.18); border-inline-start-color: rgba(255,255,255,.85); }
.bubble .chat-quote b { display: block; font-size: 12px; color: var(--accent, #6c5ce7); }
.bubble.out .chat-quote b { color: inherit; }
.bubble .chat-quote span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: .85; unicode-bidi: plaintext; }
.bubble .chat-link-card, .chat-media .chat-link-card { display: flex; gap: 8px; align-items: center; margin: 6px 0 2px; padding: 6px 8px; border-radius: 10px; background: rgba(127,127,127,.14); color: inherit !important; text-decoration: none !important; min-width: 0; }
.bubble.out .chat-link-card { background: rgba(255,255,255,.16); }
.bubble .chat-link-card .lc-ico, .chat-media .chat-link-card .lc-ico { flex: none; width: 34px; height: 34px; border-radius: 8px; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 16px; text-transform: uppercase; }
.bubble .chat-link-card .lc-txt, .chat-media .chat-link-card .lc-txt { min-width: 0; }
.bubble .chat-link-card b, .bubble .chat-link-card small, .chat-media .chat-link-card b, .chat-media .chat-link-card small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.bubble .chat-link-card small, .chat-media .chat-link-card small { opacity: .75; font-size: 11.5px; }
.bubble.flash { animation: chat-flash 1.2s; }
@keyframes chat-flash { 0%, 60% { box-shadow: 0 0 0 3px var(--accent, #6c5ce7); } 100% { box-shadow: 0 1px 1.5px rgba(0,0,0,.13); } }
.bubble.photo { padding: 3px; }
.bubble.photo .chat-file, .bubble.photo .chat-acts, .bubble.photo .chat-foot { padding: 0 7px; }
.bubble.photo .chat-foot { padding-bottom: 3px; }
.chat-why { margin: 4px 10px 0; font-size: .78rem; line-height: 1.3; opacity: .9; overflow-wrap: anywhere; }
.chat-photo { position: relative; }
.chat-photo .chat-thumb { width: 100%; max-height: 320px; object-fit: cover; margin-bottom: 4px; border-radius: 15px; }
.chat-photo .chat-meta.on-photo { position: absolute; bottom: 10px; right: 8px; background: rgba(0,0,0,.45); color: #fff; padding: 1px 7px; border-radius: 9px; opacity: 1; }
[dir=rtl] .chat-photo .chat-meta.on-photo { right: auto; left: 8px; }
.chat-meta .tick { display: inline-block; margin-inline-start: 3px; letter-spacing: -3px; font-weight: 700; padding-inline-end: 3px; }
.chat-meta .tick.r { color: var(--tick-read); }
.bubble.out .chat-meta .tick.r { color: #8fe3ff; }
.chat-typing { align-self: flex-start; background: var(--bubble-in); border-radius: 18px; border-end-start-radius: 4px; padding: 10px 14px; display: flex; gap: 4px; box-shadow: 0 1px 1.5px rgba(0,0,0,.13); }
.chat-typing i { width: 7px; height: 7px; border-radius: 50%; background: currentColor; opacity: .4; animation: chat-dot 1.2s infinite; }
.chat-typing i:nth-child(2) { animation-delay: .2s; }
.chat-typing i:nth-child(3) { animation-delay: .4s; }
@keyframes chat-dot { 0%, 60%, 100% { transform: translateY(0); opacity: .4; } 30% { transform: translateY(-4px); opacity: .9; } }
.chat-head .chat-state.typing { color: var(--accent, #6c5ce7); opacity: 1; font-weight: 600; }
.chat-jump { position: -webkit-sticky; position: sticky; bottom: 4px; align-self: center; margin-top: auto; z-index: 2; border: 0; border-radius: 999px; padding: 7px 14px; background: var(--accent, #6c5ce7); color: #fff; font: inherit; font-size: 13px; font-weight: 600; box-shadow: 0 2px 8px rgba(0,0,0,.25); cursor: pointer; }
.chat-jump[hidden] { display: none; }
.chat-menu { position: fixed; z-index: 30; min-width: 210px; max-width: calc(100vw - 16px); padding: 6px; border-radius: 16px; background: var(--bg, #fff); color: var(--fg, #222); box-shadow: 0 8px 30px rgba(0,0,0,.3); }
.chat-menu[hidden], .chat-menu [hidden] { display: none !important; }
@media (hover: none) { .bubble { -webkit-user-select: none; user-select: none; } }
.chat-menu .react-row { display: flex; justify-content: space-between; gap: 2px; padding: 2px 2px 6px; border-bottom: 1px solid var(--border, rgba(127,127,127,.25)); margin-bottom: 4px; }
.chat-menu .react-row button { border: 0; background: none; font-size: 24px; line-height: 1; padding: 5px; border-radius: 50%; cursor: pointer; transition: transform .1s; }
.chat-menu .react-row button:hover, .chat-menu .react-row button:focus { transform: scale(1.25); background: rgba(127,127,127,.15); }
.chat-menu .react-row button[aria-pressed="true"] { background: var(--accent-soft, rgba(124,92,255,.2)); }
.chat-menu .menu-item { display: flex; width: 100%; align-items: center; gap: 10px; border: 0; background: none; color: inherit; font: inherit; font-size: 14.5px; padding: 9px 10px; border-radius: 10px; cursor: pointer; text-align: start; }
.chat-menu .menu-item:hover, .chat-menu .menu-item:focus { background: rgba(127,127,127,.14); }
.chat-menu .menu-item.danger { color: var(--danger, #c0392b); }
.chat-menu .menu-item span:first-child { width: 20px; text-align: center; }
.chat-emoji { display: grid; grid-template-columns: repeat(auto-fill, minmax(40px, 1fr)); gap: 2px; max-height: 190px; overflow-y: auto; padding: 6px 10px; border-top: 1px solid var(--border, rgba(127,127,127,.25)); }
.chat-emoji[hidden] { display: none; }
.chat-emoji button { border: 0; background: none; font-size: 24px; padding: 4px 0; border-radius: 8px; cursor: pointer; }
.chat-emoji button:hover, .chat-emoji button:focus { background: rgba(127,127,127,.15); }
.chat-replying { display: flex; align-items: center; gap: 8px; margin: 0 10px; padding: 6px 10px; border-inline-start: 3px solid var(--accent, #6c5ce7); border-radius: 8px; background: rgba(127,127,127,.12); font-size: 13px; }
.chat-replying[hidden] { display: none; }
.chat-replying.editing { border-inline-start-color: #f39c12; }
.chat-meta .msg-ed { font-style: italic; }
.chat-replying div { flex: 1; min-width: 0; }
.chat-replying b { display: block; color: var(--accent, #6c5ce7); font-size: 12px; }
.chat-replying span { display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; unicode-bidi: plaintext; }
.chat-compose .round { width: 44px; height: 44px; border-radius: 50%; background: var(--accent, #6c5ce7); color: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.2); border: 0; display: flex; align-items: center; justify-content: center; }
.chat-compose .round svg { width: 21px; height: 21px; stroke: currentColor; fill: none; stroke-width: 2; }
.chat-compose .round:disabled { opacity: .5; }
.chat-compose [hidden] { display: none !important; }
.bubble .msg-text { white-space: pre-wrap; unicode-bidi: plaintext; text-align: start; }
.bubble .chat-meta { font-size: 11px; opacity: .72; white-space: nowrap; }
.bubble .chat-foot { display: flex; align-items: center; justify-content: flex-end; gap: 10px; margin-top: 3px; }
.bubble .chat-foot .chat-acts { margin: 0; margin-inline-end: auto; }
.bubble .chat-file { display: flex; align-items: center; gap: 8px; }
.bubble .chat-file .chat-icon { font-size: 22px; flex: none; }
.bubble .chat-file .chat-name { font-weight: 600; overflow-wrap: anywhere; unicode-bidi: plaintext; }
.bubble .chat-file small { opacity: .75; display: block; }
.bubble .chat-thumb { display: block; max-width: 100%; max-height: 240px; border-radius: 10px; margin-bottom: 6px; background: rgba(127,127,127,.15); cursor: zoom-in; }
.bubble .chat-acts { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
.bubble .chat-acts .link-btn { background: none; border: 0; padding: 0; color: var(--accent); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.bubble.failed .chat-meta, .bubble.declined .chat-meta, .bubble.cancelled .chat-meta { color: var(--danger, #c0392b); opacity: 1; }
.chat-compose { border-top: 1px solid var(--border, rgba(127,127,127,.25)); padding: 8px 10px calc(8px + env(safe-area-inset-bottom)); display: flex; gap: 8px; align-items: flex-end; }
.chat-compose textarea { flex: 1; resize: none; min-height: 40px; max-height: 140px; padding: 9px 12px; border-radius: 20px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; unicode-bidi: plaintext; }
.chat-compose .icon-btn { flex: none; }
.chat-note { font-size: 12px; opacity: .8; padding: 0 12px 6px; }
.chat-dialog .shrink-toggle { margin: 0; padding: 2px 12px 2px; justify-content: flex-end; gap: 2px; font-size: 11.5px; opacity: .85; }
.chat-dialog .shrink-toggle button { padding: 2px 8px; box-shadow: none; background: transparent; font-weight: 600; }
.chat-dialog .shrink-toggle button[aria-pressed="true"] { box-shadow: none; text-decoration: underline; text-underline-offset: 3px; }
.bubble.chat-ask .chat-acts .btn { min-width: 6em; }
.chat-xfer-bar { height: 4px; margin: 6px 10px 2px; border-radius: 2px; background: rgba(255,255,255,.25); overflow: hidden; }
.chat-xfer-bar span { display: block; height: 100%; width: 0; background: #fff; transition: width .3s; }
.chat-state.away { color: #f5b14c; }
.chat-head .icon-btn[data-act=sound][aria-pressed="false"] { opacity: .6; }
.chat-notif { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 12px 6px; padding: 8px 10px; border-radius: 12px; font-size: 13px; background: var(--accent-soft, rgba(124,92,255,.14)); }
.chat-notif span { flex: 1; min-width: 12em; }
.chat-clear-both { display: flex; gap: 8px; align-items: flex-start; margin: 4px 0 14px; cursor: pointer; }
.chat-clear-both[hidden] { display: none; }
.chat-pin { display: flex; align-items: flex-start; gap: 8px; margin: 8px 12px 0; padding: 8px 10px; border-radius: 12px; background: var(--accent-soft, rgba(124,92,255,.14)); border: 1px solid var(--border, rgba(127,127,127,.2)); }
.chat-pin:not([hidden]) + .chat-thread { padding-top: 8px; }
.chat-pin .pin-ico { flex: none; font-size: 15px; line-height: 1.4; }
.chat-pin .pin-text { flex: 1; min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; unicode-bidi: plaintext; text-align: start; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; cursor: pointer; font-size: 14px; }
.chat-pin.open .pin-text { -webkit-line-clamp: unset; display: block; max-height: 40vh; overflow-y: auto; }
.chat-pin .pin-acts { display: flex; gap: 10px; flex: none; }
.chat-pin .link-btn, .bubble .chat-acts .link-btn { background: none; border: 0; padding: 0; color: var(--accent); font: inherit; font-size: 12px; font-weight: 600; cursor: pointer; }
.bubble .chat-link-open { margin-top: 6px; }
.chat-dialog { position: fixed; }
.chat-head { gap: 4px; }
.chat-head .avatar { margin-inline-end: 6px; }
.chat-head .icon-btn[hidden] { display: none; }
.chat-head-menu { position: absolute; top: 56px; right: 8px; z-index: 31; min-width: 230px; max-width: calc(100% - 16px); padding: 6px; border-radius: 16px; background: var(--bg, #fff); color: var(--fg, #222); box-shadow: 0 8px 30px rgba(0,0,0,.3); }
[dir=rtl] .chat-head-menu { right: auto; left: 8px; }
.chat-head-menu[hidden], .chat-head-menu [hidden] { display: none !important; }
.chat-head-menu .menu-item { display: flex; width: 100%; align-items: center; gap: 10px; border: 0; background: none; color: inherit; font: inherit; font-size: 14.5px; padding: 9px 10px; border-radius: 10px; cursor: pointer; text-align: start; }
.chat-head-menu .menu-item:hover, .chat-head-menu .menu-item:focus { background: rgba(127,127,127,.14); }
.chat-head-menu .menu-item:disabled { opacity: .45; cursor: default; }
.chat-head-menu .menu-item.danger { color: var(--danger, #c0392b); }
.chat-head-menu .menu-item svg { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; }
.chat-search { display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--border, rgba(127,127,127,.25)); }
.chat-search[hidden] { display: none; }
.chat-search input { flex: 1; min-width: 0; padding: 7px 12px; border-radius: 18px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; }
.chat-search .n { font-size: 12px; opacity: .75; white-space: nowrap; }
.bubble mark { background: #ffe066; color: #222; border-radius: 3px; padding: 0 1px; }
.bubble.hit-now { box-shadow: 0 0 0 3px #ffe066; }
.chat-vanish { display: flex; align-items: center; gap: 8px; margin: 8px 12px 0; padding: 6px 10px; border-radius: 12px; font-size: 13px; background: rgba(127,127,127,.12); border: 0; color: inherit; font-family: inherit; cursor: pointer; text-align: start; }
.chat-vanish[hidden] { display: none; }
.bubble .chat-fwd { display: block; font-size: 11.5px; font-style: italic; opacity: .75; margin-bottom: 2px; }
.bubble .msg-trans { margin-top: 6px; padding-top: 5px; border-top: 1px solid rgba(127,127,127,.3); white-space: pre-wrap; unicode-bidi: plaintext; text-align: start; }
.bubble .msg-trans small { display: block; font-size: 11px; opacity: .7; }
.bubble.later { opacity: .85; border: 1.5px dashed rgba(255,255,255,.6); }
.bubble.later .chat-meta { opacity: 1; }
.bubble.later .chat-acts .link-btn { color: inherit; text-decoration: underline; }
.chat-media { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; background: var(--bg, #fff); color: var(--fg, #222); }
.chat-media[hidden] { display: none; }
.chat-media .cm-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border, rgba(127,127,127,.25)); }
.chat-media .cm-head b { flex: 1; }
.chat-media .cm-tabs { display: flex; gap: 4px; padding: 8px 12px 4px; }
.chat-media .cm-tabs button { flex: 1; border: 0; border-radius: 999px; padding: 8px 6px; font: inherit; font-size: 13.5px; font-weight: 600; background: rgba(127,127,127,.12); color: inherit; cursor: pointer; }
.chat-media .cm-tabs button[aria-selected="true"] { background: var(--accent, #6c5ce7); color: #fff; }
.chat-media .cm-body { flex: 1; overflow-y: auto; padding: 8px 12px 16px; }
.chat-media .cm-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 4px; }
.chat-media .cm-grid button { position: relative; aspect-ratio: 1; border: 0; padding: 0; border-radius: 8px; overflow: hidden; background: rgba(127,127,127,.15); cursor: pointer; font-size: 26px; color: inherit; }
.chat-media .cm-grid img { width: 100%; height: 100%; object-fit: cover; display: block; }
.chat-media .cm-grid .vid { position: absolute; bottom: 4px; left: 6px; font-size: 13px; color: #fff; text-shadow: 0 1px 2px #000; }
.chat-media .cm-row { display: flex; align-items: center; gap: 10px; padding: 9px 2px; border-bottom: 1px solid var(--border, rgba(127,127,127,.18)); }
.chat-media .cm-row .ic { font-size: 22px; flex: none; }
.chat-media .cm-row .tx { flex: 1; min-width: 0; }
.chat-media .cm-row .tx b, .chat-media .cm-row .tx small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; unicode-bidi: plaintext; }
.chat-media .cm-row .tx small { opacity: .7; font-size: 12px; }
.chat-media .cm-row a { color: inherit; }
.chat-media .cm-empty { opacity: .7; text-align: center; margin: 40px auto; max-width: 30ch; }
.chat-pick-list { display: flex; flex-direction: column; gap: 4px; margin: 10px 0 14px; }
.chat-pick-list button { display: flex; justify-content: space-between; align-items: center; border: 1px solid var(--border, rgba(127,127,127,.3)); border-radius: 12px; background: none; color: inherit; font: inherit; padding: 11px 14px; cursor: pointer; text-align: start; }
.chat-pick-list button[aria-checked="true"] { border-color: var(--accent, #6c5ce7); box-shadow: 0 0 0 1px var(--accent, #6c5ce7); font-weight: 600; }
.chat-pick-list button[aria-checked="true"]::after { content: "✓"; color: var(--accent, #6c5ce7); }
.chat-later-when { display: flex; flex-wrap: wrap; gap: 6px; margin: 8px 0; }
.chat-later-when button { border: 1px solid var(--border, rgba(127,127,127,.3)); border-radius: 999px; background: none; color: inherit; font: inherit; font-size: 13px; padding: 6px 12px; cursor: pointer; }
.chat-later-dlg input[type=datetime-local] { width: 100%; padding: 9px 10px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; }
@media (max-width: 380px) { .chat-head .icon-btn { width: 36px; height: 36px; } .chat-head .avatar { width: 34px; height: 34px; } }
.bubble.loc, .bubble.vcard { width: min(300px, 100%); }
.loc-map { position: relative; height: 150px; margin: -2px -4px 6px; border-radius: 12px; overflow: hidden; background: #e6e2d8; cursor: pointer; }
.loc-map img { position: absolute; width: 256px; height: 256px; max-width: none; pointer-events: none; user-select: none; }
.loc-map .loc-pin { position: absolute; left: 50%; top: 50%; width: 26px; height: 26px; margin: -26px 0 0 -13px; border-radius: 50% 50% 50% 0; transform: rotate(-45deg); background: #e5484d; border: 3px solid #fff; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
.loc-map .loc-pin.live::after { content: ""; position: absolute; inset: -9px; border-radius: 50%; border: 2px solid #e5484d; animation: loc-pulse 1.6s infinite; }
@keyframes loc-pulse { from { opacity: .9; transform: scale(.6); } to { opacity: 0; transform: scale(1.6); } }
@media (prefers-reduced-motion: reduce) { .loc-map .loc-pin.live::after { animation: none; } }
.loc-map .loc-attr { position: absolute; right: 0; bottom: 0; font-size: 10px; padding: 1px 5px; background: rgba(255,255,255,.8); color: #333; border-start-start-radius: 6px; }
.loc-info b, .vc-info b { display: block; }
.loc-info small, .vc-info small { display: block; opacity: .8; }
.vc-head { display: flex; gap: 10px; align-items: center; margin: 2px 0 6px; }
.vc-head .vc-av { flex: none; width: 42px; height: 42px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; font-size: 18px; }
.vc-info a { color: inherit !important; }
.bubble .chat-acts .loc-stop { color: #e5484d; }
.chat-contact-dlg .vc-form { display: grid; grid-template-columns: auto 1fr; gap: 8px 12px; align-items: center; margin: 10px 0; }
.chat-contact-dlg { width: min(460px, calc(100vw - 24px)); }
.chat-contact-dlg .vc-src { display: flex; flex-wrap: wrap; gap: 8px; margin: 6px 0 4px; }
.chat-contact-dlg .vc-hint { font-size: 12.5px; color: var(--muted); margin: 6px 0 2px; line-height: 1.4; }
.chat-contact-dlg [hidden] { display: none !important; }
.chat-contact-dlg .vc-bar { display: flex; align-items: center; gap: 10px; margin: 10px 0 4px; }
.chat-contact-dlg .vc-find { flex: 1; min-width: 0; padding: 8px 12px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; }
.chat-contact-dlg .vc-all { display: flex; align-items: center; gap: 6px; font-size: 13px; white-space: nowrap; cursor: pointer; }
.chat-contact-dlg .link-btn { background: none; border: 0; padding: 4px 0; color: var(--accent); font: inherit; font-size: 13px; font-weight: 600; cursor: pointer; }
.chat-contact-dlg .vc-count { font-size: 12px; color: var(--muted); margin: 4px 2px; }
.chat-contact-dlg .vc-list { list-style: none; margin: 0 0 8px; padding: 0; max-height: min(46vh, 380px); overflow-y: auto; border-radius: 12px; border: 1px solid var(--border, rgba(127,127,127,.25)); }
.chat-contact-dlg .vc-list li + li { border-top: 1px solid var(--border, rgba(127,127,127,.18)); }
.chat-contact-dlg .vc-list label { display: flex; align-items: center; gap: 10px; padding: 8px 12px; cursor: pointer; }
.chat-contact-dlg .vc-list label:hover { background: rgba(127,127,127,.08); }
.chat-contact-dlg .vc-list .vc-av { flex: none; width: 34px; height: 34px; border-radius: 50%; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700; }
.chat-contact-dlg .vc-list .vc-tx { min-width: 0; }
.chat-contact-dlg .vc-list b, .chat-contact-dlg .vc-list small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; unicode-bidi: plaintext; }
.chat-contact-dlg .vc-list small { font-size: 12px; color: var(--muted); }
.chat-contact-dlg .vc-form input { width: 100%; min-width: 0; padding: 8px 12px; border-radius: 10px; border: 1px solid var(--border, rgba(127,127,127,.35)); background: transparent; color: inherit; font: inherit; }
.chat-meta .msg-star { color: #f5b301; margin-inline-end: 3px; }
.bubble.out .chat-meta .msg-star { color: #ffd54a; }
.bubble.flash { animation: chat-flash 1.6s ease-out; }
@keyframes chat-flash { 0%, 40% { box-shadow: 0 0 0 3px #f5b301; } 100% { box-shadow: none; } }
.chat-stars { position: absolute; inset: 0; z-index: 20; display: flex; flex-direction: column; background: var(--bg, #fff); color: var(--fg, #222); }
.chat-stars[hidden] { display: none; }
.chat-stars .cm-head { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid var(--border, rgba(127,127,127,.25)); }
.chat-stars .cm-head b { flex: 1; }
.chat-stars .cm-body { flex: 1; overflow-y: auto; padding: 8px 12px 16px; }
.chat-stars .st-row { display: block; width: 100%; text-align: start; border: 0; border-bottom: 1px solid var(--border, rgba(127,127,127,.18)); background: none; color: inherit; font: inherit; padding: 10px 2px; cursor: pointer; }
.chat-stars .st-row small { display: block; opacity: .7; font-size: 12px; margin-bottom: 2px; }
.chat-stars .st-row span { display: block; overflow-wrap: anywhere; unicode-bidi: plaintext; white-space: pre-wrap; max-height: 6.5em; overflow: hidden; }
.chat-stars .st-none { text-align: center; opacity: .75; margin: 30px auto; max-width: 32ch; }
.once-box { display: flex; align-items: center; gap: 10px; min-width: 200px; }
.once-box .once-ico { width: 40px; height: 40px; border-radius: 50%; flex: none; display: flex; align-items: center; justify-content: center; font-size: 20px; background: rgba(127,127,127,.2); }
.once-box.seen .once-ico { opacity: .55; }
.once-box b { display: block; }
.once-box small { opacity: .8; }
.once-box .btn { margin-inline-start: auto; }
.once-view { position: fixed; inset: 0; z-index: 2147483000; background: #000; display: flex; flex-direction: column; align-items: center; justify-content: center; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.once-view img { max-width: 100vw; max-height: calc(100dvh - 90px); object-fit: contain; pointer-events: none; }
.once-view p { color: #fff; opacity: .85; margin: 10px 16px; text-align: center; font-size: 14px; }
.once-view button { position: absolute; top: calc(12px + env(safe-area-inset-top)); right: 12px; width: 44px; height: 44px; border-radius: 50%; border: 0; background: rgba(255,255,255,.2); color: #fff; font-size: 22px; cursor: pointer; }
[dir=rtl] .once-view button { right: auto; left: 12px; }
.chat-walkie { display: flex; align-items: center; gap: 12px; padding: 8px 12px; border-top: 1px solid var(--border, rgba(127,127,127,.25)); background: rgba(127,127,127,.08); }
.chat-walkie[hidden] { display: none; }
.chat-walkie .wt-talk { flex: none; width: 64px; height: 64px; border-radius: 50%; border: 0; background: var(--accent, #6c5ce7); color: #fff; font-size: 26px; cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; box-shadow: 0 2px 8px rgba(0,0,0,.25); }
.chat-walkie .wt-talk.on { background: #e53935; transform: scale(1.08); box-shadow: 0 0 0 8px rgba(229,57,53,.25); }
.chat-walkie .wt-talk:disabled { opacity: .45; cursor: default; }
.chat-walkie .wt-text { flex: 1; min-width: 0; font-size: 13.5px; }
.chat-walkie .wt-text b { display: block; font-size: 14.5px; }
.chat-walkie .wt-text small { opacity: .8; }
/* ---- Professional look (2026-12-25): calm surfaces, flat header buttons, a plain soft wallpaper, refined bubbles,
   one rounded message field, a quiet Photos switch. Shared by the room's group chat (group.js uses .chat-dialog). ---- */
.chat-dialog { --chat-top: rgba(255,255,255,.92); --chat-wall: #eef0f6; --chat-dot: rgba(60,66,90,.07); --chat-field: #f1f3f8; --chat-line: rgba(30,35,60,.09);
  --bubble-in: #ffffff; --bubble-out: linear-gradient(135deg, #6a5cf0 0%, #5248e8 100%); --bubble-out-solid: #5248e8; --chat-shadow: 0 1px 1px rgba(20,25,50,.06), 0 1px 3px rgba(20,25,50,.08);
  border-radius: 22px; box-shadow: 0 24px 70px rgba(15,20,45,.28), 0 2px 8px rgba(15,20,45,.12); background: var(--chat-wall); color: var(--fg); }
:root[data-theme="dark"] .chat-dialog { --chat-top: rgba(36,39,49,.94); --chat-wall: #1b1d25; --chat-dot: rgba(255,255,255,.035); --chat-field: #2c2f3b; --chat-line: rgba(255,255,255,.07);
  --bubble-in: #2d303c; --bubble-out: linear-gradient(135deg, #7468f2 0%, #5d52e6 100%); --bubble-out-solid: #5d52e6; --chat-shadow: 0 1px 2px rgba(0,0,0,.35); }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) .chat-dialog { --chat-top: rgba(36,39,49,.94); --chat-wall: #1b1d25; --chat-dot: rgba(255,255,255,.035); --chat-field: #2c2f3b; --chat-line: rgba(255,255,255,.07);
  --bubble-in: #2d303c; --bubble-out: linear-gradient(135deg, #7468f2 0%, #5d52e6 100%); --bubble-out-solid: #5d52e6; --chat-shadow: 0 1px 2px rgba(0,0,0,.35); } }
@media (max-width: 640px) { .chat-dialog { border-radius: 0; box-shadow: none; } }
.chat-dialog .chat-head { position: relative; z-index: 3; gap: 2px; padding: 10px 10px 10px 14px; min-height: 64px; box-sizing: border-box; background: var(--chat-top); border-bottom: 1px solid var(--chat-line); -webkit-backdrop-filter: saturate(160%) blur(14px); backdrop-filter: saturate(160%) blur(14px); }
.chat-dialog .chat-head .avatar { position: relative; width: 42px; height: 42px; margin-inline-end: 10px; box-shadow: 0 0 0 2px var(--chat-top), 0 2px 6px rgba(0,0,0,.15); }
.chat-dialog .chat-head.online .avatar::after { content: ""; position: absolute; right: 0; bottom: 0; width: 11px; height: 11px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 0 2.5px var(--chat-top); }
[dir=rtl] .chat-dialog .chat-head.online .avatar::after { right: auto; left: 0; }
.chat-dialog .chat-head .chat-who b { font-size: 16px; font-weight: 650; letter-spacing: -.01em; }
.chat-dialog .chat-head .chat-who small { display: block; margin-top: 1px; font-size: 12.5px; color: var(--muted); opacity: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chat-dialog .chat-head.online .chat-state:not(.typing):not(.away) { color: #16a34a; }
:root[data-theme="dark"] .chat-dialog .chat-head.online .chat-state:not(.typing):not(.away) { color: #4ade80; }
.chat-dialog .chat-head .icon-btn, .chat-dialog .chat-search .icon-btn, .chat-dialog .cm-head .icon-btn, .chat-dialog .chat-replying .icon-btn, .chat-dialog .chat-walkie .icon-btn { width: 38px; height: 38px; background: transparent; box-shadow: none; color: var(--muted); transition: background .15s, color .15s; }
.chat-dialog .chat-head .icon-btn:hover, .chat-dialog .chat-head .icon-btn:focus-visible, .chat-dialog .chat-head .icon-btn[aria-expanded="true"],
.chat-dialog .chat-search .icon-btn:hover, .chat-dialog .cm-head .icon-btn:hover, .chat-dialog .chat-replying .icon-btn:hover { background: var(--accent-soft, rgba(108,99,255,.14)); color: var(--accent); box-shadow: none; }
.chat-dialog .chat-head .icon-btn svg { width: 21px; height: 21px; stroke-width: 1.9; }
.chat-dialog .chat-head .icon-btn[data-act=close] { margin-inline-start: 4px; }
.chat-dialog .chat-thread { gap: 4px; padding: 14px 16px 10px; background-color: var(--chat-wall); background-image: radial-gradient(var(--chat-dot) 1.2px, transparent 1.3px), linear-gradient(180deg, rgba(108,99,255,.05), transparent 40%); background-size: 22px 22px, 100% 100%; }
.chat-dialog .chat-day { position: -webkit-sticky; position: sticky; top: 2px; z-index: 1; font-size: 11.5px; font-weight: 600; letter-spacing: .02em; opacity: 1; color: var(--muted); padding: 4px 12px; margin: 10px 0 6px; background: var(--chat-top); box-shadow: var(--chat-shadow); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.chat-dialog .bubble { font-size: 15px; line-height: 1.42; padding: 8px 12px 6px; border-radius: 20px; box-shadow: var(--chat-shadow); }
.chat-dialog .bubble.out { background: var(--bubble-out); background-color: var(--bubble-out-solid); }
.chat-dialog .bubble.tail.out::after { background: var(--bubble-out-solid); }
.chat-dialog .bubble.big-emoji, .chat-dialog .bubble.big-emoji.out { background: none; box-shadow: none; }
.chat-dialog .bubble.grp { margin-top: -1px; }
.chat-dialog .bubble.in.grp { border-start-start-radius: 7px; }
.chat-dialog .bubble.out.grp { border-start-end-radius: 7px; }
.chat-dialog .bubble.in.more-next { border-end-start-radius: 7px; }
.chat-dialog .bubble.out.more-next { border-end-end-radius: 7px; }
.chat-dialog .bubble:not(.grp) { margin-top: 6px; }
.chat-dialog .bubble .chat-meta { font-size: 10.5px; letter-spacing: .01em; opacity: .62; }
.chat-dialog .bubble.out .chat-meta { opacity: .8; }
.chat-dialog .bubble.big-emoji .chat-meta { opacity: 1; }
.chat-dialog .bubble .chat-foot { margin-top: 2px; }
.chat-dialog .bubble .chat-link-card { border-radius: 12px; }
.chat-dialog .bubble.out .chat-link-card { background: rgba(255,255,255,.14); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }
.chat-dialog .bubble.in .chat-link-card { background: rgba(127,127,127,.1); box-shadow: inset 0 0 0 1px var(--chat-line); }
.chat-dialog .chat-typing { box-shadow: var(--chat-shadow); }
.chat-dialog .chat-compose { gap: 6px; align-items: flex-end; padding: 10px 12px calc(10px + env(safe-area-inset-bottom)); background: var(--chat-top); border-top: 1px solid var(--chat-line); }
.chat-dialog .chat-compose .icon-btn:not(.round) { width: 40px; height: 40px; background: transparent; box-shadow: none; color: var(--muted); }
.chat-dialog .chat-compose .icon-btn:not(.round):hover, .chat-dialog .chat-compose .icon-btn[aria-expanded="true"] { background: var(--accent-soft, rgba(108,99,255,.14)); color: var(--accent); }
.chat-dialog .chat-compose textarea { min-height: 42px; padding: 10px 16px; border: 1px solid transparent; border-radius: 22px; background: var(--chat-field); box-shadow: none; font-size: 15px; line-height: 1.35; transition: border-color .15s, background .15s, box-shadow .15s; }
.chat-dialog .chat-compose textarea::placeholder { color: var(--muted); opacity: .85; }
.chat-dialog .chat-compose textarea:focus { outline: none; border-color: var(--accent); background: var(--chat-top); box-shadow: 0 0 0 3px var(--accent-soft, rgba(108,99,255,.14)); }
.chat-dialog .chat-compose .round { width: 42px; height: 42px; background: linear-gradient(135deg, #7d70f6, #5248e8); color: #fff; box-shadow: 0 4px 12px rgba(82,72,232,.35); transition: transform .12s, box-shadow .15s; }
.chat-dialog .chat-compose .round:hover { transform: translateY(-1px); box-shadow: 0 6px 16px rgba(82,72,232,.42); }
.chat-dialog .chat-compose .round:active { transform: scale(.94); }
.chat-dialog .shrink-toggle { align-items: center; padding: 6px 14px 0; background: var(--chat-top); font-size: 11.5px; color: var(--muted); opacity: 1; }
.chat-dialog .shrink-toggle > span { margin-inline-end: 6px; }
.chat-dialog .shrink-toggle button { padding: 2px 10px; border-radius: 999px; font-size: 11.5px; font-weight: 600; color: var(--muted); }
.chat-dialog .shrink-toggle button[aria-pressed="true"] { text-decoration: none; background: var(--accent-soft, rgba(108,99,255,.14)); color: var(--accent); }
.chat-dialog .shrink-toggle + .chat-replying:not([hidden]), .chat-dialog .chat-replying { margin: 0; padding: 8px 12px; border-radius: 0; border-inline-start-width: 4px; background: var(--chat-top); }
.chat-dialog .chat-note { margin: 0; padding: 8px 14px; font-size: 12.5px; color: var(--muted); opacity: 1; background: var(--chat-top); border-top: 1px solid var(--chat-line); }
.chat-dialog .chat-emoji, .chat-dialog .chat-replies { background: var(--chat-top); border-top: 1px solid var(--chat-line); }
.chat-dialog .chat-menu, .chat-dialog .chat-head-menu { border-radius: 14px; background: var(--chat-top); -webkit-backdrop-filter: saturate(160%) blur(18px); backdrop-filter: saturate(160%) blur(18px); box-shadow: 0 12px 40px rgba(15,20,45,.25), 0 0 0 1px var(--chat-line); }
.chat-dialog .chat-head-menu { top: 62px; max-height: calc(100% - 80px); overflow-y: auto; }
.chat-dialog .chat-head-menu .menu-item, .chat-dialog .chat-menu .menu-item { font-size: 14px; padding: 9px 12px; }
.chat-dialog .chat-head-menu .menu-item svg { width: 19px; height: 19px; stroke-width: 1.8; color: var(--muted); }
.chat-dialog .chat-head-menu .menu-item.danger svg { color: inherit; }
.chat-dialog .chat-jump { background: var(--chat-top); color: var(--accent); box-shadow: 0 4px 14px rgba(15,20,45,.2), 0 0 0 1px var(--chat-line); }
.chat-dialog .chat-pin, .chat-dialog .chat-vanish { margin: 0; border-radius: 0; border: 0; border-bottom: 1px solid var(--chat-line); background: var(--chat-top); }
.chat-dialog .chat-search { background: var(--chat-top); border-bottom: 1px solid var(--chat-line); }
.chat-dialog .chat-search input { background: var(--chat-field); border-color: transparent; }
@media (prefers-reduced-motion: reduce) { .chat-dialog .chat-compose .round { transition: none; } }
/* iPhone fit (2027-01-01): the message box is 16px on phones, or Safari zooms the page in when it gets the focus
   (the row then ran off the right edge and the page slid under the finger); the box may shrink so every button
   stays on screen; with the keyboard open the chat is sized to the part of the screen above it (fitChatToKeyboard) */
.chat-compose textarea { min-width: 0; }
.chat-compose .icon-btn:not(.round) { min-width: 0; }
@media (pointer: coarse) { .chat-dialog input:not([type=checkbox]):not([type=radio]):not([type=range]), .chat-dialog textarea, .chat-dialog select, .chat-dialog .chat-compose textarea { font-size: 16px; } }
@media (max-width: 380px) { .chat-dialog .chat-compose { gap: 2px; padding-left: 8px; padding-right: 8px; } .chat-dialog .chat-compose .icon-btn:not(.round) { width: 36px; } }
@media (max-width: 640px) { .chat-dialog.kb-fit { height: var(--kb-h); max-height: var(--kb-h); top: var(--kb-top); bottom: auto; margin-top: 0; margin-bottom: 0; } }
`;
  let styled = false;
  const addStyle = () => {
    if (styled) return;
    styled = true;
    const el = document.createElement('style');
    el.textContent = STYLE;
    document.head.appendChild(el);
  };
  // Keyboard open on a phone (iPhone Safari keeps 100dvh the full screen height, so the chat went under the
  // keyboard, the head scrolled out of sight and the page moved when touched): every open chat window (1:1 and
  // room group chats) gets the height and top of the visible part of the screen
  const fitChatToKeyboard = () => {
    const vv = window.visualViewport;
    if (!vv) return;
    for (const d of document.querySelectorAll('dialog.chat-dialog[open]')) {
      const kb = innerWidth <= 640 && vv.height < innerHeight - 80;
      const th = d.querySelector('.chat-thread');
      const atEnd = th && th.scrollHeight - th.scrollTop - th.clientHeight < 60;
      d.classList.toggle('kb-fit', kb);
      if (kb) {
        d.style.setProperty('--kb-h', Math.round(vv.height) + 'px');
        d.style.setProperty('--kb-top', Math.round(vv.offsetTop) + 'px');
      }
      if (atEnd) th.scrollTop = th.scrollHeight;
    }
  };
  if (window.visualViewport) {
    visualViewport.addEventListener('resize', fitChatToKeyboard);
    visualViewport.addEventListener('scroll', fitChatToKeyboard);
    document.addEventListener('focusin', () => setTimeout(fitChatToKeyboard, 60));
    document.addEventListener('focusout', () => setTimeout(fitChatToKeyboard, 300));
  }
  const REACTS = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
  const EMOJI = ['😀', '😂', '🥹', '😊', '😍', '🥰', '😘', '😉', '😎', '🤩', '🤔', '🙄', '😴', '😅', '😭', '😢', '😡', '🥳', '😮', '🤯',
    '👍', '👎', '👏', '🙏', '🙌', '💪', '👋', '🤝', '✌️', '👌', '❤️', '🧡', '💛', '💚', '💙', '💜', '💔', '🔥', '✨', '⭐',
    '🎉', '🎂', '🎁', '☕', '🍕', '⚽', '🎵', '📷', '📎', '📁', '💻', '📱', '✅', '❌', '⚠️', '💯', '👀', '🌙', '☀️', '🌹'];
  // A message that is only one to three emoji shows big, without a bubble (null where the browser lacks \p{…})
  const BIG_EMOJI = (() => { try { return new RegExp('^(?:\\p{Extended_Pictographic}(?:\\uFE0F|\\p{Emoji_Modifier}|\\u200D\\p{Extended_Pictographic}\\uFE0F?)*\\s*){1,3}$', 'u'); } catch { return null; } })();
  const ICON = { image: '🖼️', video: '🎬', audio: '🎵', pdf: '📄', text: '📝', '': '📎' };
  const dayOf = (at) => new Date(at).toDateString();
  const dayLabel = (at) => {
    const d = new Date(at), now = new Date();
    if (d.toDateString() === now.toDateString()) return t('Today');
    if (d.toDateString() === new Date(now - 864e5).toDateString()) return t('Yesterday');
    return d.toLocaleDateString(document.documentElement.lang || [], { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const timeOf = (at) => new Date(at).toLocaleTimeString(document.documentElement.lang || [], { hour: '2-digit', minute: '2-digit' });
  const results = () => ({ ok: '✓', declined: t('Declined'), failed: t('Not finished'), cancelled: t('Cancelled') });

  let current = null; // { who, dlg, urls, observer }
  const NOTIF_OFFER_KEY = 'omnibeam-chat-notif-offer';
  const offerAnswered = () => { try { localStorage.setItem(NOTIF_OFFER_KEY, '1'); } catch {} $('.chat-notif', current.dlg).hidden = true; };
  // Clear chat: asks first (in a small window); then the messages and file entries with this device go from this
  // device (Undo for 6 s). "Also delete it on {name}" asks the other device to delete its copy of this chat too: it
  // asks its owner there first (see askClearChat in app.js). A paired device that is offline gets the question when it
  // next opens OmniBeam while this page is open.
  function clear() {
    const name = $('#chat-title').textContent || current.who.name;
    const who = current.who;
    let dlg = document.getElementById('dlg-chat-clear');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-clear';
      dlg.setAttribute('aria-labelledby', 'chat-clear-title');
      dlg.innerHTML = '<h3 id="chat-clear-title"></h3><p class="muted"></p><label class="chat-clear-both"><input type="checkbox"> <span></span></label>'
        + '<div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn danger" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    const peer = peerOf(who);
    const pairing = pairingOf(who);
    $('h3', dlg).textContent = t('Clear chat');
    $('p', dlg).textContent = t('Clear this chat? Messages and file entries with {name} are removed from this device only.', { name });
    const both = $('.chat-clear-both', dlg);
    const box = $('input', both);
    both.hidden = !peer && !pairing;
    box.checked = false;
    $('span', both).textContent = t('Also delete it on {name} (asks there first)', { name });
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=yes]', dlg).textContent = t('Clear chat');
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      dlg.close();
      if (act !== 'yes') return;
      const askThere = !both.hidden && box.checked;
      clearChat(who);
      if (askThere) askOtherToClear(peer || pairing);
    };
    dlg.showModal();
    $('[data-act=no]', dlg).focus();
  }
  // Pinned notes: { thread key: { text, at } } on this device
  const PINS_KEY = 'omnibeam-pins';
  const pins = () => { try { return JSON.parse(localStorage.getItem(PINS_KEY)) || {}; } catch { return {}; } };
  const pinOf = (who) => pins()[chatKey(who)] || null;
  function setPin(who, text) {
    const all = pins();
    const key = chatKey(who);
    text = String(text || '').trim().slice(0, 2000);
    if (text) all[key] = { text, at: Date.now() };
    else delete all[key];
    try { localStorage.setItem(PINS_KEY, JSON.stringify(all)); } catch { toast(t('Could not save')); }
    if (text) wsSend({ type: 'stat', kind: 'pin' });
  }
  function pinNow(text) {
    const had = pinOf(current.who);
    setPin(current.who, text);
    toast(had ? t('Pinned note replaced') : t('Pinned at the top of this chat'));
    render(true);
  }
  function editPin() {
    const had = pinOf(current.who);
    const text = prompt(t('A note pinned at the top of this chat, on this device only (a Wi-Fi password, an address…):'), had ? had.text : '');
    if (text === null) return;
    if (!text.trim()) { if (had) { setPin(current.who, ''); toast(t('Note unpinned')); render(true); } return; }
    setPin(current.who, text);
    toast(t('Pinned at the top of this chat'));
    render(true);
  }
  function paintPin() {
    const box = $('.chat-pin', current.dlg);
    const pin = pinOf(current.who);
    box.hidden = !pin;
    if (!pin) return;
    $('.pin-text', box).textContent = pin.text;
  }
  function dialog() {
    let dlg = document.getElementById('dlg-chat');
    if (dlg) return dlg;
    dlg = document.createElement('dialog');
    dlg.id = 'dlg-chat';
    dlg.className = 'chat-dialog';
    dlg.setAttribute('aria-labelledby', 'chat-title');
    dlg.innerHTML = `
      <div class="chat-head">
        <div class="avatar" aria-hidden="true"></div>
        <div class="chat-who"><b id="chat-title"></b><small class="chat-state"></small></div>
        <button type="button" class="icon-btn" data-act="call-voice" title="${escapeHtml(t('Voice call'))}" aria-label="${escapeHtml(t('Voice call'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2z"/></svg></button>
        <button type="button" class="icon-btn" data-act="call-video" title="${escapeHtml(t('Video call'))}" aria-label="${escapeHtml(t('Video call'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m23 7-7 5 7 5zM1 5h15v14H1z"/></svg></button>
        <button type="button" class="icon-btn" data-act="search" aria-expanded="false" title="${escapeHtml(t('Search in chat'))}" aria-label="${escapeHtml(t('Search in chat'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg></button>
        <button type="button" class="icon-btn" data-act="head-more" aria-haspopup="menu" aria-expanded="false" title="${escapeHtml(t('More'))}" aria-label="${escapeHtml(t('More'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="12" cy="19" r="1.2"/></svg></button>
        <button type="button" class="icon-btn" data-act="close" title="${escapeHtml(t('Close'))}" aria-label="${escapeHtml(t('Close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </div>
      <div class="chat-head-menu" hidden role="menu" aria-label="${escapeHtml(t('More'))}">
        <button type="button" class="menu-item" role="menuitem" data-act="media"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg><span>${escapeHtml(t('Media, files and links'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="loc"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>${escapeHtml(t('Share location'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="contact"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2.5"/><path d="M5 17c.6-2 2.1-3 4-3s3.4 1 4 3M15 9h3M15 13h3"/></svg><span>${escapeHtml(t('Send a contact'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="event"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18M8 14h2M14 14h2M8 18h2"/></svg><span>${escapeHtml(t('Send an event'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="game"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="7" width="20" height="11" rx="5.5"/><path d="M7 10.5v4M5 12.5h4M15.5 11.5h.01M18 13.5h.01"/></svg><span>${escapeHtml(t('Play a game'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="poll"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg><span>${escapeHtml(t('Create a poll'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="once"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M10 8h2v8"/></svg><span>${escapeHtml(t('View-once photo'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="walkie"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="6" width="10" height="16" rx="2"/><path d="M10 6V2M10 11h4M10 14h4"/></svg><span>${escapeHtml(t('Walkie-talkie'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="stars"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3.1 6.3 6.9 1-5 4.9 1.2 6.8L12 17.8 5.8 21l1.2-6.8-5-4.9 6.9-1z"/></svg><span>${escapeHtml(t('Starred messages'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="later"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg><span>${escapeHtml(t('Send later'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="vanish"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4a2 2 0 0 0 .6-1.4V2"/></svg><span>${escapeHtml(t('Disappearing messages'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 3h20v14H2zM8 21h8M12 17v4"/></svg><span>${escapeHtml(t('Share my screen'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="ring"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0"/></svg><span>${escapeHtml(t('Ring this device'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="pin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 17v5M9 3h6l-1 6 4 4H6l4-4z"/></svg><span>${escapeHtml(t('Pin a note'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="sound" aria-pressed="true"></button>
        <button type="button" class="menu-item" role="menuitem" data-act="mute"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.7 21a2 2 0 0 1-3.4 0M18.6 13A17 17 0 0 1 18 8M6.3 6.3A6 6 0 0 0 6 8c0 7-3 9-3 9h14M18 8a6 6 0 0 0-9.3-5M1 1l22 22"/></svg><span></span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="archive" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/></svg><span></span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="unread"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-12.6 7.3L3 21l2.2-5.4A8.4 8.4 0 1 1 21 11.5z"/><circle cx="18" cy="5" r="3" fill="currentColor"/></svg><span>${escapeHtml(t('Mark as unread'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="nick" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg><span>${escapeHtml(t('Nickname'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="vm-text" aria-pressed="false" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM5 10a7 7 0 0 0 14 0M4 21h7M4 17h4"/></svg><span></span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="lock"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="11" width="16" height="11" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg><span></span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="lock-hide" aria-pressed="false" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.9 17.9A10 10 0 0 1 12 20C5 20 1 12 1 12a18 18 0 0 1 5.1-5.9M9.9 4.2A9 9 0 0 1 12 4c7 0 11 8 11 8a18 18 0 0 1-2.2 3.2M1 1l22 22"/></svg><span></span></button>
        <button type="button" class="menu-item" role="menuitem" data-act="export"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg><span>${escapeHtml(t('Export chat'))}</span></button>
        <button type="button" class="menu-item danger" role="menuitem" data-act="clear"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/></svg><span>${escapeHtml(t('Clear chat'))}</span></button>
      </div>
      <div class="chat-search" hidden role="search">
        <input type="search" maxlength="100" aria-label="${escapeHtml(t('Search in chat'))}" placeholder="${escapeHtml(t('Search in chat'))}">
        <span class="n" aria-live="polite"></span>
        <button type="button" class="icon-btn" data-act="hit-prev" title="${escapeHtml(t('Previous'))}" aria-label="${escapeHtml(t('Previous'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m18 15-6-6-6 6"/></svg></button>
        <button type="button" class="icon-btn" data-act="hit-next" title="${escapeHtml(t('Next'))}" aria-label="${escapeHtml(t('Next'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
        <button type="button" class="icon-btn" data-act="search-x" title="${escapeHtml(t('Close search'))}" aria-label="${escapeHtml(t('Close search'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </div>
      <div class="chat-media" hidden role="region" aria-label="${escapeHtml(t('Media, files and links'))}">
        <div class="cm-head"><b>${escapeHtml(t('Media, files and links'))}</b><button type="button" class="icon-btn" data-act="media-x" title="${escapeHtml(t('Close'))}" aria-label="${escapeHtml(t('Close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
        <div class="cm-tabs" role="tablist"><button type="button" role="tab" data-tab="media" aria-selected="true">${escapeHtml(t('Media'))}</button><button type="button" role="tab" data-tab="files" aria-selected="false">${escapeHtml(t('Files'))}</button><button type="button" role="tab" data-tab="links" aria-selected="false">${escapeHtml(t('Links'))}</button></div>
        <div class="cm-body" role="tabpanel"></div>
      </div>
      <div class="chat-stars" hidden role="region" aria-label="${escapeHtml(t('Starred messages'))}">
        <div class="cm-head"><b>${escapeHtml(t('Starred messages'))}</b><button type="button" class="icon-btn" data-act="stars-x" title="${escapeHtml(t('Close'))}" aria-label="${escapeHtml(t('Close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
        <div class="cm-body"></div>
      </div>
      <div class="chat-pin" hidden><span class="pin-ico" aria-hidden="true">📌</span><div class="pin-text" title="${escapeHtml(t('Pinned note'))}"></div><div class="pin-acts"><button type="button" class="link-btn" data-act="pin-copy">${escapeHtml(t('Copy'))}</button><button type="button" class="link-btn" data-act="pin-edit">${escapeHtml(t('Edit'))}</button><button type="button" class="link-btn" data-act="unpin">${escapeHtml(t('Unpin'))}</button></div></div>
      <button type="button" class="chat-vanish" data-act="vanish" hidden><span aria-hidden="true">⏳</span><span class="v-text"></span></button>
      <div class="chat-thread" role="log" aria-live="polite" tabindex="0"></div>
      <p class="chat-note" hidden></p>
      <div class="chat-notif" hidden><span>${escapeHtml(t('Get a notification when a message arrives and this chat is not on screen?'))}</span><button type="button" class="btn ghost small" data-act="notif-no">${escapeHtml(t('Not now'))}</button><button type="button" class="btn small" data-act="notif-yes">${escapeHtml(t('Turn on notifications'))}</button></div>
      <div class="shrink-toggle" role="group" aria-label="${escapeHtml(t('Photos'))}">
        <span>${escapeHtml(t('Photos'))}</span>
        <button type="button" data-shrink="off" aria-pressed="true">${escapeHtml(t('Original'))}</button>
        <button type="button" data-shrink="photos" aria-pressed="false">${escapeHtml(t('Smaller'))}</button>
      </div>
      <div class="chat-replying" hidden><div><b></b><span></span></div><button type="button" class="icon-btn" data-act="reply-x" title="${escapeHtml(t('Cancel reply'))}" aria-label="${escapeHtml(t('Cancel reply'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button></div>
      <div class="chat-emoji" hidden role="group" aria-label="${escapeHtml(t('Emoji'))}">${EMOJI.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join('')}</div>
      <div class="chat-walkie" hidden>
        <button type="button" class="wt-talk" aria-label="${escapeHtml(t('Hold to talk'))}" title="${escapeHtml(t('Hold to talk'))}">🎙️</button>
        <div class="wt-text"><b>${escapeHtml(t('Walkie-talkie'))}</b><small role="status"></small></div>
        <button type="button" class="icon-btn" data-act="walkie-x" title="${escapeHtml(t('Close'))}" aria-label="${escapeHtml(t('Close'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </div>
      <div class="chat-replies" hidden role="region" aria-label="${escapeHtml(t('Saved replies'))}"></div>
      <div class="chat-compose">
        <button type="button" class="icon-btn" data-act="emoji" aria-expanded="false" title="${escapeHtml(t('Emoji'))}" aria-label="${escapeHtml(t('Emoji'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/></svg></button>
        <textarea rows="1" maxlength="20000" aria-label="${escapeHtml(t('Message'))}" placeholder="${escapeHtml(t('Message'))}"></textarea>
        <button type="button" class="icon-btn" data-act="replies" aria-expanded="false" title="${escapeHtml(t('Saved replies'))}" aria-label="${escapeHtml(t('Saved replies'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 3 14h9l-1 8 10-12h-9z"/></svg></button>
        <button type="button" class="icon-btn" data-act="attach" title="${escapeHtml(t('Send files'))}" aria-label="${escapeHtml(t('Send files'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg></button>
        <button type="button" class="icon-btn" data-act="voice" hidden title="${escapeHtml(t('Record a voice message'))}" aria-label="${escapeHtml(t('Record a voice message'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v4M8 23h8"/></svg></button>
        <button type="button" class="icon-btn round" data-act="send" title="${escapeHtml(t('Send'))}" aria-label="${escapeHtml(t('Send'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M22 2 11 13M22 2l-7 20-4-9-9-4z"/></svg></button>
      </div>
      <div class="chat-menu" hidden role="menu" aria-label="${escapeHtml(t('Message options'))}">
        <div class="react-row" role="group" aria-label="${escapeHtml(t('Reactions'))}">${REACTS.map((e) => `<button type="button" data-react="${e}" aria-pressed="false" aria-label="${e}">${e}</button>`).join('')}</div>
        <button type="button" class="menu-item" role="menuitem" data-menu="reply"><span aria-hidden="true">↩️</span><span>${escapeHtml(t('Reply'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="edit"><span aria-hidden="true">✏️</span><span>${escapeHtml(t('Edit'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="forward"><span aria-hidden="true">↪️</span><span>${escapeHtml(t('Forward'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="translate"><span aria-hidden="true">🌐</span><span>${escapeHtml(t('Translate'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="copy"><span aria-hidden="true">📋</span><span>${escapeHtml(t('Copy'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="pin"><span aria-hidden="true">📌</span><span>${escapeHtml(t('Pin'))}</span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="star"><span aria-hidden="true">⭐</span><span></span></button>
        <button type="button" class="menu-item" role="menuitem" data-menu="remind"><span aria-hidden="true">⏰</span><span></span></button>
        <button type="button" class="menu-item danger" role="menuitem" data-menu="unsend"><span aria-hidden="true">🚫</span><span>${escapeHtml(t('Delete for everyone'))}</span></button>
        <button type="button" class="menu-item danger" role="menuitem" data-menu="delete"><span aria-hidden="true">🗑️</span><span>${escapeHtml(t('Delete for me'))}</span></button>
      </div>`;
    document.body.appendChild(dlg);
    return dlg;
  }
  // The device of this thread if it's here now (a paired one is recognised by its pairing, others by name)
  function peerOf(who) {
    const here = [...peers.values()];
    return here.find((p) => who.pair && p.pairSecret?.startsWith(who.pair))
      || (who.peer && peers.get(who.peer.info.id) === who.peer ? who.peer : null)
      || (!who.pair ? here.find((p) => p.info.name === who.name) : null) || null;
  }
  const pairingOf = (who) => (who.pair ? loadPaired().find((p) => p.secret.startsWith(who.pair)) : null);

  // A picture of a received photo, read from storage when it scrolls into view
  function lazyThumb(img, load) {
    const show = async () => {
      const blob = await load();
      if (!blob || !current) return;
      const url = URL.createObjectURL(blob);
      current.urls.push(url);
      img.src = url;
    };
    if (!current.observer) {
      current.observer = new IntersectionObserver((entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          current.observer.unobserve(e.target);
          e.target.loadThumb?.();
        }
      }, { root: $('.chat-thread', current.dlg), rootMargin: '200px' });
    }
    img.loadThumb = show;
    current.observer.observe(img);
  }
  // A photo fills its bubble; the time goes on the photo (see render)
  function photoBox(el, img) {
    const box = document.createElement('div');
    box.className = 'chat-photo';
    box.appendChild(img);
    el.appendChild(box);
    el.classList.add('photo');
  }
  function fileBubble(entry) {
    const el = document.createElement('div');
    if (entry.dir === 'in') {
      const f = entry.item;
      const load = () => History.blobOf(f).then((blob) => {
        if (blob) return blob;
        toast(t('This file is no longer available'));
        History.remove(f);
        return null;
      });
      const kind = previewKind(f);
      if (kind === 'image') {
        const img = document.createElement('img');
        img.className = 'chat-thumb';
        img.alt = f.name;
        img.loading = 'lazy';
        img.onclick = () => media('preview')(f, load).catch(() => {});
        photoBox(el, img);
        lazyThumb(img, () => History.blobOf(f));
      }
      const row = document.createElement('div');
      row.className = 'chat-file';
      row.innerHTML = `<span class="chat-icon" aria-hidden="true">${ICON[kind] || ICON['']}</span><span><span class="chat-name"></span><small></small></span>`;
      $('.chat-name', row).textContent = f.name.split('/').pop();
      $('small', row).textContent = formatSize(f.size);
      el.appendChild(row);
      const acts = document.createElement('div');
      acts.className = 'chat-acts';
      if (kind) acts.appendChild(previewButton(f, load));
      acts.appendChild(saveButton(f, load));
      el.appendChild(acts);
    } else {
      const e = entry.item;
      const files = e.files || [];
      const kept = sentFiles.get(e.id); // the files themselves, while this page stays open
      const first = kept && kept.length === 1 && previewKind(kept[0]) === 'image' ? kept[0] : null;
      if (first) {
        const img = document.createElement('img');
        img.className = 'chat-thumb';
        img.alt = first.name;
        const url = URL.createObjectURL(first);
        current.urls.push(url);
        img.src = url;
        photoBox(el, img);
      }
      const row = document.createElement('div');
      row.className = 'chat-file';
      const name = files.length === 1 && e.n === 1 ? files[0].name.split('/').pop()
        : t('{n} files', { n: e.n || files.length }) + ': ' + files.slice(0, 3).map((x) => x.name.split('/').pop()).join(', ') + ((e.n || 0) > 3 ? '…' : '');
      row.innerHTML = `<span class="chat-icon" aria-hidden="true">${ICON[files.length === 1 ? previewKind(files[0]) : ''] || ICON['']}</span><span><span class="chat-name"></span><small></small></span>`;
      $('.chat-name', row).textContent = name;
      $('small', row).textContent = formatSize(e.bytes || 0);
      el.appendChild(row);
      if (e.result && e.result !== 'ok') {
        const acts = document.createElement('div');
        acts.className = 'chat-acts';
        const again = document.createElement('button');
        again.type = 'button';
        again.className = 'btn small';
        again.textContent = t('Send again');
        again.onclick = () => resend(e);
        acts.appendChild(again);
        el.appendChild(acts);
      }
    }
    return el;
  }
  // The quote of the message a reply answers; tapping it shows that message
  function quoteEl(re) {
    const q = document.createElement('button');
    q.type = 'button';
    q.className = 'chat-quote';
    q.innerHTML = '<b></b><span></span>';
    $('b', q).textContent = re.mine ? t('You') : ($('#chat-title').textContent || current.who.name);
    $('span', q).textContent = re.text;
    q.onclick = (e) => {
      e.stopPropagation();
      const to = [...$('.chat-thread', current.dlg).querySelectorAll('.bubble[data-mid]')].find((b) => b.dataset.mid === re.id);
      if (!to) return;
      to.scrollIntoView({ block: 'center', behavior: 'smooth' });
      to.classList.remove('flash');
      void to.offsetWidth;
      to.classList.add('flash');
    };
    return q;
  }
  // A small card for the first link of a message: the site's letter, name and address (nothing is fetched)
  function linkCard(url) {
    let u;
    try { u = new URL(url); } catch { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.host.replace(/^www\./, '');
    const a = document.createElement('a');
    a.className = 'chat-link-card';
    a.href = u.href;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.innerHTML = '<span class="lc-ico" aria-hidden="true"></span><span class="lc-txt"><b></b><small></small></span>';
    const ico = $('.lc-ico', a);
    ico.textContent = host[0] || '🔗';
    ico.style.background = colorFor(host);
    $('b', a).textContent = host;
    $('small', a).textContent = linkLabel(u.href);
    return a;
  }
  // ---- Share location (2026-11-28) ----
  // The message: "📍 <label>" and an OpenStreetMap link to the place (with &live=<id> for a live one). A live share
  // then sends {t:'loc', id, lat, lon, acc, until} when the place changes (at most every 10 s), and {t:'loc', id,
  // stop: 1} when it ends; both sides keep the newest place in LiveLoc (app.js), and the card shows it.
  const LOC_RE = /^📍 ([^\n]{1,120})\nhttps:\/\/www\.openstreetmap\.org\/\?mlat=(-?\d{1,2}\.\d{1,7})&mlon=(-?\d{1,3}\.\d{1,7})(?:&live=([0-9a-f]{8,16}))?(?:#\S*)?$/;
  const LIVE_TIMES = [15, 60, 480]; // minutes
  const liveShares = new Map(); // id -> { who, until, watch, timer, last }
  const fix5 = (x) => Number(x).toFixed(5);
  const locText = (lat, lon, label, live) => `📍 ${label}\nhttps://www.openstreetmap.org/?mlat=${fix5(lat)}&mlon=${fix5(lon)}${live ? `&live=${live}` : ''}#map=16/${fix5(lat)}/${fix5(lon)}`;
  const mapsUrl = (lat, lon) => (isIOS ? `https://maps.apple.com/?ll=${lat},${lon}&q=${lat},${lon}` : `https://www.google.com/maps/search/?api=1&query=${lat},${lon}`);
  // A small map: OpenStreetMap pictures (256 px squares, zoom 15) placed so the place is in the middle, and a pin
  function mapBox(lat, lon, live) {
    const Z = 15;
    const n = 2 ** Z;
    const x = ((lon + 180) / 360) * n * 256;
    const r = (lat * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n * 256;
    const box = document.createElement('div');
    box.className = 'loc-map';
    for (let tx = Math.floor((x - 160) / 256); tx <= Math.floor((x + 160) / 256); tx++) {
      for (let ty = Math.floor((y - 80) / 256); ty <= Math.floor((y + 80) / 256); ty++) {
        if (ty < 0 || ty >= n) continue;
        const img = document.createElement('img');
        img.alt = '';
        img.decoding = 'async';
        img.src = `https://tile.openstreetmap.org/${Z}/${((tx % n) + n) % n}/${ty}.png`;
        img.style.left = `calc(50% + ${Math.round(tx * 256 - x)}px)`;
        img.style.top = `calc(50% + ${Math.round(ty * 256 - y)}px)`;
        img.onerror = () => img.remove();
        box.appendChild(img);
      }
    }
    box.insertAdjacentHTML('beforeend', `<span class="loc-pin${live ? ' live' : ''}" aria-hidden="true"></span><span class="loc-attr">© OpenStreetMap</span>`);
    return box;
  }
  function locCard(el, entry, m) {
    const live = m[4] || '';
    const st = live ? LiveLoc.get(live) : null;
    const lat = st && Number.isFinite(st.lat) ? st.lat : Number(m[2]);
    const lon = st && Number.isFinite(st.lon) ? st.lon : Number(m[3]);
    const on = !!st && !st.end && Date.now() < (st.until || 0);
    const map = mapBox(lat, lon, on);
    map.setAttribute('role', 'img');
    map.setAttribute('aria-label', t('Open in Maps'));
    map.onclick = () => window.open(mapsUrl(lat, lon), '_blank', 'noopener');
    el.appendChild(map);
    const info = document.createElement('div');
    info.className = 'loc-info';
    info.innerHTML = '<b></b><small></small>';
    $('b', info).textContent = '📍 ' + (on ? t('Live location until {time}', { time: timeOf(st.until) }) : live && st ? t('Live location ended') : m[1]);
    $('small', info).textContent = st && st.at ? t('Updated {time}', { time: timeOf(st.at) }) + (st.acc ? ` · ±${Math.round(st.acc)} m` : '')
      : `${fix5(lat)}, ${fix5(lon)}`;
    el.appendChild(info);
    const acts = document.createElement('div');
    acts.className = 'chat-acts';
    const open = document.createElement('a');
    open.className = 'btn small';
    open.href = mapsUrl(lat, lon);
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.textContent = t('Open in Maps');
    acts.appendChild(open);
    if (on && liveShares.has(live)) {
      const stop = document.createElement('button');
      stop.type = 'button';
      stop.className = 'btn ghost small loc-stop';
      stop.textContent = t('Stop sharing');
      stop.onclick = (e) => { e.stopPropagation(); stopLive(live); };
      acts.appendChild(stop);
    }
    el.appendChild(acts);
  }
  const here = () => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 30000 }));
  // ---- Games (games.js, 2026-12-27) ----
  let gamesReady = null;
  const loadGames = () => { gamesReady ||= loadScript('/games.js?v=1'); gamesReady.catch(() => { gamesReady = null; }); return gamesReady; };
  // ---- Polls and Export chat (chatplus.js) ----
  async function vote(id, v) {
    const peer = current && peerOf(current.who);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: $('#chat-title').textContent }));
    try {
      await peer.connect();
      peer.sendJson({ t: 'vote', id, v });
    } catch { return toast(t('{name} is not answering right now.', { name: peer.info.name })); }
    Polls.set(id, 'me', v);
    render(true);
  }
  function exportChat() {
    const name = $('#chat-title').textContent || current.who.name;
    const items = chatItems(current.who).map((x) => {
      const it = x.item;
      const base = { at: x.at, mine: x.dir === 'out', from: x.dir === 'in' ? it.from || name : '' };
      if (x.kind === 'text') {
        const loc = LOC_RE.exec(it.text);
        return { ...base, text: it.voice ? it.text + (it.voice.tx ? `: “${it.voice.tx}”` : '') : loc ? `📍 ${loc[1]} (${loc[2]}, ${loc[3]})` : it.text };
      }
      if (x.dir === 'in') return { ...base, file: { name: it.name.split('/').pop(), size: it.size, image: previewKind(it) === 'image', load: () => History.blobOf(it) } };
      const fs = it.files || [];
      return { ...base, file: { name: fs.length === 1 ? fs[0].name.split('/').pop() : t('{n} files', { n: it.n || fs.length }) + ': ' + fs.slice(0, 5).map((f) => f.name.split('/').pop()).join(', '), size: it.bytes || 0, image: false } };
    });
    window.ChatPlus.exportChat(t('Chat with {name}', { name }), items);
  }
  // A message for this chat's device: now if it is here, else when it opens OmniBeam (paired devices)
  function sendLine(who, text) {
    const peer = peerOf(who);
    if (peer) return peer.sendText(text);
    const pairing = pairingOf(who);
    if (!pairing) return;
    const w = waiting.get(pairing.secret);
    sendWhenOnline(pairing, w ? w.files : [], w?.text ? w.text + '\n\n' + text : text);
    toast(t('The message goes as soon as {name} opens OmniBeam.', { name: pairing.name }));
  }
  function stopLive(id, tell = true) {
    const s = liveShares.get(id);
    if (!s) return;
    liveShares.delete(id);
    if (s.watch != null) navigator.geolocation.clearWatch(s.watch);
    clearTimeout(s.timer);
    LiveLoc.set(id, { end: 1 });
    if (tell) chatTell(peerOf(s.who), { t: 'loc', id, stop: 1 });
    if (current) render(true);
  }
  async function shareLocation(who, minutes) {
    toast(t('Finding your location…'));
    let pos;
    try { pos = await here(); } catch {
      return toast(t('Could not get your location. Allow location for omnibeam.site and try again.'), 6000);
    }
    const { latitude: lat, longitude: lon, accuracy: acc } = pos.coords;
    if (!minutes) return sendLine(who, locText(lat, lon, t('My location')));
    const peer = peerOf(who);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: who.name }));
    const id = randomHex(8);
    const until = Date.now() + minutes * 60000;
    LiveLoc.set(id, { lat, lon, acc, at: Date.now(), until, mine: 1 });
    const s = { who, until, watch: null, timer: 0, last: { lat, lon, at: Date.now() } };
    liveShares.set(id, s);
    await peer.sendText(locText(lat, lon, t('Live location until {time}', { time: timeOf(until) }), id));
    const tell = (p) => chatTell(peerOf(who), { t: 'loc', id, lat: Number(fix5(p.lat)), lon: Number(fix5(p.lon)), acc: Math.round(p.acc || 0), until });
    tell({ lat, lon, acc });
    s.watch = navigator.geolocation.watchPosition((p) => {
      if (!liveShares.has(id)) return;
      const c = p.coords;
      const moved = Math.hypot((c.latitude - s.last.lat) * 111000, (c.longitude - s.last.lon) * 111000 * Math.cos((c.latitude * Math.PI) / 180));
      if (Date.now() - s.last.at < 10000 || (moved < 15 && Date.now() - s.last.at < 60000)) return;
      s.last = { lat: c.latitude, lon: c.longitude, at: Date.now() };
      LiveLoc.set(id, { lat: c.latitude, lon: c.longitude, acc: c.accuracy, at: Date.now() });
      tell({ lat: c.latitude, lon: c.longitude, acc: c.accuracy });
      if (current && current.who === who) render(true);
    }, () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
    s.timer = setTimeout(() => stopLive(id), until - Date.now());
  }
  function pickLocation() {
    const who = current.who;
    const name = $('#chat-title').textContent || who.name;
    let dlg = document.getElementById('dlg-chat-loc');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-loc';
      dlg.setAttribute('aria-labelledby', 'chat-loc-title');
      dlg.innerHTML = '<h3 id="chat-loc-title"></h3><p class="muted"></p><div class="chat-pick-list"></div><p class="muted small loc-note"></p><div class="row"><button type="button" class="btn ghost" data-act="no"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Share location');
    $('p', dlg).textContent = t('Your location goes straight to {name}, encrypted. The map pictures come from OpenStreetMap.', { name });
    $('.loc-note', dlg).textContent = t('Live location stops when you close OmniBeam on this device.');
    $('[data-act=no]', dlg).textContent = t('Cancel');
    const list = $('.chat-pick-list', dlg);
    list.innerHTML = '';
    const live = !!peerOf(who);
    const choices = [[t('Send my location now'), 0], ...(live ? LIVE_TIMES.map((m) => [m === 15 ? t('Share live location for 15 minutes') : m === 60 ? t('Share live location for 1 hour') : t('Share live location for 8 hours'), m]) : [])];
    for (const [label, minutes] of choices) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = (minutes ? '🔴 ' : '📍 ') + label;
      b.onclick = () => { dlg.close(); shareLocation(who, minutes); };
      list.appendChild(b);
    }
    $('.loc-note', dlg).hidden = !live;
    dlg.onclick = (e) => { if (e.target.closest('[data-act=no]')) dlg.close(); };
    dlg.showModal();
  }

  // ---- Send a contact (2026-11-28) ----
  // The message: "👤 <name>" then lines "📞 <phone>", "✉️ <email>", "🏢 <company>". contactOf reads it back.
  const VC = { tel: '📞 ', email: '✉️ ', org: '🏢 ' };
  function contactOf(text) {
    if (!text.startsWith('👤 ') || text.length > 600) return null;
    const lines = text.split('\n');
    const c = { name: lines[0].slice(3).trim(), tel: [], email: [], org: '' };
    if (!c.name) return null;
    for (const l of lines.slice(1)) {
      if (l.startsWith(VC.tel)) c.tel.push(l.slice(VC.tel.length).trim());
      else if (l.startsWith(VC.email) || l.startsWith('✉ ')) c.email.push(l.slice(l.indexOf(' ') + 1).trim());
      else if (l.startsWith(VC.org)) c.org = l.slice(VC.org.length).trim();
      else return null;
    }
    return c.tel.length || c.email.length ? c : null;
  }
  const contactText = (c) => ['👤 ' + c.name, ...c.tel.map((x) => VC.tel + x), ...c.email.map((x) => VC.email + x), ...(c.org ? [VC.org + c.org] : [])].join('\n');
  const vEsc = (x) => String(x).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  function vcardOf(c) {
    const parts = c.name.split(/\s+/);
    const last = parts.length > 1 ? parts.pop() : '';
    return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${vEsc(c.name)}`, `N:${vEsc(last)};${vEsc(parts.join(' '))};;;`,
      ...c.tel.map((x) => `TEL;TYPE=CELL:${vEsc(x)}`), ...c.email.map((x) => `EMAIL:${vEsc(x)}`), ...(c.org ? [`ORG:${vEsc(c.org)}`] : []), 'END:VCARD', ''].join('\r\n');
  }
  // Save contact: on Android the contacts app's "new contact" screen, filled in; elsewhere (iPhone, computers) a
  // .vcf file, which the iPhone shows as a contact card to add and computers open in their contacts app
  function saveContact(c, file) {
    if (!file && /Android/i.test(navigator.userAgent)) {
      const q = (k, v) => (v ? `S.${k}=${encodeURIComponent(v)};` : '');
      location.href = `intent:#Intent;action=android.intent.action.INSERT;type=vnd.android.cursor.dir/raw_contact;${q('name', c.name)}${q('phone', c.tel[0])}${q('secondary_phone', c.tel[1])}${q('email', c.email[0])}${q('company', c.org)}end`;
      return;
    }
    const blob = new Blob([vcardOf(c)], { type: 'text/vcard' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${c.name.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'contact'}.vcf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function contactCard(el, c) {
    const head = document.createElement('div');
    head.className = 'vc-head';
    head.innerHTML = '<span class="vc-av" aria-hidden="true"></span><div class="vc-info"><b></b><small></small></div>';
    $('.vc-av', head).textContent = (c.name.trim()[0] || '👤').toUpperCase();
    $('.vc-av', head).style.background = colorFor(c.name);
    $('b', head).textContent = c.name;
    $('small', head).textContent = c.org || t('Contact');
    el.appendChild(head);
    const info = document.createElement('div');
    info.className = 'vc-info';
    for (const x of c.tel) info.insertAdjacentHTML('beforeend', `<small>📞 <a href="tel:${escapeHtml(x.replace(/[^\d+*#]/g, ''))}">${escapeHtml(x)}</a></small>`);
    for (const x of c.email) info.insertAdjacentHTML('beforeend', `<small>✉️ <a href="mailto:${escapeHtml(x)}">${escapeHtml(x)}</a></small>`);
    el.appendChild(info);
    const acts = document.createElement('div');
    acts.className = 'chat-acts';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn small';
    save.textContent = t('Save contact');
    save.onclick = (e) => { e.stopPropagation(); saveContact(c); };
    acts.appendChild(save);
    if (/Android/i.test(navigator.userAgent)) {
      const file = document.createElement('button');
      file.type = 'button';
      file.className = 'link-btn';
      file.textContent = t('Save as file (.vcf)');
      file.onclick = (e) => { e.stopPropagation(); saveContact(c, true); };
      acts.appendChild(file);
    }
    el.appendChild(acts);
  }
  // Send a contact: typed in, chosen from the phone's contacts (Chrome on Android, one or many), or uploaded as a
  // file (2026-12-25): a .vcf from any phone's Contacts app (iPhone: Share contact > Save to Files), or a CSV from
  // Google Contacts or Outlook. Many contacts: tick the ones to send; up to 10 to a device that is here go as
  // contact cards, more (or to an offline device) as one .vcf file it can open in its contacts app.
  const VC_CARDS = 10;
  function pickContact() {
    const who = current.who;
    let dlg = document.getElementById('dlg-chat-contact');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-contact';
      dlg.className = 'chat-contact-dlg';
      dlg.setAttribute('aria-labelledby', 'chat-contact-title');
      dlg.innerHTML = '<h3 id="chat-contact-title"></h3>'
        + '<div class="vc-src"><button type="button" class="btn ghost small" data-act="pick" hidden></button><button type="button" class="btn ghost small" data-act="file"></button></div>'
        + '<p class="vc-hint"></p>'
        + '<div class="vc-form"><label for="vc-name"></label><input id="vc-name" maxlength="80" autocomplete="off">'
        + '<label for="vc-tel"></label><input id="vc-tel" type="tel" maxlength="40" autocomplete="off">'
        + '<label for="vc-email"></label><input id="vc-email" type="email" maxlength="120" autocomplete="off" autocapitalize="none">'
        + '<label for="vc-org"></label><input id="vc-org" maxlength="80" autocomplete="off"></div>'
        + '<div class="vc-pick" hidden><div class="vc-bar"><input type="search" class="vc-find" maxlength="60"><label class="vc-all"><input type="checkbox"> <span></span></label></div>'
        + '<p class="vc-count" aria-live="polite"></p><ul class="vc-list"></ul><button type="button" class="link-btn" data-act="typed"></button></div>'
        + '<div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Send a contact');
    $('[for=vc-name]', dlg).textContent = t('Name');
    $('[for=vc-tel]', dlg).textContent = t('Phone');
    $('[for=vc-email]', dlg).textContent = t('Email');
    $('[for=vc-org]', dlg).textContent = t('Company');
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=file]', dlg).textContent = t('Upload a contact file');
    $('.vc-hint', dlg).textContent = t('Or type one in. Contact files: .vcf from any phone\'s Contacts app (iPhone: Share contact, Save to Files) or CSV from Google Contacts or Outlook.');
    $('.vc-find', dlg).placeholder = t('Search contacts');
    $('.vc-find', dlg).setAttribute('aria-label', t('Search contacts'));
    $('.vc-all span', dlg).textContent = t('Select all');
    $('[data-act=typed]', dlg).textContent = t('Type one in instead');
    for (const i of $('.vc-form', dlg).querySelectorAll('input')) i.value = '';
    // The list of contacts from a file or the phone (each with .on = ticked)
    let list = null;
    const form = $('.vc-form', dlg), pickBox = $('.vc-pick', dlg), yes = $('[data-act=yes]', dlg);
    const chosen = () => (list || []).filter((c) => c.on);
    const paintYes = () => {
      const n = chosen().length;
      yes.textContent = !list || n === 1 ? t('Send') : t('Send {n} contacts', { n });
      yes.disabled = !!list && !n;
      if (list) $('.vc-all input', dlg).checked = n === list.length;
      if (list) $('.vc-count', dlg).textContent = t('{n} of {m} chosen', { n, m: list.length });
    };
    const paintList = () => {
      const q = $('.vc-find', dlg).value.trim().toLowerCase();
      const ul = $('.vc-list', dlg);
      ul.replaceChildren();
      for (const c of list) {
        if (q && !(c.name + ' ' + c.tel.join(' ') + ' ' + c.email.join(' ') + ' ' + c.org).toLowerCase().includes(q)) continue;
        const li = document.createElement('li');
        li.innerHTML = '<label><input type="checkbox"><span class="vc-av" aria-hidden="true"></span><span class="vc-tx"><b></b><small></small></span></label>';
        const box = $('input', li);
        box.checked = c.on;
        box.onchange = () => { c.on = box.checked; paintYes(); };
        $('.vc-av', li).textContent = (c.name.trim()[0] || '👤').toUpperCase();
        $('.vc-av', li).style.background = colorFor(c.name);
        $('b', li).textContent = c.name;
        $('small', li).textContent = [c.tel[0], c.email[0], c.org].filter(Boolean).join(' · ');
        ul.appendChild(li);
      }
    };
    const showList = (cards) => {
      list = cards.map((c) => ({ name: clean(c.name).slice(0, 80) || clean(c.email[0] || c.tel[0] || ''), tel: c.tel.map(clean).filter(Boolean).slice(0, 4), email: c.email.map(clean).filter(Boolean).slice(0, 4), org: clean(c.org || '').slice(0, 80), on: cards.length === 1 }))
        .filter((c) => c.name && (c.tel.length || c.email.length));
      if (!list.length) { list = null; return toast(t('No contacts found in this file.')); }
      form.hidden = true;
      $('.vc-hint', dlg).hidden = true;
      pickBox.hidden = false;
      $('.vc-find', dlg).value = '';
      $('.vc-bar', dlg).hidden = list.length < 2;
      paintList();
      paintYes();
    };
    const showForm = () => {
      list = null;
      form.hidden = false;
      $('.vc-hint', dlg).hidden = false;
      pickBox.hidden = true;
      paintYes();
    };
    showForm();
    // The phone's own contacts (Chrome on Android): one fills the boxes in, more go in the list
    const pick = $('[data-act=pick]', dlg);
    pick.textContent = t('Choose from contacts');
    pick.hidden = !(navigator.contacts && typeof navigator.contacts.select === 'function');
    $('.vc-find', dlg).oninput = paintList;
    $('.vc-all input', dlg).onchange = (e) => {
      const q = $('.vc-find', dlg).value.trim().toLowerCase();
      for (const c of list || []) if (!q || (c.name + ' ' + c.tel.join(' ') + ' ' + c.email.join(' ') + ' ' + c.org).toLowerCase().includes(q)) c.on = e.target.checked;
      paintList();
      paintYes();
    };
    dlg.onclick = async (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'no') return dlg.close();
      if (act === 'typed') return showForm();
      if (act === 'pick') {
        try {
          const got = await navigator.contacts.select(['name', 'tel', 'email'], { multiple: true });
          if (!got || !got.length) return;
          if (got.length === 1) {
            const [p] = got;
            showForm();
            $('#vc-name').value = (p.name || [])[0] || '';
            $('#vc-tel').value = (p.tel || [])[0] || '';
            $('#vc-email').value = (p.email || [])[0] || '';
          } else showList(got.map((p) => ({ name: (p.name || [])[0] || '', tel: p.tel || [], email: p.email || [], org: '' })));
        } catch {}
        return;
      }
      if (act === 'file') {
        const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, accept: '.vcf,.vcard,.csv,text/vcard,text/x-vcard,text/csv,text/comma-separated-values' });
        input.style.display = 'none';
        document.body.appendChild(input);
        input.onchange = async () => {
          const files = [...input.files];
          input.remove();
          if (!files.length) return;
          try {
            await window.loadSuper6();
            const cards = await window.Super6.contactsOf(files);
            showList(cards.map((c) => ({ name: c.name, tel: c.phones, email: c.emails, org: c.org })));
          } catch (err) { console.warn('contacts file', err); toast(t('No contacts found in this file.')); }
        };
        input.click();
        return;
      }
      if (act !== 'yes') return;
      if (list) {
        const send = chosen().map(({ name, tel, email, org }) => ({ name, tel, email, org }));
        if (!send.length) return;
        dlg.close();
        return sendContacts(who, send);
      }
      const one = (id) => clean($(id).value);
      const c = { name: one('#vc-name'), tel: one('#vc-tel') ? [one('#vc-tel')] : [], email: one('#vc-email') ? [one('#vc-email')] : [], org: one('#vc-org') };
      if (!c.name || (!c.tel.length && !c.email.length)) { $('#vc-name').focus(); return toast(t('Type a name and a phone or email.')); }
      dlg.close();
      sendLine(who, contactText(c));
    };
    dlg.showModal();
    if (pick.hidden) $('#vc-name').focus();
  }
  const clean = (x) => String(x || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  async function sendContacts(who, cards) {
    if (cards.length === 1) return sendLine(who, contactText(cards[0]));
    if (peerOf(who) && cards.length <= VC_CARDS) {
      for (const c of cards) { sendLine(who, contactText(c)); await new Promise((r) => setTimeout(r, 80)); }
      return;
    }
    const file = new File([cards.map(vcardOf).join('')], `${t('Contacts')} (${cards.length}).vcf`, { type: 'text/vcard' });
    if (current && current.who === who) sendFilesNow([file], true);
  }
  // ---- Starred messages (on this device only): { chat key: [message id, …] } ----
  const STARS_KEY = 'omnibeam-stars';
  const Stars = {
    all() { try { return JSON.parse(localStorage.getItem(STARS_KEY)) || {}; } catch { return {}; } },
    list(who) { const l = this.all()[chatKey(who)]; return Array.isArray(l) ? l : []; },
    has(who, id) { return !!id && this.list(who).includes(id); },
    set(who, id, on) {
      const all = this.all();
      const key = chatKey(who);
      const l = (Array.isArray(all[key]) ? all[key] : []).filter((x) => x !== id);
      if (on) l.push(id);
      if (l.length) all[key] = l.slice(-300); else delete all[key];
      try { localStorage.setItem(STARS_KEY, JSON.stringify(all)); } catch {}
    },
  };
  function starsPanel(show) {
    const box = $('.chat-stars', current.dlg);
    box.hidden = !show;
    if (!show) return;
    const body = $('.cm-body', box);
    body.innerHTML = '';
    const ids = Stars.list(current.who);
    const items = chatItems(current.who).filter((e) => e.kind === 'text' && ids.includes(e.item.id));
    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'st-none';
      p.textContent = t('No starred messages yet. Long-press a message (or right-click it) and choose Star to keep it here.');
      body.appendChild(p);
      return;
    }
    const name = $('#chat-title').textContent;
    for (const e of items.reverse()) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'st-row';
      b.dataset.star = e.item.id;
      b.innerHTML = '<small></small><span></span>';
      $('small', b).textContent = `${e.dir === 'out' ? t('You') : name} · ${dayLabel(e.at)} ${timeOf(e.at)}`;
      $('span', b).textContent = e.item.text;
      body.appendChild(b);
    }
  }
  function jumpTo(mid) {
    starsPanel(false);
    const b = $(`.chat-thread [data-mid="${CSS.escape(mid)}"]`, current.dlg);
    if (!b) return toast(t('That message is no longer in this chat'));
    b.scrollIntoView({ block: 'center', behavior: 'smooth' });
    b.classList.remove('flash');
    void b.offsetWidth;
    b.classList.add('flash');
  }
  // ---- View-once photo ----
  function onceBox(el, entry) {
    const seen = !!entry.item.once.seen;
    const box = document.createElement('div');
    box.className = 'once-box' + (seen ? ' seen' : '');
    box.innerHTML = '<span class="once-ico" aria-hidden="true"></span><span><b></b><small></small></span>';
    $('.once-ico', box).textContent = seen ? '✓' : '1';
    $('b', box).textContent = t('View-once photo');
    if (entry.dir === 'in') {
      $('small', box).textContent = seen ? t('Opened') : t('Tap Open photo to see it. It can be opened one time.');
      if (!seen) {
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'btn small';
        open.textContent = t('Open photo');
        open.onclick = (e) => { e.stopPropagation(); openOnce(entry); };
        box.appendChild(open);
      }
    } else $('small', box).textContent = seen ? t('Opened') : t('Not opened yet');
    el.appendChild(box);
  }
  async function openOnce(entry) {
    const it = entry.item;
    const blob = await VoiceStore.get(it.id, it.once.mime);
    // Opened now: deleted from this device at once (a reload can't show it again)
    Messages.onceSeen(it.id);
    VoiceStore.remove(it.id);
    const peer = peerOf(current?.who);
    if (peer) peer.connect().then(() => peer.sendJson({ t: 'opened', id: it.id })).catch(() => {});
    if (!blob || !current) return toast(t('This photo was already opened'));
    const url = URL.createObjectURL(blob);
    const view = document.createElement('div');
    view.className = 'once-view';
    view.setAttribute('role', 'dialog');
    view.setAttribute('aria-label', t('View-once photo'));
    view.innerHTML = '<img alt=""><p></p><button type="button">✕</button>';
    $('img', view).src = url;
    $('p', view).textContent = t('This photo is deleted when you close it.');
    $('button', view).setAttribute('aria-label', t('Close'));
    const close = () => {
      view.remove();
      URL.revokeObjectURL(url);
      document.removeEventListener('keydown', onKey, true);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    view.oncontextmenu = (e) => e.preventDefault();
    $('button', view).onclick = close;
    document.addEventListener('keydown', onKey, true);
    current.dlg.appendChild(view);
    $('button', view).focus();
  }
  function pickOnce() {
    const peer = peerOf(current.who);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: $('#chat-title').textContent }));
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*' });
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      toast(t('Sending…'));
      try {
        const blob = await onceShrink(f);
        if (peers.get(peer.info.id) !== peer) throw new Error(t('{name} is no longer available', { name: peer.info.name }));
        const id = randomHex(8);
        await peer.sendBlobNote('once', blob, { id });
        Sent.add(peer, { text: onceLabel(), id, once: { mime: blob.type } }, 'ok');
        toast(t('View-once photo sent to {name}', { name: peer.info.name }));
      } catch (err) {
        toast(err?.message ? t(err.message) : t('Something went wrong. Try again.'));
      }
    };
    input.click();
  }
  // At most 2048 px on its longest side, as JPEG (also leaves out the location and camera details)
  async function onceShrink(f) {
    let bmp;
    try { bmp = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch {
      const img = new Image();
      const u = URL.createObjectURL(f);
      try { img.src = u; await img.decode(); bmp = img; } catch { throw new Error(t('This picture could not be opened')); } finally { setTimeout(() => URL.revokeObjectURL(u), 1000); }
    }
    const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, 2048 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w0 * k));
    c.height = Math.max(1, Math.round(h0 * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.7, 0.55]) {
      const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
      if (b && b.size <= 8 * 1024 * 1024) return b;
    }
    throw new Error(t('This picture could not be opened'));
  }
  // ---- Walkie-talkie (walkie.js): hold the button and talk, the other device hears it right away ----
  function showWalkie(show) {
    const bar = $('.chat-walkie', current.dlg);
    bar.hidden = !show;
    if (!show) { window.Walkie?.release(); return; }
    const btn = $('.wt-talk', bar);
    if (!btn.wired) {
      btn.wired = true;
      const down = (e) => {
        if (e.button > 0 || btn.disabled) return;
        e.preventDefault();
        try { btn.setPointerCapture?.(e.pointerId); } catch {}
        const p = current && peerOf(current.who);
        if (p) walkie('press')(p).catch(() => {});
      };
      const up = () => window.Walkie?.release();
      btn.addEventListener('pointerdown', down);
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) btn.addEventListener(ev, up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
      btn.addEventListener('keydown', (e) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); const p = current && peerOf(current.who); if (p) walkie('press')(p).catch(() => {}); } });
      btn.addEventListener('keyup', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); up(); } });
      window.addEventListener('omnibeam-walkie', () => paintWalkie());
    }
    paintWalkie();
    if (!isPhone) btn.focus();
  }
  function paintWalkie() {
    if (!current) return;
    const bar = $('.chat-walkie', current.dlg);
    if (bar.hidden) return;
    const peer = peerOf(current.who);
    const st = (peer && window.Walkie?.state(peer.info.id)) || {};
    const btn = $('.wt-talk', bar);
    btn.classList.toggle('on', !!st.talking);
    btn.disabled = !peer || !!st.hearing;
    const name = $('#chat-title').textContent;
    $('small', bar).textContent = !peer ? t('{name} is not here right now. Open OmniBeam on it to send.', { name })
      : st.hearing ? t('{name} is talking…', { name }) : st.starting ? t('Connecting…') : st.talking ? t('Talking… let go to stop')
      : t('Hold the button and talk. {name} hears you right away.', { name });
  }
  function textBubble(entry) {
    const el = document.createElement('div');
    const text = entry.item.text;
    // Deleted for everyone (2026-12-19)
    if (entry.item.del) {
      const d = document.createElement('div');
      d.className = 'msg-text chat-del';
      d.textContent = '🚫 ' + (entry.dir === 'out' ? t('You deleted this message') : t('This message was deleted'));
      d.style.cssText = 'font-style: italic; opacity: .75';
      el.appendChild(d);
      return el;
    }
    if (entry.item.fwd) {
      const f = document.createElement('span');
      f.className = 'chat-fwd';
      f.textContent = '↪ ' + t('Forwarded');
      el.appendChild(f);
    }
    if (entry.item.re) el.appendChild(quoteEl(entry.item.re));
    // A voice message: its player (voice.js), the sound read from this device's copy
    const vm = entry.item.voice;
    if (vm && window.Voice) {
      el.classList.add('voice');
      el.appendChild(window.Voice.player({ id: entry.item.id, ms: vm.ms, load: () => VoiceStore.get(entry.item.id, vm.mime) }));
      if (vm.tx && window.Voice.textBox) el.appendChild(window.Voice.textBox(vm.tx));
      else if (window.Voice.aiBox) el.appendChild(window.Voice.aiBox(entry.item.id, () => VoiceStore.get(entry.item.id, vm.mime)));
      return el;
    }
    // A game to play together (games.js, 2026-12-27): its board, painted again as the moves come
    if (text.includes('\u2064')) {
      if (window.ChatGames) {
        if (window.ChatGames.card(el, text, { mine: entry.dir === 'out', peer: peerOf(current.who), name: $('#chat-title').textContent, send: (line) => sendLine(current.who, line) })) return el;
      } else loadGames().then(() => render(true), () => {});
    }
    // A poll (Create a poll) or a sticker (chatplus.js)
    const CP = window.ChatPlus;
    const poll = CP && entry.item.id && CP.parsePoll(text);
    if (poll) {
      CP.pollCard(el, poll, { id: entry.item.id, vote: peerOf(current.who) ? (v) => vote(entry.item.id, v) : null });
      return el;
    }
    const stk = CP ? CP.parseSticker(text) : -1;
    if (stk >= 0) { CP.stickerBubble(el, stk); return el; }
    // A place (Share location) or a contact card (Send a contact)
    const loc = LOC_RE.exec(text);
    if (loc) { el.classList.add('loc'); locCard(el, entry, loc); return el; }
    const vc = contactOf(text);
    if (vc) { el.classList.add('vcard'); contactCard(el, vc); return el; }
    const ev = window.ChatMore?.eventOf(text);
    if (ev) { el.classList.add('event'); window.ChatMore.eventCard(el, ev); return el; }
    if (entry.item.once) { el.classList.add('once'); onceBox(el, entry); return el; }
    const p = document.createElement('div');
    p.className = 'msg-text';
    p.innerHTML = typeof fmtText === 'function' ? fmtText(text) : linkify(text);
    el.appendChild(p);
    const tr = entry.item.id && current.trans?.get(entry.item.id);
    if (tr) {
      const box = document.createElement('div');
      box.className = 'msg-trans';
      box.innerHTML = '<small></small><span></span>';
      $('small', box).textContent = '🌐 ' + t('Translated');
      $('span', box).textContent = tr;
      el.appendChild(box);
    }
    if (BIG_EMOJI && text.length <= 40 && BIG_EMOJI.test(text.trim())) el.classList.add('big-emoji');
    const first = (text.match(/https?:\/\/[^\s<]+/) || [])[0];
    const card = first && linkCard(first);
    if (card) el.appendChild(card);
    const link = entry.dir === 'in' && linkOnly(text);
    if (link) {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'btn small chat-link-open';
      open.textContent = t('Open link');
      open.onclick = () => { if (!openLink(link)) toast(t('Your browser blocked the new tab. Tap the link itself instead.')); };
      el.appendChild(open);
    }
    return el;
  }
  function render(keepScroll) {
    if (!current) return;
    const { who, dlg } = current;
    const thread = $('.chat-thread', dlg);
    const atEnd = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60;
    const before = thread.scrollTop;
    History.sync();
    for (const u of current.urls) URL.revokeObjectURL(u);
    current.urls = [];
    current.observer?.disconnect();
    current.observer = null;
    thread.innerHTML = '';
    const items = chatItems(who);
    const peer = peerOf(who);
    const pairing = pairingOf(who);
    // Header: name and picture, online or when it was last seen
    const name = peer ? peer.info.name : pairing?.name || who.name;
    // Nickname (Nicknames in app.js): your own name for this device, on this device only
    const nick = who.pair && typeof Nicknames !== 'undefined' ? Nicknames.get(who.pair) : '';
    $('#chat-title').textContent = nick || name;
    $('#chat-title').title = nick ? name : '';
    const av = $('.chat-head .avatar', dlg);
    av.style.background = colorFor(name);
    av.innerHTML = avatarHtml(peer ? peer.info.avatar : pairing?.avatar, peer ? peer.info.device : pairing?.device || '');
    // "Online now" only while its page answers (see Presence in app.js): a sleeping laptop or a phone with OmniBeam in
    // the background still looks online to the server
    const away = peer && peer.answering === false;
    $('.chat-state', dlg).textContent = away ? t('Not answering (asleep or in the background)') : peer ? t('Online now')
      : lastSeenText(pairing) || t('Offline');
    $('.chat-state', dlg).classList.toggle('away', !!away);
    $('.chat-head', dlg).classList.toggle('online', !!peer && !away);
    // What the box at the bottom can do now
    const canSend = !!peer || !!pairing;
    const note = $('.chat-note', dlg);
    note.hidden = !!peer && !away;
    note.textContent = away ? t('{name} is not answering right now. What you send goes when it is back on screen (keep this page open).', { name })
      : pairing ? t('{name} is offline. What you send now goes as soon as it opens OmniBeam (keep this page open).', { name })
      : t('{name} is not here right now. Open OmniBeam on it to send.', { name });
    for (const el of dlg.querySelectorAll('.chat-compose textarea, .chat-compose button')) el.disabled = !canSend;
    // The speaker: message sound on or off (the same as Settings -> Message sound)
    const sound = $('[data-act=sound]', dlg);
    const soundLabel = msgSound ? t('Mute message sound') : t('Turn message sound on');
    sound.setAttribute('aria-pressed', String(msgSound));
    sound.title = soundLabel;
    sound.setAttribute('aria-label', soundLabel);
    sound.innerHTML = (msgSound
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M11 5 6 9H2v6h4l5 4zM23 9l-6 6M17 9l6 6"/></svg>') + '<span></span>';
    $('span', sound).textContent = soundLabel;
    $('[data-act=clear]', dlg).disabled = !items.length;
    // Ring: the device here now, or a paired one that is offline (it rings when it opens OmniBeam)
    $('[data-act=ring]', dlg).hidden = !peer && !pairing;
    // Calls: with the device here now, in a browser with a microphone (not on a TV)
    const canCall = !!peer && !IS_TV && !!navigator.mediaDevices?.getUserMedia && 'RTCPeerConnection' in window;
    $('[data-act=call-voice]', dlg).hidden = $('[data-act=call-video]', dlg).hidden = !canCall;
    // Share my screen: from a computer, with the device here now
    $('.chat-head-menu [data-act=screen]', dlg).hidden = !peer || isPhone || IS_TV || !navigator.mediaDevices?.getDisplayMedia;
    $('.chat-head-menu [data-act=later]', dlg).hidden = !canSend;
    $('.chat-head-menu [data-act=loc]', dlg).hidden = !canSend || IS_TV || !navigator.geolocation;
    $('.chat-head-menu [data-act=contact]', dlg).hidden = !canSend || IS_TV;
    $('.chat-head-menu [data-act=event]', dlg).hidden = !canSend || IS_TV || !window.ChatMore;
    // Lock chat / Remove chat lock, and Hide it while locked
    const lockKey = chatKey(who), isLocked = ChatLock.isLocked(lockKey);
    // Mute this chat / Unmute, and 🔕 next to its state
    const muted = Mute.on(lockKey);
    $('span', $('.chat-head-menu [data-act=mute]', dlg)).textContent = muted ? t('Unmute ({when})', { when: Mute.label(lockKey) }) : t('Mute this chat');
    if (muted) $('.chat-state', dlg).textContent += ' · 🔕';
    // Archive chat / Unarchive chat (paired devices: their card leaves the list while they are offline)
    const archBtn = $('.chat-head-menu [data-act=archive]', dlg);
    archBtn.hidden = !who.pair || IS_TV || typeof Archive === 'undefined';
    if (!archBtn.hidden) $('span', archBtn).textContent = Archive.has(who.pair) ? t('Unarchive chat') : t('Archive chat');
    $('.chat-head-menu [data-act=unread]', dlg).hidden = typeof Unread === 'undefined';
    $('.chat-head-menu [data-act=nick]', dlg).hidden = !who.pair || IS_TV || typeof Nicknames === 'undefined';
    const lockBtn = $('.chat-head-menu [data-act=lock]', dlg);
    lockBtn.hidden = IS_TV;
    $('span', lockBtn).textContent = isLocked ? t('Remove chat lock') : t('Lock chat');
    const hideBtn = $('.chat-head-menu [data-act=lock-hide]', dlg);
    hideBtn.hidden = !isLocked || IS_TV;
    hideBtn.setAttribute('aria-pressed', String(ChatLock.isHidden(lockKey)));
    $('span', hideBtn).textContent = ChatLock.isHidden(lockKey) ? t('Hidden: no pop-ups for new messages') : t('Hide new messages too');
    $('.chat-head-menu [data-act=poll]', dlg).hidden = !peer || IS_TV || !window.ChatPlus;
    $('.chat-head-menu [data-act=game]', dlg).hidden = !peer || IS_TV;
    $('.chat-head-menu [data-act=export]', dlg).hidden = !items.length || !window.ChatPlus;
    $('.chat-head-menu [data-act=once]', dlg).hidden = !peer || IS_TV;
    $('.chat-head-menu [data-act=walkie]', dlg).hidden = !peer || !peer.pairSecret || IS_TV || !navigator.mediaDevices?.getUserMedia || !('RTCPeerConnection' in window);
    if (!peer && !$('.chat-walkie', dlg).hidden) showWalkie(false);
    paintWalkie();
    const vmText = $('.chat-head-menu [data-act=vm-text]', dlg);
    vmText.hidden = !canSend || IS_TV || !window.Voice?.canText?.();
    if (!vmText.hidden) {
      const on = window.Voice.textOn();
      vmText.setAttribute('aria-pressed', String(on));
      $('span', vmText).textContent = on ? t('Voice messages with text: on') : t('Voice messages with text: off');
    }
    $('.chat-head-menu [data-act=vanish]', dlg).hidden = !canSend && !Vanish.of(who);
    // Disappearing messages: a line under the head while the timer is on
    const vanish = Vanish.of(who);
    const vbar = $('.chat-vanish', dlg);
    vbar.hidden = !vanish;
    if (vanish) $('.v-text', vbar).textContent = t('Messages in this chat disappear after {time}', { time: Vanish.label(vanish) });
    paintPin();
    // Notifications were never allowed or refused: offer them here once (not when the page opens)
    let offered = true;
    try { offered = !!localStorage.getItem(NOTIF_OFFER_KEY); } catch {}
    $('.chat-notif', dlg).hidden = offered || !('Notification' in window) || Notification.permission !== 'default';
    if (!items.length) {
      const empty = document.createElement('p');
      empty.className = 'chat-empty';
      empty.textContent = t('Nothing sent or received with {name} in the last {time} yet. Messages and files appear here.', { name, time: keepText() });
      thread.appendChild(empty);
    }
    let day = '';
    const res = results();
    const near = (x, y) => x && y && x.dir === y.dir && dayOf(x.at) === dayOf(y.at) && Math.abs(y.at - x.at) < 120000;
    items.forEach((entry, i) => {
      if (dayOf(entry.at) !== day) {
        day = dayOf(entry.at);
        const sep = document.createElement('div');
        sep.className = 'chat-day';
        sep.textContent = dayLabel(entry.at);
        thread.appendChild(sep);
      }
      const b = entry.kind === 'text' ? textBubble(entry) : fileBubble(entry);
      b.classList.add('bubble', entry.dir, entry.kind);
      // Close together from the same side: one group, the tail on its last bubble
      if (near(items[i - 1], entry)) b.classList.add('grp');
      if (near(entry, items[i + 1])) b.classList.add('more-next');
      else b.classList.add('tail');
      const it = entry.item;
      const mid = entry.kind === 'text' ? it.id : null;
      if (mid) b.dataset.mid = mid;
      b.chatEntry = entry;
      if (entry.dir === 'out' && it.result) b.classList.add(it.result);
      const meta = document.createElement('div');
      meta.className = 'chat-meta';
      meta.textContent = timeOf(entry.at);
      // Changed after it was sent (Edit): "edited" before the time, on both devices
      const rem = mid && Reminders.of(mid);
      if (rem) {
        const r = document.createElement('span');
        r.className = 'msg-remind';
        r.textContent = '⏰';
        r.title = t('Reminder set for {time}', { time: new Date(rem.at).toLocaleString(document.documentElement.lang || [], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) });
        r.setAttribute('aria-label', r.title);
        r.setAttribute('role', 'img');
        meta.prepend(r);
      }
      if (mid && Stars.has(current.who, mid)) {
        const st = document.createElement('span');
        st.className = 'msg-star';
        st.textContent = '★';
        st.title = t('Starred');
        st.setAttribute('aria-label', t('Starred'));
        st.setAttribute('role', 'img');
        meta.prepend(st);
      }
      if (entry.kind === 'text' && it.ed) {
        const ed = document.createElement('span');
        ed.className = 'msg-ed';
        ed.textContent = t('edited') + ' · ';
        meta.prepend(ed);
      }
      if (entry.dir === 'out' && it.result) {
        if (it.result === 'ok') {
          // ✓ sent, ✓✓ arrived, blue ✓✓ read (files: ✓✓ once they arrived whole)
          const st = entry.kind === 'file' ? 'd' : it.st || 's';
          const tick = document.createElement('span');
          tick.className = 'tick ' + st;
          tick.textContent = st === 's' ? '✓' : '✓✓';
          const label = t(st === 'r' ? 'Read' : st === 'd' ? 'Delivered' : 'Sent');
          tick.title = label;
          tick.setAttribute('aria-label', label);
          tick.setAttribute('role', 'img');
          meta.appendChild(tick);
        } else meta.textContent += ' · ' + (res[it.result] || '');
      }
      // Why it didn't finish (e.g. "Connection lost…", "Could not save the file"), so it can be put right
      if (entry.dir === 'out' && it.result === 'failed' && it.why) {
        const why = document.createElement('p');
        why.className = 'chat-why';
        why.textContent = it.why;
        b.appendChild(why);
      }
      const foot = document.createElement('div');
      foot.className = 'chat-foot';
      const acts = entry.kind === 'text' ? b.querySelector(':scope > .chat-acts') : null;
      if (acts) foot.appendChild(acts);
      const photo = b.querySelector('.chat-photo');
      if (photo) { meta.classList.add('on-photo'); photo.appendChild(meta); }
      else foot.appendChild(meta);
      if (foot.firstChild) b.appendChild(foot);
      // The reactions under it (this device's and the other's)
      const r = mid && Reactions.of(mid);
      if (r && (r.me || r.them)) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = 'chat-react';
        const both = r.me && r.them && r.me === r.them;
        pill.innerHTML = both ? '<span></span><span class="n">2</span>' : '<span></span>';
        pill.firstChild.textContent = both ? r.me : [r.them, r.me].filter(Boolean).join('');
        pill.setAttribute('aria-label', t('Reactions') + ': ' + [r.them, r.me].filter(Boolean).join(' '));
        pill.onclick = (e) => { e.stopPropagation(); openMenu(b); };
        b.appendChild(pill);
        b.classList.add('has-react');
      }
      // The small arrow that opens the message menu (on hover; long-press and right-click open it too)
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'bubble-more';
      more.textContent = '⌄';
      more.title = t('Message options');
      more.setAttribute('aria-label', t('Message options'));
      more.setAttribute('aria-haspopup', 'menu');
      more.onclick = (e) => { e.stopPropagation(); openMenu(b); };
      b.appendChild(more);
      thread.appendChild(b);
    });
    // Send later: what waits for its time, at the end
    for (const l of Later.of(who)) thread.appendChild(laterBubble(l));
    // Search: the matching words marked, the current one in view
    if (current.q) markHits(thread);
    // A transfer from this device waiting for an answer stays at the end of the thread
    if (current.ask) thread.appendChild(current.ask.el);
    if (current.xfer) thread.appendChild(current.xfer);
    // "typing…": three moving dots at the end
    if (current.typingUntil > Date.now()) {
      const dots = document.createElement('div');
      dots.className = 'chat-typing';
      dots.setAttribute('aria-label', t('typing…'));
      dots.innerHTML = '<i></i><i></i><i></i>';
      thread.appendChild(dots);
    }
    // ↓ New messages: what arrived while scrolled up
    const inCount = items.filter((x) => x.dir === 'in').length;
    if (!keepScroll || atEnd) current.newCount = 0;
    else if (inCount > (current.inCount || 0)) current.newCount = (current.newCount || 0) + inCount - (current.inCount || 0);
    current.inCount = inCount;
    const jump = document.createElement('button');
    jump.type = 'button';
    jump.className = 'chat-jump';
    jump.dataset.act = 'jump';
    jump.setAttribute('aria-label', t('Go to the latest message'));
    thread.appendChild(jump);
    if (current.q && current.hits?.length) showHit(false);
    else if (!keepScroll || atEnd) thread.scrollTop = thread.scrollHeight;
    else thread.scrollTop = before;
    paintJump();
    paintTyping();
    // Read: tell the device these messages were seen (blue ticks there), once, while this chat is on screen
    if (peer && document.visibilityState === 'visible' && dlg.open && (peer.direct || peer.relayed)) {
      const ids = items.filter((x) => x.kind === 'text' && x.dir === 'in' && x.item.id && !x.item.loc && !x.item.rd).map((x) => x.item.id);
      // Read ticks off (Settings > Privacy): kept as read here, nothing told
      if (ids.length && (Privacy.noRead || chatTell(peer, { t: 'seen', ids }))) Messages.markSeen(ids);
    }
    markChatRead(who);
    updateShrinkUi();
  }
  // ---- ↓ New messages, "typing…" ----
  function paintJump() {
    const thread = $('.chat-thread', current.dlg);
    const jump = $('.chat-jump', thread);
    if (!jump) return;
    const far = thread.scrollHeight - thread.scrollTop - thread.clientHeight > 300;
    const n = current.newCount || 0;
    if (!far && thread.scrollHeight - thread.scrollTop - thread.clientHeight < 60) current.newCount = 0;
    jump.hidden = !(far || (current.newCount || 0) > 0);
    jump.textContent = '↓' + (n ? ' ' + t('{n} new messages', { n }) : '');
  }
  function paintTyping() {
    const el = $('.chat-state', current.dlg);
    if (current.typingUntil > Date.now()) {
      el.textContent = t('typing…');
      el.classList.add('typing');
    } else el.classList.remove('typing');
  }
  // The other device is typing (on), or stopped / sent it: shown for 6 s after its last keystroke
  function typing(peer, on) {
    if (!current || peerOf(current.who) !== peer) return;
    const was = current.typingUntil > Date.now();
    current.typingUntil = on ? Date.now() + 6000 : 0;
    clearTimeout(current.typingTimer);
    if (on) current.typingTimer = setTimeout(() => { if (current) render(true); }, 6100);
    if (was !== on) render(true);
  }
  // This device is typing: told at most every 3 s, and when the box is emptied
  function tellTyping(on) {
    const peer = peerOf(current.who);
    if (!peer) return;
    const now = Date.now();
    if (on && now - (current.toldTyping || 0) < 3000) return;
    if (!on && !current.toldTyping) return;
    current.toldTyping = on ? now : 0;
    chatTell(peer, { t: 'typing', on });
  }
  // ---- The round button: the paper clip while the box is empty, Send once there is text ----
  function paintSend() {
    const dlg = current.dlg;
    const has = !!$('.chat-compose textarea', dlg).value.trim();
    const send = $('[data-act=send]', dlg);
    const attach = $('[data-act=attach]', dlg);
    send.hidden = !has;
    attach.classList.toggle('round', !has);
    // The microphone while the box is empty (voice messages, voice.js)
    const mic = $('[data-act=voice]', dlg);
    if (mic) mic.hidden = has || !window.Voice?.can() || IS_TV;
  }
  // A voice message to the device of this chat: now if it is here, else (a paired one that is offline) as a voice
  // note file that goes as soon as it opens OmniBeam
  function sendVoice(blob, ms, tx) {
    if (!current) return;
    const peer = peerOf(current.who);
    if (peer) return peer.sendVoice(blob, ms, tx ? { tx } : {});
    const pairing = pairingOf(current.who);
    if (!pairing) return;
    const ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}`;
    sendWhenOnline(pairing, [new File([blob], `${t('Voice note')} ${stamp}.${ext}`, { type: blob.type, lastModified: Date.now() })]);
    toast(t('{n} file(s) waiting to send', { n: 1 }));
  }
  // ---- Reply ----
  function replyTo(entry) {
    const it = entry.item;
    if (entry.kind !== 'text' || !it.id) return;
    current.reply = { id: it.id, text: it.text.slice(0, 160), mine: entry.dir === 'out' };
    const bar = $('.chat-replying', current.dlg);
    bar.hidden = false;
    $('b', bar).textContent = current.reply.mine ? t('You') : t('Replying to {name}', { name: $('#chat-title').textContent });
    $('span', bar).textContent = current.reply.text;
    const ta = $('.chat-compose textarea', current.dlg);
    ta.focus();
  }
  function cancelReply() {
    current.reply = null;
    const bar = $('.chat-replying', current.dlg);
    bar.hidden = true;
    bar.classList.remove('editing');
    // Stopped editing a message: its old words leave the box
    if (current.editing) {
      current.editing = null;
      const ta = $('.chat-compose textarea', current.dlg);
      ta.value = '';
      ta.style.height = '';
      paintSend();
    }
  }
  // ---- Edit a sent message (2026-11-29): the new words replace the old ones on both devices, marked "edited" ----
  // Only a plain message this device sent, that arrived, within EDIT_MS, while the other device is here (older
  // versions of OmniBeam ignore {t:'edit'} and keep the old words)
  const EDIT_MS = 24 * 3600 * 1000;
  function canEdit(entry) {
    const it = entry.item;
    if (entry.dir !== 'out' || entry.kind !== 'text' || !it.id || it.voice || it.result !== 'ok' || !current || !peerOf(current.who)) return false;
    if (Date.now() - entry.at > EDIT_MS) return false;
    const text = String(it.text || '');
    const CP = window.ChatPlus;
    if (!text.trim() || LOC_RE.test(text) || contactOf(text) || window.ChatMore?.eventOf(text) || (CP && (CP.parsePoll(text) || CP.parseSticker(text) >= 0))) return false;
    return true;
  }
  function startEdit(entry) {
    if (!canEdit(entry)) return;
    cancelReply();
    current.editing = { id: entry.item.id, old: entry.item.text };
    const bar = $('.chat-replying', current.dlg);
    bar.hidden = false;
    bar.classList.add('editing');
    $('b', bar).textContent = '✏️ ' + t('Edit message');
    $('span', bar).textContent = entry.item.text.slice(0, 160);
    const ta = $('.chat-compose textarea', current.dlg);
    ta.value = entry.item.text;
    ta.oninput?.();
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }
  // ↑ in an empty box: edit the last message this device sent (like messenger apps on a computer)
  function editLast() {
    const items = chatItems(current.who);
    for (let i = items.length - 1; i >= 0; i--) {
      const e = items[i];
      if (e.dir === 'out' && e.kind === 'text') { if (canEdit(e)) { startEdit(e); return true; } return false; }
    }
    return false;
  }
  async function saveEdit(text) {
    const ed = current.editing;
    const peer = peerOf(current.who);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: $('#chat-title').textContent }));
    if (text !== ed.old) {
      Sent.edit(ed.id, text);
      try { await peer.connect(); peer.sendJson({ t: 'edit', id: ed.id, text }); } catch {}
    }
    cancelReply();
  }
  // ---- The message menu: reactions, Reply, Copy, Pin, Delete for me ----
  function openMenu(b) {
    const entry = b.chatEntry;
    if (!entry || !current) return;
    const menu = $('.chat-menu', current.dlg);
    current.menuFor = entry;
    const isText = entry.kind === 'text';
    const mid = isText ? entry.item.id : null;
    const r = (mid && Reactions.of(mid)) || {};
    const row = $('.react-row', menu);
    row.hidden = !mid;
    for (const btn of row.children) btn.setAttribute('aria-pressed', String(r.me === btn.dataset.react));
    $('[data-menu=reply]', menu).hidden = !mid;
    $('[data-menu=edit]', menu).hidden = !canEdit(entry);
    const voice = !!entry.item.voice; // a voice message: react, reply and delete only
    $('[data-menu=copy]', menu).hidden = !isText || voice;
    $('[data-menu=forward]', menu).hidden = voice || (isText ? !it_text(entry) : !(entry.dir === 'in' || sentFiles.has(entry.item.id) || entry.item.kept));
    const tr = $('[data-menu=translate]', menu);
    tr.hidden = voice || !(isText && entry.dir === 'in' && mid && self.Translator);
    $('span:last-child', tr).textContent = current.trans?.has(mid) ? t('Show original') : t('Translate');
    $('[data-menu=pin]', menu).hidden = !isText || voice;
    const star = $('[data-menu=star]', menu);
    star.hidden = !mid || !!entry.item.loc;
    $('span:last-child', star).textContent = mid && Stars.has(current.who, mid) ? t('Unstar') : t('Star');
    const remind = $('[data-menu=remind]', menu);
    remind.hidden = !mid || voice || !window.ChatMore;
    $('span:last-child', remind).textContent = Reminders.of(mid) ? t('Change reminder') : t('Remind me');
    if (entry.item.once) for (const k of ['copy', 'forward', 'pin', 'edit']) $(`[data-menu=${k}]`, menu).hidden = true;
    // Delete for everyone (2026-12-19): a message sent from here in the last two days, while that device is here
    $('[data-menu=unsend]', menu).hidden = !(entry.dir === 'out' && isText && mid && !entry.item.del && entry.item.result === 'ok' && peerOf(current.who) && Date.now() - entry.at < 2 * 864e5);
    if (entry.item.del) for (const k of ['reply', 'edit', 'copy', 'forward', 'translate', 'pin', 'star', 'remind']) $(`[data-menu=${k}]`, menu).hidden = true;
    menu.hidden = false;
    // Next to the bubble, inside the screen
    const box = b.getBoundingClientRect();
    const w = menu.offsetWidth, h = menu.offsetHeight;
    const vw = window.innerWidth, vh = window.innerHeight;
    let top = box.bottom + 6;
    if (top + h > vh - 8) top = Math.max(8, box.top - h - 6);
    let left = entry.dir === 'out' ? box.right - w : box.left;
    left = Math.min(Math.max(8, left), vw - w - 8);
    menu.style.top = top + 'px';
    menu.style.left = left + 'px';
    current.menuBubble = b;
    b.style.transform = 'scale(1.02)';
    (row.hidden ? $('.menu-item:not([hidden])', menu) : row.firstElementChild).focus({ preventScroll: true });
  }
  const it_text = (entry) => !!String(entry.item.text || '').trim();
  function closeMenu() {
    if (!current) return false;
    const menu = $('.chat-menu', current.dlg);
    if (menu.hidden) return false;
    menu.hidden = true;
    if (current.menuBubble) current.menuBubble.style.transform = '';
    current.menuBubble = null;
    return true;
  }
  async function react(entry, emoji) {
    const mid = entry.item.id;
    const was = (Reactions.of(mid) || {}).me;
    const e = was === emoji ? '' : emoji; // the same one again takes it away
    Reactions.set(mid, 'me', e);
    if (entry.item.loc) return; // from an older version: kept here only
    const peer = peerOf(current.who);
    if (!peer) return;
    try { await peer.connect(); peer.sendJson({ t: 'react', id: mid, e }); } catch {}
  }
  function menuAction(act) {
    const entry = current.menuFor;
    closeMenu();
    if (!entry) return;
    const it = entry.item;
    if (act === 'reply') replyTo(entry);
    else if (act === 'edit') startEdit(entry);
    else if (act === 'copy') navigator.clipboard.writeText(it.text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy')));
    else if (act === 'pin') pinNow(it.text);
    else if (act === 'remind') {
      const key = chatKey(current.who), mid = it.id;
      const text = String(it.text || '') || t('Message');
      window.ChatMore.pickRemind(Reminders.of(mid)?.at || 0, (at) => {
        if (!at) { Reminders.remove(mid); toast(t('Reminder cancelled')); }
        else {
          Reminders.add(key, mid, text, at);
          toast(t('I\'ll remind you {when}', { when: new Date(at).toLocaleString(document.documentElement.lang || [], { weekday: 'short', hour: '2-digit', minute: '2-digit' }) }), 4000);
        }
        if (current) render(true);
      });
    }
    else if (act === 'star') {
      const on = !Stars.has(current.who, it.id);
      Stars.set(current.who, it.id, on);
      toast(on ? t('Starred') : t('Star taken off'));
      render(true);
    }
    else if (act === 'unsend') {
      const p = peerOf(current.who);
      if (p) loadScript('/super10.js?v=3').then(() => self.Super10.unsend(p, it.id), () => toast(t('Connection lost')));
    }
    else if (act === 'forward') forward(entry);
    else if (act === 'translate') translate(entry);
    else if (act === 'delete') {
      if (entry.dir === 'in' && entry.kind === 'text') Messages.remove(it);
      else if (entry.dir === 'in') History.remove(it);
      else Sent.remove(it.id);
      toast(t('Deleted from this device'));
    }
  }
  // ---- The ⋮ menu of the head ----
  function headMenu(show) {
    const menu = $('.chat-head-menu', current.dlg);
    const btn = $('[data-act=head-more]', current.dlg);
    if (show === undefined) show = menu.hidden;
    if (!show && menu.hidden) return false;
    menu.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    if (show) $('.menu-item:not([hidden]):not(:disabled)', menu)?.focus({ preventScroll: true });
    return true;
  }
  // ---- Search in the chat: matching words marked, ↑ ↓ go from one to the next ----
  const reEscape = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function markHits(thread) {
    const re = new RegExp(reEscape(current.q), 'gi');
    current.hits = [];
    for (const b of thread.querySelectorAll('.bubble')) {
      let hit = false;
      for (const box of b.querySelectorAll('.msg-text, .chat-name, .msg-trans span')) {
        const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
        const nodes = [];
        for (let n; (n = walker.nextNode());) nodes.push(n);
        for (const n of nodes) {
          const text = n.textContent;
          re.lastIndex = 0;
          if (!re.test(text)) continue;
          hit = true;
          const frag = document.createDocumentFragment();
          let last = 0;
          text.replace(re, (m, at) => {
            frag.append(text.slice(last, at));
            const mark = document.createElement('mark');
            mark.textContent = m;
            frag.append(mark);
            last = at + m.length;
            return m;
          });
          frag.append(text.slice(last));
          n.replaceWith(frag);
        }
      }
      if (hit) current.hits.push(b);
    }
    if (current.hitAt == null || current.hitAt >= current.hits.length) current.hitAt = current.hits.length - 1;
    paintHits();
  }
  function paintHits() {
    const n = $('.chat-search .n', current.dlg);
    const total = current.hits?.length || 0;
    n.textContent = !current.q ? '' : total ? `${current.hitAt + 1}/${total}` : t('No results');
    for (const el of current.dlg.querySelectorAll('[data-act=hit-prev], [data-act=hit-next]')) el.disabled = total < 2;
  }
  function showHit(smooth = true) {
    const hits = current.hits || [];
    for (const b of hits) b.classList.remove('hit-now');
    const b = hits[current.hitAt];
    if (!b) return;
    b.classList.add('hit-now');
    b.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    paintHits();
  }
  function openSearch(show) {
    const bar = $('.chat-search', current.dlg);
    bar.hidden = !show;
    $('[data-act=search]', current.dlg).setAttribute('aria-expanded', String(show));
    const input = $('input', bar);
    if (show) { input.focus(); return; }
    input.value = '';
    current.q = '';
    current.hits = null;
    current.hitAt = null;
    render(true);
  }
  // ---- Media, files and links: everything shared in this chat, in three tabs ----
  function mediaPanel(tab) {
    const box = $('.chat-media', current.dlg);
    box.hidden = false;
    current.mediaTab = tab || current.mediaTab || 'media';
    for (const b of box.querySelectorAll('[data-tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === current.mediaTab));
    const body = $('.cm-body', box);
    body.innerHTML = '';
    const items = chatItems(current.who).reverse(); // newest first
    const files = [];
    for (const e of items) {
      if (e.kind !== 'file') continue;
      if (e.dir === 'in') files.push({ f: e.item, at: e.at, load: () => History.blobOf(e.item), mine: false });
      else for (const f of sentFiles.get(e.item.id) || e.item.files || []) files.push({ f, at: e.at, load: f instanceof Blob ? () => Promise.resolve(f) : null, mine: true });
    }
    const isMedia = (x) => ['image', 'video'].includes(previewKind(x.f));
    const empty = (text) => { const p = document.createElement('p'); p.className = 'cm-empty'; p.textContent = text; body.appendChild(p); };
    if (current.mediaTab === 'media') {
      const list = files.filter((x) => isMedia(x) && x.load).slice(0, 200);
      if (!list.length) return empty(t('No photos or videos in this chat yet'));
      const grid = document.createElement('div');
      grid.className = 'cm-grid';
      for (const x of list) {
        const b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', x.f.name.split('/').pop());
        b.textContent = previewKind(x.f) === 'video' ? '🎬' : '🖼️';
        b.onclick = () => media('preview')(x.f, x.load).catch(() => {});
        if (previewKind(x.f) === 'image') {
          x.load().then((blob) => {
            if (!blob || box.hidden) return;
            const url = URL.createObjectURL(blob);
            current?.urls.push(url);
            b.textContent = '';
            b.appendChild(Object.assign(document.createElement('img'), { src: url, alt: '', loading: 'lazy' }));
          }).catch(() => {});
        } else b.insertAdjacentHTML('beforeend', '<span class="vid" aria-hidden="true">▶</span>');
        grid.appendChild(b);
      }
      body.appendChild(grid);
    } else if (current.mediaTab === 'files') {
      const list = files.filter((x) => !isMedia(x) || !x.load);
      if (!list.length) return empty(t('No files in this chat yet'));
      for (const x of list) {
        const row = document.createElement('div');
        row.className = 'cm-row';
        row.innerHTML = `<span class="ic" aria-hidden="true">${ICON[previewKind(x.f)] || ICON['']}</span><span class="tx"><b></b><small></small></span>`;
        $('b', row).textContent = x.f.name.split('/').pop();
        $('small', row).textContent = `${formatSize(x.f.size || 0)} · ${dayLabel(x.at)} · ${x.mine ? t('Sent') : t('Received')}`;
        if (!x.mine) row.appendChild(saveButton(x.f, x.load));
        body.appendChild(row);
      }
    } else {
      const links = [];
      for (const e of items) {
        if (e.kind !== 'text') continue;
        for (const url of e.item.text.match(/https?:\/\/[^\s<]+/g) || []) links.push({ url, at: e.at });
      }
      if (!links.length) return empty(t('No links in this chat yet'));
      for (const l of links.slice(0, 300)) {
        const card = linkCard(l.url);
        if (!card) continue;
        const row = document.createElement('div');
        row.className = 'cm-row';
        card.style.flex = '1';
        card.style.margin = '0';
        row.appendChild(card);
        body.appendChild(row);
      }
    }
  }
  // ---- Forward: a message or file to another device here ----
  async function forward(entry) {
    const it = entry.item;
    const peer = await chooseDevice();
    if (!peer || !peers.has(peer.info.id)) return;
    wsSend({ type: 'stat', kind: 'again' });
    if (entry.kind === 'text') return peer.sendText(it.text, { fwd: true });
    if (entry.dir === 'in') {
      const blob = await History.blobOf(it);
      if (!blob) return toast(t('This file is no longer available'));
      return peer.sendFiles([new File([blob], it.name.split('/').pop(), { type: blob.type || it.mime || '' })]);
    }
    const kept = await sentFilesOf(it);
    if (kept) return peer.sendFiles(kept);
    toast(t('Choose the same files again: they are only kept while this page is open'), 5000);
  }
  // ---- Translate: the browser's own translator (on this device; Chrome and Edge have one), into the page's language ----
  const translators = new Map();
  async function translate(entry) {
    const it = entry.item;
    current.trans ||= new Map();
    if (current.trans.has(it.id)) { current.trans.delete(it.id); return render(true); }
    const T = self.Translator;
    if (!T) return toast(t('This browser can\'t translate messages. Try a recent Chrome or Edge on a computer.'), 5000);
    const target = String(window.I18N?.lang || document.documentElement.lang || 'en').slice(0, 2);
    const at = current;
    try {
      let source = '';
      if (self.LanguageDetector) {
        const det = await self.LanguageDetector.create();
        const [best] = await det.detect(it.text);
        if (best && best.confidence > 0.4) source = String(best.detectedLanguage || '').slice(0, 2);
      }
      if (!source || source === 'un') return toast(t('Could not tell which language this message is in'));
      if (source === target) return toast(t('This message is already in your language'));
      const key = source + '>' + target;
      let tr = translators.get(key);
      if (!tr) {
        const can = await T.availability({ sourceLanguage: source, targetLanguage: target });
        if (can === 'unavailable' || can === 'no') return toast(t('This browser can\'t translate this language yet'));
        if (can !== 'available' && can !== 'readily') toast(t('Getting the translator ready…'), 4000);
        tr = await T.create({ sourceLanguage: source, targetLanguage: target });
        translators.set(key, tr);
      }
      const out = await tr.translate(it.text);
      if (current !== at) return;
      current.trans.set(it.id, String(out));
      render(true);
    } catch {
      toast(t('Could not translate this message'));
    }
  }
  // ---- Disappearing messages: how long messages stay in this chat ----
  // ---- Mute this chat (2026-12-01, Mute in app.js) ----
  function pickMute() {
    const key = chatKey(current.who);
    if (Mute.on(key)) { Mute.set(key, null); toast(t('Chat unmuted')); return render(true); }
    let d = document.getElementById('dlg-chat-mute');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'dlg-chat-mute';
      d.setAttribute('aria-labelledby', 'chat-mute-title');
      d.innerHTML = '<h3 id="chat-mute-title"></h3><p class="muted"></p><div class="chat-pick-list"></div><div class="row"><button type="button" class="btn ghost" data-act="no"></button></div>';
      document.body.appendChild(d);
    }
    $('h3', d).textContent = t('Mute this chat');
    $('p', d).textContent = t('No sound, pop-up or notification for its new messages. They still arrive, and the number on the card still shows. Calls and Ring still ring.');
    $('[data-act=no]', d).textContent = t('Cancel');
    const list = $('.chat-pick-list', d);
    list.innerHTML = '';
    for (const [ms, label] of [[8 * 3600000, t('For 8 hours')], [7 * 86400000, t('For a week')], [0, t('Always')]]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => { d.close(); Mute.set(key, ms); toast(t('Chat muted')); render(true); };
      list.appendChild(b);
    }
    d.onclick = (e) => { if (e.target.closest('[data-act=no]')) d.close(); };
    d.showModal();
  }
  // ---- Nickname (2026-12-01, Nicknames in app.js): your own name for a paired device, on this device only ----
  function pickNickname() {
    const who = current.who;
    if (!who?.pair) return;
    const real = pairingOf(who)?.name || peerOf(who)?.info.name || who.name;
    let d = document.getElementById('dlg-chat-nick');
    if (!d) {
      d = document.createElement('dialog');
      d.id = 'dlg-chat-nick';
      d.setAttribute('aria-labelledby', 'chat-nick-title');
      d.innerHTML = '<form method="dialog"><h3 id="chat-nick-title"></h3><p class="muted"></p><input type="text" maxlength="40" autocomplete="off"><div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn ghost" data-act="clear"></button><button type="submit" class="btn primary" data-act="ok"></button></div></form>';
      document.body.appendChild(d);
    }
    const input = $('input', d);
    $('h3', d).textContent = t('Nickname');
    $('p', d).textContent = t('Your own name for {name}, shown on its card and in this chat. Only on this device: the other device does not see it.', { name: real });
    input.placeholder = real;
    input.setAttribute('aria-label', t('Nickname'));
    input.value = Nicknames.get(who.pair);
    $('[data-act=no]', d).textContent = t('Cancel');
    $('[data-act=clear]', d).textContent = t('Use its own name');
    $('[data-act=clear]', d).hidden = !input.value;
    $('[data-act=ok]', d).textContent = t('Save');
    const done = (nick) => { d.close(); Nicknames.set(who.pair, nick); if (current?.who === who) render(true); };
    d.onclick = (e) => {
      if (e.target.closest('[data-act=no]')) d.close();
      else if (e.target.closest('[data-act=clear]')) done('');
    };
    $('form', d).onsubmit = (e) => { e.preventDefault(); done(input.value); };
    d.showModal();
    input.focus();
    input.select();
  }
  // ---- Saved replies (2026-12-01, SavedReplies in app.js): tap one to send it, add or remove them ----
  function showReplies(on) {
    const dlg = current?.dlg;
    if (!dlg) return;
    const box = $('.chat-replies', dlg);
    const ta = $('.chat-compose textarea', dlg);
    box.hidden = !on;
    $('[data-act=replies]', dlg).setAttribute('aria-expanded', String(on));
    if (!on) return;
    $('.chat-emoji', dlg).hidden = true;
    $('[data-act=emoji]', dlg).setAttribute('aria-expanded', 'false');
    const list = SavedReplies.all();
    box.innerHTML = list.map((r, i) => `<div class="sr-row"><button type="button" class="sr-use" data-sr="${i}"></button><button type="button" class="sr-x" data-srx="${i}" aria-label="${escapeHtml(t('Remove'))}" title="${escapeHtml(t('Remove'))}">✕</button></div>`).join('')
      + `<div class="sr-add"><input type="text" maxlength="${SavedReplies.TEXT_MAX}" aria-label="${escapeHtml(t('New saved reply'))}" placeholder="${escapeHtml(t('New saved reply'))}"><button type="button" class="btn small" data-sradd>${escapeHtml(t('Add'))}</button></div>`;
    list.forEach((r, i) => { const b = $(`[data-sr="${i}"]`, box); b.textContent = r; b.title = r; });
    const input = $('.sr-add input', box);
    if (!input.value && ta.value.trim()) input.value = ta.value.trim().slice(0, SavedReplies.TEXT_MAX);
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-sradd]', box).click(); } };
    box.onclick = (e) => {
      e.stopPropagation();
      const use = e.target.closest('[data-sr]');
      const x = e.target.closest('[data-srx]');
      if (use) {
        const text = SavedReplies.all()[Number(use.dataset.sr)];
        if (text) { showReplies(false); sendLine(current.who, text); }
      } else if (x) { SavedReplies.remove(Number(x.dataset.srx)); showReplies(true); }
      else if (e.target.closest('[data-sradd]')) {
        if (SavedReplies.add(input.value)) { toast(t('Saved')); input.value = ''; showReplies(true); }
        else if (!input.value.trim()) input.focus();
      }
    };
  }
  function pickVanish() {
    const who = current.who;
    const name = $('#chat-title').textContent || who.name;
    let dlg = document.getElementById('dlg-chat-vanish');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-vanish';
      dlg.setAttribute('aria-labelledby', 'chat-vanish-title');
      dlg.innerHTML = '<h3 id="chat-vanish-title"></h3><p class="muted"></p><div class="chat-pick-list" role="radiogroup"></div><div class="row"><button type="button" class="btn ghost" data-act="no"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Disappearing messages');
    $('p', dlg).textContent = t('Messages and files in this chat are deleted from this device after this time. {name} is told and sets the same time.', { name });
    $('[data-act=no]', dlg).textContent = t('Close');
    const now = Vanish.of(who);
    const list = $('.chat-pick-list', dlg);
    list.innerHTML = '';
    for (const ms of VANISH_TIMES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', String(ms === now));
      b.textContent = ms ? Vanish.label(ms) : t('Off');
      b.onclick = () => {
        dlg.close();
        if (ms === now) return;
        Vanish.set(who, ms);
        toast(ms ? t('Messages in this chat disappear after {time}', { time: Vanish.label(ms) }) : t('Disappearing messages are off'));
      };
      list.appendChild(b);
    }
    dlg.onclick = (e) => { if (e.target.closest('[data-act=no]')) dlg.close(); };
    dlg.showModal();
    $('[aria-checked=true]', list)?.focus();
  }
  // ---- Send later ----
  const whenText = (at) => (dayOf(at) === dayOf(Date.now()) ? timeOf(at) : `${dayLabel(at)} ${timeOf(at)}`);
  const localInput = (at) => { const d = new Date(at - new Date(at).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };
  function laterBubble(l) {
    const el = document.createElement('div');
    el.className = 'bubble out text later tail';
    el.dataset.later = l.id;
    const p = document.createElement('div');
    p.className = 'msg-text';
    const files = laterFiles.get(l.id) || [];
    p.textContent = [files.length ? '📎 ' + (files.length === 1 ? files[0].name : t('{n} files', { n: files.length })) : '', l.text].filter(Boolean).join('\n');
    el.appendChild(p);
    const foot = document.createElement('div');
    foot.className = 'chat-foot';
    foot.innerHTML = '<div class="chat-acts"><button type="button" class="link-btn" data-later-act="now"></button><button type="button" class="link-btn" data-later-act="cancel"></button></div><div class="chat-meta"></div>';
    $('[data-later-act=now]', foot).textContent = t('Send now');
    $('[data-later-act=cancel]', foot).textContent = t('Cancel');
    $('.chat-meta', foot).textContent = '🕒 ' + t('Scheduled for {time}', { time: whenText(l.at) });
    el.appendChild(foot);
    return el;
  }
  function scheduleLater() {
    const who = current.who;
    const ta = $('.chat-compose textarea', current.dlg);
    const text = ta.value.trim();
    let dlg = document.getElementById('dlg-chat-later');
    if (!dlg) {
      dlg = document.createElement('dialog');
      dlg.id = 'dlg-chat-later';
      dlg.className = 'chat-later-dlg';
      dlg.setAttribute('aria-labelledby', 'chat-later-title');
      dlg.innerHTML = '<h3 id="chat-later-title"></h3><p class="muted later-what"></p><div class="chat-later-when"></div>'
        + '<label class="field"><span class="later-label"></span><input type="datetime-local"></label><p class="muted small later-note"></p>'
        + '<div class="row"><button type="button" class="btn ghost" data-act="no"></button><button type="button" class="btn" data-act="yes"></button></div>';
      document.body.appendChild(dlg);
    }
    $('h3', dlg).textContent = t('Send later');
    $('.later-what', dlg).textContent = text ? t('This message goes at the time you pick: “{text}”', { text: text.length > 80 ? text.slice(0, 80) + '…' : text })
      : t('Write a message first, or choose files to send at the time you pick.');
    $('.later-label', dlg).textContent = t('Date and time');
    $('.later-note', dlg).textContent = t('Keep OmniBeam open on this device: it sends at that time.');
    $('[data-act=no]', dlg).textContent = t('Cancel');
    $('[data-act=yes]', dlg).textContent = text ? t('Schedule') : t('Choose files');
    const input = $('input', dlg);
    const now = new Date();
    input.min = localInput(Date.now());
    input.value = localInput(Date.now() + 3600000);
    const quick = $('.chat-later-when', dlg);
    quick.innerHTML = '';
    const at = (h, dayAdd) => { const d = new Date(); d.setDate(d.getDate() + dayAdd); d.setHours(h, 0, 0, 0); return d.getTime(); };
    const chips = [[t('In 1 hour'), Date.now() + 3600000]];
    if (now.getHours() < 19) chips.push([t('Tonight at {time}', { time: timeOf(at(20, 0)) }), at(20, 0)]);
    chips.push([t('Tomorrow at {time}', { time: timeOf(at(9, 1)) }), at(9, 1)]);
    for (const [label, when] of chips) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => { input.value = localInput(when); };
      quick.appendChild(b);
    }
    dlg.onclick = (e) => {
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (!act) return;
      if (act === 'no') return dlg.close();
      const when = new Date(input.value).getTime();
      if (!(when > Date.now() + 15000)) { input.focus(); return toast(t('Pick a time in the future')); }
      dlg.close();
      const done = () => toast(t('Scheduled for {time}', { time: whenText(when) }));
      if (text) {
        Later.add(who, when, text);
        if (current && current.who === who) { ta.value = ''; ta.style.height = ''; cancelReply(); paintSend(); current.saveDraft?.(); }
        done();
      } else {
        fileInput.onchange = () => {
          const files = [...fileInput.files];
          fileInput.value = '';
          if (!files.length) return;
          Later.add(who, when, '', files);
          done();
        };
        fileInput.click();
      }
    };
    dlg.showModal();
  }
  async function resend(entry) {
    const peer = peerOf(current.who);
    if (!peer) return toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: current.who.name }));
    const files = await sentFilesOf(entry);
    if (files) return peer.sendFiles(files);
    toast(t('Choose the same files again: they are only kept while this page is open'), 5000);
    pickFiles();
  }
  // One photo from the chat: the editor first (crop, rotate, draw, blur, or just Send); see edit.js
  const EDITABLE = /^image\/(jpeg|png|webp)$/;
  async function sendFilesNow(files, asIs) {
    if (!files.length || !current) return;
    if (!asIs && files.length === 1 && EDITABLE.test(files[0].type) && files[0].size < 40 * 1048576 && !IS_TV) {
      const who = current.who;
      let edited = null;
      try { edited = await photoEdit('open')(files[0], $('#chat-title').textContent || who.name); } catch { edited = files[0]; }
      if (!edited || !current || current.who !== who) return;
      files = [edited];
    }
    const peer = peerOf(current.who);
    if (peer) return peer.sendFiles(files);
    const pairing = pairingOf(current.who);
    if (pairing) {
      sendWhenOnline(pairing, files);
      toast(t('{n} file(s) waiting to send', { n: files.length }));
    }
  }
  function pickFiles() {
    fileInput.onchange = () => {
      const files = [...fileInput.files];
      fileInput.value = '';
      sendFilesNow(files);
    };
    fileInput.click();
  }
  function sendText() {
    const ta = $('.chat-compose textarea', current.dlg);
    const text = ta.value.trim();
    if (!text) return ta.focus();
    if (current.editing) return saveEdit(text);
    const peer = peerOf(current.who);
    if (peer) {
      peer.sendText(text, { re: current.reply });
      current.toldTyping = 0; // a message ends "typing…" there by itself
    } else {
      const pairing = pairingOf(current.who);
      if (!pairing) return;
      // A message for an offline paired device waits with any files already waiting (see sendWhenOnline)
      const w = waiting.get(pairing.secret);
      sendWhenOnline(pairing, w ? w.files : [], w?.text ? w.text + '\n\n' + text : text);
      toast(t('The message goes as soon as {name} opens OmniBeam.', { name: pairing.name }));
    }
    ta.value = '';
    ta.style.height = '';
    cancelReply();
    paintSend();
    current.saveDraft?.();
    ta.focus();
  }
  // draft: text put in the box, ready to send (Send again of a message)
  function open(who, draft) {
    // Another chat open in the same window until now: its unsent words are kept first
    if (current) { clearTimeout(current.draftTimer); current.saveDraft?.(); }
    addStyle();
    const dlg = dialog();
    current = { who, dlg, urls: [], observer: null };
    // Is it really there? Asked now and every 20 s while this chat is open (see Presence in app.js)
    const probe = () => { const p = current && !document.hidden && peerOf(current.who); if (p) Presence.ask(p); };
    probe();
    current.probeTimer = setInterval(probe, 20000);
    current.xferTimer = setInterval(paintXfer, 400);
    const ta = $('.chat-compose textarea', dlg);
    // Unsent words stay (Drafts in app.js): back in the box when the chat opens again, also after a reload.
    // Not for a locked chat (its words must not show before the PIN).
    const draftKey = chatKey(who);
    const drafts = typeof Drafts !== 'undefined' && !ChatLock.isLocked(draftKey);
    ta.value = typeof draft === 'string' ? draft : drafts ? Drafts.get(draftKey) : '';
    current.saveDraft = () => { if (drafts && !current?.editing) Drafts.set(draftKey, ta.value); };
    ta.oninput = (e) => {
      ta.style.height = 'auto';
      ta.style.height = Math.min(140, ta.scrollHeight + 2) + 'px';
      paintSend();
      if (e) tellTyping(!!ta.value.trim());
      if (current) { clearTimeout(current.draftTimer); current.draftTimer = setTimeout(() => current?.saveDraft(), 400); }
    };
    const thread = $('.chat-thread', dlg);
    thread.onscroll = () => { if (current) paintJump(); };
    // Long-press (phones) and right-click open the message menu; a swipe to the side answers the message
    let press = null;
    thread.oncontextmenu = (e) => {
      const b = e.target.closest('.bubble');
      if (!b || !b.chatEntry || e.target.closest('a, img')) return;
      e.preventDefault();
      openMenu(b);
    };
    thread.ontouchstart = (e) => {
      const b = e.target.closest('.bubble');
      if (!b || !b.chatEntry || e.touches.length !== 1) return;
      const p = e.touches[0];
      press = { b, x: p.clientX, y: p.clientY, dx: 0, timer: setTimeout(() => { if (press) { press.long = true; navigator.vibrate?.(15); openMenu(b); } }, 500) };
    };
    thread.ontouchmove = (e) => {
      if (!press) return;
      const p = e.touches[0];
      const dx = p.clientX - press.x, dy = p.clientY - press.y;
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) { clearTimeout(press.timer); press.b.style.transform = ''; press = null; return; }
      if (Math.abs(dx) > 8) clearTimeout(press.timer);
      // Towards the middle of the chat only (right for received, left for sent; the other way in Arabic and Urdu)
      const rtl = getComputedStyle(thread).direction === 'rtl';
      const way = (press.b.classList.contains('in') ? 1 : -1) * (rtl ? -1 : 1);
      press.dx = Math.max(0, Math.min(80, dx * way));
      if (press.b.chatEntry.kind === 'text') press.b.style.transform = press.dx ? `translateX(${press.dx * way}px)` : '';
    };
    thread.ontouchend = () => {
      if (!press) return;
      clearTimeout(press.timer);
      const { b, dx, long } = press;
      press = null;
      if (!long) b.style.transform = '';
      if (dx > 55) replyTo(b.chatEntry);
    };
    dlg.oncancel = (e) => {
      // Esc closes the menus, the emoji panel, Media and search first
      if (closeMenu() || headMenu(false) || closeEmoji()) return e.preventDefault();
      if (!$('.chat-media', dlg).hidden) { $('.chat-media', dlg).hidden = true; return e.preventDefault(); }
      if (!$('.chat-stars', dlg).hidden) { starsPanel(false); return e.preventDefault(); }
      if (!$('.chat-search', dlg).hidden) { openSearch(false); e.preventDefault(); }
    };
    // Search: as the words are typed
    const search = $('.chat-search input', dlg);
    let searchTimer = 0;
    search.oninput = () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        if (!current) return;
        current.q = search.value.trim();
        current.hitAt = null;
        render(true);
      }, 150);
    };
    search.onkeydown = (e) => {
      if (e.key !== 'Enter' || !current.hits?.length) return;
      e.preventDefault();
      current.hitAt = (current.hitAt - (e.shiftKey ? -1 : 1) + current.hits.length) % current.hits.length;
      showHit();
    };
    // Send later: a long press (or right-click) on Send, or ⋮ → Send later
    const sendBtn = $('[data-act=send]', dlg);
    let sendPress = 0;
    sendBtn.oncontextmenu = (e) => { e.preventDefault(); scheduleLater(); };
    sendBtn.ontouchstart = () => { sendPress = setTimeout(() => { sendPress = -1; navigator.vibrate?.(15); scheduleLater(); }, 600); };
    sendBtn.ontouchend = (e) => { if (sendPress === -1) e.preventDefault(); clearTimeout(sendPress); sendPress = 0; };
    ta.onkeydown = (e) => {
      // Enter sends on computers; Shift+Enter (and Enter on phones) is a new line
      if (e.key === 'Enter' && !e.shiftKey && !isPhone && !e.isComposing) { e.preventDefault(); sendText(); }
      // ↑ in an empty box edits the last message sent; Esc stops editing
      else if (e.key === 'ArrowUp' && !ta.value && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && editLast()) e.preventDefault();
      else if (e.key === 'Escape' && current?.editing) { e.preventDefault(); e.stopPropagation(); cancelReply(); }
    };
    // Hold the microphone to record a voice message (voice.js)
    const mic = $('[data-act=voice]', dlg);
    if (window.Voice && !mic.wired) {
      mic.wired = true;
      window.Voice.wire(mic, $('.chat-compose', dlg), {
        allowed: () => !!current && !mic.disabled && !!(peerOf(current.who) || pairingOf(current.who)),
        send: (blob, ms, tx) => sendVoice(blob, ms, tx),
      });
    }
    const emojiBox = $('.chat-emoji', dlg);
    const closeEmoji = () => {
      if (emojiBox.hidden) return false;
      emojiBox.hidden = true;
      $('[data-act=emoji]', dlg).setAttribute('aria-expanded', 'false');
      return true;
    };
    // Stickers and GIF in the emoji panel (chatplus.js)
    if (window.ChatPlus && !emojiBox.wired) {
      emojiBox.wired = true;
      window.ChatPlus.wirePanel(emojiBox, {
        send: (text) => { closeEmoji(); if (current) sendLine(current.who, text); },
        gif: (files) => { closeEmoji(); sendFilesNow(files, true); },
      });
    }
    dlg.onclick = (e) => {
      // The ⋮ menu closes on any tap (its item still does its job below)
      if (!e.target.closest('[data-act=head-more]')) headMenu(false);
      const tab = e.target.closest('.chat-media [data-tab]');
      if (tab) return mediaPanel(tab.dataset.tab);
      const stRow = e.target.closest('.chat-stars [data-star]');
      if (stRow) return jumpTo(stRow.dataset.star);
      const lat = e.target.closest('[data-later-act]');
      if (lat) {
        const id = lat.closest('[data-later]')?.dataset.later;
        const item = Later.all().find((x) => x.id === id);
        if (!item) return;
        if (lat.dataset.laterAct === 'cancel') { Later.remove(id); toast(t('Scheduled message cancelled')); }
        else if (!Later.go(item)) toast(t('{name} is not here right now. Open OmniBeam on it to send.', { name: $('#chat-title').textContent }));
        return;
      }
      const menu = $('.chat-menu', dlg);
      if (!menu.hidden) {
        const r = e.target.closest('[data-react]');
        const m = e.target.closest('[data-menu]');
        if (r) { const entry = current.menuFor; closeMenu(); if (entry) react(entry, r.dataset.react); }
        else if (m) menuAction(m.dataset.menu);
        else closeMenu();
        return;
      }
      const emo = e.target.closest('[data-emoji]');
      if (emo) {
        // At the cursor, keeping the box ready to type
        const start = ta.selectionStart ?? ta.value.length, end = ta.selectionEnd ?? ta.value.length;
        ta.value = ta.value.slice(0, start) + emo.dataset.emoji + ta.value.slice(end);
        const at = start + emo.dataset.emoji.length;
        ta.setSelectionRange(at, at);
        ta.oninput({});
        tellTyping(true);
        if (!isPhone) ta.focus();
        return;
      }
      if (!e.target.closest('.chat-emoji, [data-act=emoji]')) closeEmoji();
      if (e.target.closest('.pin-text')) return $('.chat-pin', dlg).classList.toggle('open');
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'close') dlg.close();
      else if (act === 'head-more') headMenu();
      else if (act === 'search') openSearch($('.chat-search', dlg).hidden);
      else if (act === 'search-x') openSearch(false);
      else if (act === 'hit-prev' || act === 'hit-next') {
        if (!current.hits?.length) return;
        current.hitAt = (current.hitAt + (act === 'hit-next' ? 1 : -1) + current.hits.length) % current.hits.length;
        showHit();
      } else if (act === 'media') mediaPanel();
      else if (act === 'media-x') $('.chat-media', dlg).hidden = true;
      else if (act === 'vanish') pickVanish();
      else if (act === 'later') scheduleLater();
      else if (act === 'loc') pickLocation();
      else if (act === 'contact') pickContact();
      else if (act === 'event') { const who = current.who; window.ChatMore?.composeEvent((text) => sendLine(who, text)); }
      else if (act === 'mute') pickMute();
      else if (act === 'archive') {
        const who = current.who;
        if (!who?.pair) return;
        const on = !Archive.has(who.pair);
        Archive.set(who.pair, on);
        toast(on ? t('Chat archived. Find it in the ⋯ menu → Archived chats.') : t('{name} is back in the list', { name: who.name }));
        render(true);
      }
      else if (act === 'unread') {
        // Mark as unread: a dot on its card until the chat is opened again
        Unread.set(chatKey(current.who), true);
        dlg.close();
        toast(t('Marked as unread'));
      }
      else if (act === 'nick') pickNickname();
      else if (act === 'replies') showReplies($('.chat-replies', dlg).hidden);
      else if (act === 'lock') {
        const key = chatKey(current.who);
        if (ChatLock.isLocked(key)) ChatLock.unlockForGood(key).then((ok) => { if (ok) { toast(t('Chat lock removed')); render(true); } });
        else ChatLock.lock(key, false).then((ok) => { if (ok) { toast(t('Chat locked. It asks for the chat PIN when it opens.'), 4000); render(true); } });
      } else if (act === 'lock-hide') {
        const key = chatKey(current.who);
        const on = !ChatLock.isHidden(key);
        ChatLock.setHide(key, on);
        toast(on ? t('New messages in this chat now come quietly: no pop-up, sound or number') : t('New messages in this chat show a pop-up again (without the words)'), 4000);
        render(true);
      }
      else if (act === 'game') { const who = current.who; loadGames().then(() => window.ChatGames.pick({ peer: peerOf(who), name: $('#chat-title').textContent, send: (line) => sendLine(who, line) }), (err) => toast(err.message)); }
      else if (act === 'poll') { const who = current.who; window.ChatPlus?.composePoll((text) => sendLine(who, text)); }
      else if (act === 'export') exportChat();
      else if (act === 'stars') starsPanel(true);
      else if (act === 'stars-x') starsPanel(false);
      else if (act === 'once') pickOnce();
      else if (act === 'walkie') showWalkie(true);
      else if (act === 'walkie-x') showWalkie(false);
      else if (act === 'vm-text') {
        const on = !window.Voice.textOn();
        window.Voice.setText(on);
        toast(on ? t('Voice messages now come with their words written under them. Your browser\'s speech service writes them down (on Chrome, Google\'s).') : t('Voice messages are sent without text'), on ? 7000 : 3000);
        render(true);
      }
      else if (act === 'call-voice' || act === 'call-video') {
        const p = peerOf(current.who);
        if (p) calls('start')(p, act === 'call-video');
      } else if (act === 'clear') clear();
      else if (act === 'screen') { const p = peerOf(current.who); if (p) media('shareScreen')(p); }
      else if (act === 'ring') { const p = peerOf(current.who); ringDevice(p || pairingOf(current.who)); }
      else if (act === 'pin' || act === 'pin-edit') editPin();
      else if (act === 'unpin') { setPin(current.who, ''); toast(t('Note unpinned')); render(true); }
      else if (act === 'pin-copy') { const pin = pinOf(current.who); if (pin) navigator.clipboard.writeText(pin.text).then(() => toast(t('Copied to clipboard')), () => toast(t('Could not copy'))); }
      else if (act === 'sound') {
        setMsgSound(!msgSound);
        toast(msgSound ? t('Message sound on') : t('Message sound off'));
        if (msgSound) { unlockAudio(); chime(); }
      } else if (act === 'notif-no') offerAnswered();
      else if (act === 'notif-yes') {
        offerAnswered();
        Promise.resolve(Notification.requestPermission()).then((p) => { if (p === 'granted') toast(t('Notifications are on')); }).catch(() => {});
      } else if (act === 'attach') pickFiles();
      else if (act === 'send') sendText();
      else if (act === 'emoji') {
        const show = emojiBox.hidden;
        emojiBox.hidden = !show;
        $('[data-act=emoji]', dlg).setAttribute('aria-expanded', String(show));
      } else if (act === 'reply-x') { cancelReply(); ta.focus(); }
      else if (act === 'jump') {
        const thr = $('.chat-thread', dlg);
        current.newCount = 0;
        thr.scrollTop = thr.scrollHeight;
        paintJump();
      }
    };
    // Files dropped on the chat go to that device
    dlg.ondragover = (e) => { e.preventDefault(); };
    dlg.ondrop = async (e) => {
      e.preventDefault();
      const files = await filesFromDrop(e.dataTransfer);
      if (files.length) sendFilesNow(files);
    };
    // 2026-12-20: a picture or file pasted into the chat (Ctrl+V, or Paste on a phone) is sent to this device: one
    // photo opens in the photo editor first (as when picked), anything else is shown with Send / Cancel
    dlg.onpaste = async (e) => {
      const got = [...(e.clipboardData?.files || [])];
      if (!got.length || !current) return;
      e.preventDefault();
      const who = current.who;
      const files = await Promise.all(got.map((f) => laterUi('edPasteName', [f])));
      if (files.length === 1 && EDITABLE.test(files[0].type) && !IS_TV) return sendFilesNow(files);
      const ok = await laterUi('pasteConfirm', [files, $('#chat-title').textContent || who.name]);
      if (ok && current && current.who === who) sendFilesNow(files, true);
    };
    dlg.onclose = () => {
      // The close event comes a moment after closing: if a chat was opened again meanwhile (a message arrived just
      // then), it belongs to that one and must not be undone
      if (!current || dlg.open) return;
      // Closed while a transfer was waiting for an answer: ask in the usual window instead
      const pending = current.ask;
      if (pending) {
        current.ask = null;
        pending.peer.asking = null;
        Promise.resolve().then(() => askAccept(pending.peer, pending.files)).then(pending.resolve);
      }
      clearTimeout(current.draftTimer);
      current.saveDraft?.();
      for (const u of current.urls) URL.revokeObjectURL(u);
      current.observer?.disconnect();
      clearInterval(current.probeTimer);
      clearInterval(current.xferTimer);
      clearTimeout(current.typingTimer);
      tellTyping(false);
      if (window.Walkie) window.Walkie.release();
      current = null;
    };
    $('.chat-replying', dlg).hidden = true;
    $('.chat-menu', dlg).hidden = true;
    $('.chat-head-menu', dlg).hidden = true;
    $('.chat-media', dlg).hidden = true;
    $('.chat-stars', dlg).hidden = true;
    $('.chat-walkie', dlg).hidden = true;
    $('.chat-search', dlg).hidden = true;
    search.value = '';
    closeEmoji();
    render();
    if (!dlg.open) dlg.showModal();
    paintSend();
    if (ta.value) ta.oninput();
    if (!isPhone || ta.value) ta.focus();
  }
  // A file going to this device right now: a bubble at the end of the thread with what it is doing (waiting for an
  // answer, connecting, the percentage) and Stop, so a send never looks like nothing happened
  function paintXfer() {
    if (!current) return;
    const peer = peerOf(current.who);
    const job = peer && peer.busy && peer.job?.send && peer.job.list ? peer.job : null;
    let el = current.xfer;
    if (!job) {
      if (el) { el.remove(); current.xfer = null; }
      return;
    }
    const thread = $('.chat-thread', current.dlg);
    if (!el || el.job !== job) {
      el?.remove();
      el = document.createElement('div');
      el.className = 'bubble out file chat-xfer';
      el.job = job;
      el.innerHTML = '<div class="chat-file"><span class="chat-icon" aria-hidden="true">📤</span><span><span class="chat-name"></span><small role="status"></small></span></div>'
        + '<div class="chat-xfer-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100"><span></span></div>'
        + '<div class="chat-acts"><button type="button" class="btn ghost small" data-xfer="stop"></button></div>';
      const files = job.list;
      $('.chat-name', el).textContent = files.length === 1 ? pathOf(files[0]).split('/').pop() : t('{n} files', { n: files.length });
      $('[data-xfer=stop]', el).textContent = t('Stop');
      $('[data-xfer=stop]', el).onclick = () => peer.cancelTransfer();
      current.xfer = el;
      thread.appendChild(el);
      thread.scrollTop = thread.scrollHeight;
    } else if (el.parentNode !== thread || thread.lastElementChild !== el) thread.appendChild(el);
    const p = peer.prog;
    const total = job.list.reduce((s, f) => s + f.size, 0);
    let text;
    let frac = 0;
    if (p && p.sending) {
      const done = Math.max(0, Math.min(p.total, p.acked != null ? p.acked : p.done));
      frac = done / (p.total || 1);
      text = `${Math.floor(frac * 100)}% · ${formatSize(done)} / ${formatSize(p.total)}`;
    } else {
      const status = $('.status', peer.el)?.textContent;
      text = formatSize(total) + ' · ' + (peer.answering === false ? t('Waiting for {name}…', { name: peer.info.name }) : status || t('Waiting…'));
    }
    const small = $('small', el);
    if (small.textContent !== text) small.textContent = text;
    const bar = $('.chat-xfer-bar', el);
    bar.hidden = !(p && p.sending);
    $('span', bar).style.width = `${(frac * 100).toFixed(1)}%`;
    bar.setAttribute('aria-valuenow', String(Math.floor(frac * 100)));
  }
  // A device wants to send files while its chat is open: ask in the thread, not in a window over it
  function ask(peer, files) {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'bubble in file chat-ask';
      el.innerHTML = '<div class="chat-file"><span class="chat-icon" aria-hidden="true">📥</span><span><span class="chat-name"></span><small></small></span></div>'
        + '<div class="chat-acts"><button type="button" class="btn ghost small" data-ask="decline"></button><button type="button" class="btn small" data-ask="accept"></button></div>';
      $('.chat-name', el).textContent = files.length === 1 ? files[0].name.split('/').pop() : t('{n} files', { n: files.length });
      $('small', el).textContent = formatSize(files.reduce((s, f) => s + f.size, 0));
      const strip = document.createElement('div');
      strip.className = 'req-thumbs';
      thumbStrip(strip, files);
      el.insertBefore(strip, $('.chat-acts', el));
      $('[data-ask=accept]', el).textContent = t('Accept');
      $('[data-ask=decline]', el).textContent = t('Decline');
      const pending = { peer, files, resolve, el };
      const finish = (ok) => {
        peer.asking = null;
        if (current && current.ask === pending) current.ask = null;
        el.remove();
        resolve(ok);
      };
      peer.asking = finish;
      el.onclick = (e) => {
        const a = e.target.closest('[data-ask]')?.dataset.ask;
        if (a) finish(a === 'accept');
      };
      current.ask = pending;
      const thread = $('.chat-thread', current.dlg);
      thread.appendChild(el);
      thread.scrollTop = thread.scrollHeight;
      $('[data-ask=accept]', el).focus({ preventScroll: true });
    });
  }
  window.Chat = {
    open,
    style: () => addStyle(), // the group chat (group.js) looks the same
    ask,
    // The chat with this device is open now
    typing,
    showing: (peer) => !!current && !!current.dlg.open && peerOf(current.who) === peer,
    refresh: () => render(true),
    jumpTo: (mid) => { if (current) jumpTo(mid); },
    get open_() { return !!current; },
  };
})();
