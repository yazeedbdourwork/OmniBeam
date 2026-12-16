// OmniBeam with no internet (2026-12-12): phones and computers on the same Wi-Fi (or a phone's hotspot) still find
// each other and send files when that network has no internet, which a website alone can't do.
//   - The OmniBeam app on a computer (Windows, Mac, Linux) becomes the meeting point (the "hub") that omnibeam.site's
//     server normally is: it tells the devices about each other and passes their connection messages along. The
//     files then go straight between the devices (WebRTC on the Wi-Fi, encrypted by the browsers), or through this
//     hub, end-to-end encrypted by the pages (the same E2E relay as through the server).
//   - Each hub says it is there on the Wi-Fi every 2 seconds (a UDP broadcast on port 47291). When there are more
//     than one, every device picks the one with the smallest id, so they all meet at the same one.
//   - The Android app (LanLink.java) and these apps' own pages connect to it over TCP (port 47290, or any free one).
//     A message is [1 byte: 1 text, 2 binary][4 bytes length][the message].
//   - Only what finding devices needs passes: names, device kinds and pictures, connection messages. The pages never
//     send pairing secrets or anything else from omnibeam.site's own protocol here (app.js LanTransport).
// The hub runs only while needed: when this app's page lost the internet, or the page could not load at all, and it
// stops a few minutes after the internet is back and nobody uses it.
'use strict';
const net = require('net');
const dgram = require('dgram');
const crypto = require('crypto');
const os = require('os');

const TCP_PORT = 47290;
const UDP_PORT = 47291;
const MAGIC = 'OMNIBEAM-LAN1';
const MAX_FRAME = 2 * 1024 * 1024;
const BEACON_MS = 2000;
const HEARD_MS = 7000;

const myId = crypto.randomBytes(8).toString('hex');
let server = null;
let port = 0;
let udp = null;
let beaconTimer = null;
const heard = new Map(); // hub id -> { ip, port, at }
const clients = new Map(); // id -> client
let names = 0;
let stopTimer = null;

// ---------- Frames on a TCP connection ----------
function frame(kind, payload) {
  const head = Buffer.alloc(5);
  head[0] = kind;
  head.writeUInt32BE(payload.length, 1);
  return Buffer.concat([head, payload]);
}
// Calls onFrame(kind, payload) for each whole frame that arrives
function reader(sock, onFrame) {
  let buf = Buffer.alloc(0);
  sock.on('data', (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    while (buf.length >= 5) {
      const len = buf.readUInt32BE(1);
      if (len > MAX_FRAME) { sock.destroy(); return; }
      if (buf.length < 5 + len) break;
      const kind = buf[0];
      const payload = buf.subarray(5, 5 + len);
      buf = buf.subarray(5 + len);
      try { onFrame(kind, payload); } catch {}
    }
  });
}

// ---------- The hub: what omnibeam.site's server does for devices on one network ----------
const cleanName = (n) => String(n || '').replace(/[\x00-\x1f<>]/g, '').trim().slice(0, 40);
// An emoji, or a small photo (data:image/jpeg or webp, base64 only), like cleanAvatar in server.js
const okAvatar = (a) => typeof a === 'string' && (a.length <= 8 || (a.length <= 16000 && /^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(a)));
const info = (c) => ({ id: c.id, name: c.name, device: c.device, sameNet: true, ...(c.avatar ? { avatar: c.avatar } : {}) });
const others = (c) => [...clients.values()].filter((o) => o !== c && o.introduced);
function sendTo(c, o) {
  if (!c.sock.destroyed) c.sock.write(frame(1, Buffer.from(JSON.stringify(o))));
}
function onClient(sock) {
  sock.setNoDelay(true);
  const c = { id: crypto.randomUUID(), name: `Device ${++names}`, device: 'Unknown device', avatar: '', introduced: false, sock };
  clients.set(c.id, c);
  clearTimeout(stopTimer);
  sendTo(c, { type: 'hello', id: c.id, name: c.name, networkId: 'WI-FI', lan: true });
  reader(sock, (kind, payload) => {
    if (kind === 2) {
      // A relayed piece of a file: [36-byte target id][data] -> [36-byte sender id][data]
      if (payload.length < 36) return;
      const to = clients.get(payload.subarray(0, 36).toString('latin1'));
      if (!to || !to.introduced || !c.introduced) return;
      const out = Buffer.from(payload);
      out.write(c.id, 0, 36, 'latin1');
      if (!to.sock.destroyed) to.sock.write(frame(2, out));
      return;
    }
    let msg;
    try { msg = JSON.parse(payload.toString('utf8')); } catch { return; }
    if (!msg || typeof msg !== 'object') return;
    switch (msg.type) {
      case 'intro': {
        if (cleanName(msg.name)) c.name = cleanName(msg.name);
        c.device = String(msg.device || '').slice(0, 60) || 'Unknown device';
        c.avatar = okAvatar(msg.avatar) ? msg.avatar : '';
        sendTo(c, { type: 'name', name: c.name });
        if (!c.introduced) {
          c.introduced = true;
          sendTo(c, { type: 'peers', peers: others(c).map(info) });
          for (const o of others(c)) sendTo(o, { type: 'peer-joined', peer: info(c) });
        }
        break;
      }
      case 'ping':
        sendTo(c, { type: 'pong' });
        break;
      case 'rename': {
        if (cleanName(msg.name)) c.name = cleanName(msg.name);
        if (okAvatar(msg.avatar)) c.avatar = msg.avatar;
        sendTo(c, { type: 'name', name: c.name });
        if (c.introduced) for (const o of others(c)) sendTo(o, { type: 'peer-updated', peer: info(c) });
        break;
      }
      case 'signal': {
        const to = clients.get(msg.to);
        if (to && to.introduced && c.introduced) sendTo(to, { type: 'signal', from: c.id, data: msg.data });
        break;
      }
      case 'relay': {
        const to = clients.get(msg.to);
        if (to && to.introduced && c.introduced) sendTo(to, { type: 'relay', from: c.id, data: String(msg.data).slice(0, 1e6) });
        break;
      }
    }
  });
  const gone = () => {
    if (!clients.delete(c.id)) return;
    if (c.introduced) for (const o of others(c)) sendTo(o, { type: 'peer-left', id: c.id });
  };
  sock.on('close', gone);
  sock.on('error', () => sock.destroy());
}

// Broadcast addresses of this computer's networks (255.255.255.255 doesn't leave every network card)
function broadcasts() {
  const out = new Set(['255.255.255.255']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || !a.netmask) continue;
      const ip = a.address.split('.').map(Number);
      const mask = a.netmask.split('.').map(Number);
      out.add(ip.map((b, i) => (b | (~mask[i] & 255))).join('.'));
    }
  }
  return [...out];
}

// Starts this computer's hub (and listening for others). Resolves once it listens.
function serve() {
  clearTimeout(stopTimer);
  if (server) return Promise.resolve();
  return new Promise((resolve) => {
    server = net.createServer(onClient);
    server.on('error', (err) => {
      // Another program (or another OmniBeam) has the usual port: any free one, told in the beacon
      if (err.code === 'EADDRINUSE' && port !== -1) { port = -1; server.listen(0, '0.0.0.0'); return; }
      resolve();
    });
    server.on('listening', () => { port = server.address().port; listen(); resolve(); });
    server.listen(TCP_PORT, '0.0.0.0');
  });
}
// Hears the hubs on this Wi-Fi; beacons this one while it serves
function listen() {
  if (udp) return;
  udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  udp.on('error', () => {});
  udp.on('message', (buf, rinfo) => {
    let m;
    try { m = JSON.parse(buf.toString('utf8')); } catch { return; }
    if (!m || m.m !== MAGIC || typeof m.id !== 'string' || !/^[0-9a-f]{16}$/.test(m.id) || m.id === myId) return;
    const p = Number(m.port);
    if (!(p > 0 && p < 65536)) return;
    heard.set(m.id, { ip: rinfo.address, port: p, at: Date.now() });
  });
  udp.bind(UDP_PORT, () => {
    try { udp.setBroadcast(true); } catch {}
    beacon();
  });
  beaconTimer = setInterval(beacon, BEACON_MS);
}
function beacon() {
  if (!udp || !server || port <= 0) return;
  const msg = Buffer.from(JSON.stringify({ m: MAGIC, id: myId, port }));
  for (const addr of broadcasts()) udp.send(msg, UDP_PORT, addr, () => {});
}
// The hub everyone uses: the smallest id heard in the last few seconds (this one included)
function chosen() {
  const now = Date.now();
  let best = server && port > 0 ? { id: myId, ip: '127.0.0.1', port } : null;
  for (const [id, h] of heard) {
    if (now - h.at > HEARD_MS) { heard.delete(id); continue; }
    if (!best || id < best.id) best = { id, ip: h.ip, port: h.port };
  }
  return best;
}
const hubCount = () => { chosen(); return heard.size + (server && port > 0 ? 1 : 0); };

// Stops this hub a little after nobody needs it (the internet is back and no device uses it)
function release(after = 3 * 60 * 1000) {
  clearTimeout(stopTimer);
  stopTimer = setTimeout(() => {
    if (pageSock || [...clients.values()].length) return release(after);
    stop();
  }, after);
}
function stop() {
  clearTimeout(stopTimer);
  clearInterval(beaconTimer);
  beaconTimer = null;
  for (const c of clients.values()) c.sock.destroy();
  clients.clear();
  try { server?.close(); } catch {}
  server = null;
  port = 0;
  try { udp?.close(); } catch {}
  udp = null;
  heard.clear();
}

// ---------- This app's own page (preload.js OmniBeamApp.lan, app.js LanTransport) ----------
let pageSock = null;
let pageHub = '';
// toPage({ t: 'open' | 'msg' | 'bin' | 'close', s, data })
async function open(toPage) {
  await serve();
  // The others' beacons, if any, arrive within a couple of seconds
  if (!heard.size) await new Promise((r) => setTimeout(r, 2500));
  const hub = chosen();
  if (!hub) { toPage({ t: 'close' }); return { ok: false }; }
  close();
  const sock = net.connect(hub.port, hub.ip);
  pageSock = sock;
  pageHub = hub.id;
  sock.setNoDelay(true);
  sock.on('connect', () => { if (pageSock === sock) toPage({ t: 'open' }); });
  reader(sock, (kind, payload) => {
    if (pageSock !== sock) return;
    if (kind === 1) toPage({ t: 'msg', s: payload.toString('utf8') });
    else toPage({ t: 'bin', data: new Uint8Array(payload) });
  });
  const end = () => { if (pageSock === sock) { pageSock = null; pageHub = ''; toPage({ t: 'close' }); } };
  sock.on('close', end);
  sock.on('error', () => sock.destroy());
  return { ok: true, hub: hub.id };
}
function send(s) {
  if (pageSock && !pageSock.destroyed && typeof s === 'string' && s.length < MAX_FRAME) pageSock.write(frame(1, Buffer.from(s, 'utf8')));
}
function sendBin(data) {
  if (pageSock && !pageSock.destroyed && data && data.length < MAX_FRAME) pageSock.write(frame(2, Buffer.from(data)));
}
function close() {
  const s = pageSock;
  pageSock = null;
  pageHub = '';
  s?.destroy();
}

module.exports = { serve, open, send, sendBin, close, release, stop, hubCount, chosen, TCP_PORT, UDP_PORT, MAGIC, frame, reader, _id: myId };
