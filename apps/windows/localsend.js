// OmniBeam for Windows, Mac and Linux: works with the LocalSend app (2026-12-22), with LocalSend's open protocol v2
// (https://github.com/localsend/protocol). Off until turned on in the page (⋯ menu, LocalSend devices).
//  - Found: a UDP multicast "announce" (224.0.0.167:53317) at the start and every minute; LocalSend apps on the same
//    Wi-Fi answer with POST /api/localsend/v2/register (or a multicast answer), and announce themselves the same way.
//  - Receiving: a small HTTP server on port 53317 (protocol "http"). A LocalSend app first sends the list of files
//    (prepare-upload); the person here is asked in OmniBeam's own window (Accept / Decline) and only then can the
//    files come (upload, each with its own one-time token, only from the address that asked), into the save folder.
//  - Sending: the device's own HTTPS (or HTTP) server: prepare-upload, then each file. LocalSend's certificates are
//    made by the app itself, so the certificate isn't checked by a certificate authority; its SHA-256 must be the
//    fingerprint the device announced instead.
// Nothing goes through the internet or OmniBeam's server. Plain Node (no Electron), so it can be tested on its own.
'use strict';
const http = require('http');
const https = require('https');
const dgram = require('dgram');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = '/api/localsend/v2';
const TYPES = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.gif': 'image/gif', '.webp': 'image/webp', '.heic': 'image/heic', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.pdf': 'application/pdf', '.zip': 'application/zip', '.txt': 'text/plain', '.apk': 'application/vnd.android.package-archive' };
const cleanName = (name) => {
  const base = String(name || 'file').split(/[\\/]/).pop();
  return (base.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^\.+/, '_').slice(-180)) || 'file';
};
const freeName = (dir, name) => {
  const clean = cleanName(name);
  const ext = path.extname(clean), base = clean.slice(0, clean.length - ext.length);
  let p = path.join(dir, clean);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
};
const str = (v, n = 100) => String(v ?? '').replace(/[\x00-\x1f]/g, ' ').slice(0, n);
const ipv4 = (a) => String(a || '').replace(/^::ffff:/, '');

// opts: { alias, deviceModel, saveDir(), ask(from, files) -> Promise<boolean>, done(from, paths), port, multicast, log }
function create(opts) {
  const PORT = opts.port || 53317;
  const GROUP = opts.multicast || '224.0.0.167';
  const fingerprint = crypto.randomBytes(16).toString('hex');
  const devices = new Map(); // fingerprint -> { alias, deviceModel, deviceType, fingerprint, port, protocol, ip, seen }
  let server = null, udp = null, timer = null, on = false, why = '';
  let session = null; // the transfer coming in now: { id, ip, from, files: Map(id -> { name, size, token, done, path }), left, timer }
  const log = opts.log || (() => {});
  const info = () => ({ alias: opts.alias(), version: '2.1', deviceModel: opts.deviceModel || null, deviceType: 'desktop', fingerprint, port: PORT, protocol: 'http', download: false });

  function remember(o, ip) {
    if (!o || typeof o !== 'object' || typeof o.fingerprint !== 'string' || o.fingerprint === fingerprint) return null;
    const d = {
      alias: str(o.alias, 60) || 'LocalSend', deviceModel: o.deviceModel ? str(o.deviceModel, 40) : '', deviceType: o.deviceType ? str(o.deviceType, 20) : '',
      fingerprint: str(o.fingerprint, 200), port: Number(o.port) > 0 && Number(o.port) < 65536 ? Number(o.port) : 53317,
      protocol: o.protocol === 'http' ? 'http' : 'https', ip: ipv4(ip), seen: Date.now(),
    };
    devices.set(d.fingerprint, d);
    return d;
  }
  // A request to a device: { method, path, body (Buffer|stream), size, timeout } -> { status, json }
  function request(d, o) {
    return new Promise((resolve, reject) => {
      const lib = d.protocol === 'https' ? https : http;
      const body = Buffer.isBuffer(o.body) ? o.body : null;
      const req = lib.request({
        host: d.ip, port: d.port, path: o.path, method: o.method || 'POST', rejectUnauthorized: false, timeout: o.timeout || 15000,
        headers: { 'Content-Type': o.type || 'application/json', 'Content-Length': body ? body.length : o.size || 0 },
      }, (res) => {
        const parts = [];
        res.on('data', (c) => { if (parts.reduce((s, p) => s + p.length, 0) < 1e6) parts.push(c); });
        res.on('end', () => { let json = null; try { json = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch {} resolve({ status: res.statusCode, json }); });
      });
      // LocalSend's own certificate: its SHA-256 is the device's fingerprint
      if (d.protocol === 'https') {
        req.on('socket', (s) => s.once('secureConnect', () => {
          const raw = s.getPeerCertificate()?.raw;
          const sum = raw ? crypto.createHash('sha256').update(raw).digest('hex') : '';
          if (/^[0-9a-f]{64}$/i.test(d.fingerprint) && sum.toLowerCase() !== d.fingerprint.toLowerCase()) req.destroy(new Error('certificate'));
        }));
      }
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
      if (body) req.end(body);
      else if (o.body) o.body.pipe(req);
      else req.end();
    });
  }
  const json = (res, status, o) => {
    const b = o ? Buffer.from(JSON.stringify(o)) : Buffer.alloc(0);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': b.length });
    res.end(b);
  };
  const readJson = (req, max = 2e6) => new Promise((resolve) => {
    const parts = [];
    let n = 0;
    req.on('data', (c) => { n += c.length; if (n <= max) parts.push(c); });
    req.on('end', () => { try { resolve(n > max ? null : JSON.parse(Buffer.concat(parts).toString('utf8'))); } catch { resolve(null); } });
    req.on('error', () => resolve(null));
  });
  function endSession(s, ok) {
    if (session !== s) return;
    session = null;
    clearTimeout(s.timer);
    const saved = [];
    for (const f of s.files.values()) {
      if (f.done) saved.push(f.path);
      else if (f.part) { try { fs.unlinkSync(f.part); } catch {} }
    }
    if (ok || saved.length) opts.done?.(s.from, saved);
  }
  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const ip = ipv4(req.socket.remoteAddress);
    const p = url.pathname.replace('/api/localsend/v1/', `${API}/`);
    if (p === `${API}/info` && req.method === 'GET') return json(res, 200, info());
    if (p === `${API}/register` && req.method === 'POST') {
      remember(await readJson(req), ip);
      return json(res, 200, info());
    }
    if (p === `${API}/prepare-upload` && req.method === 'POST') {
      const body = await readJson(req);
      if (!body || typeof body.files !== 'object' || !body.files) return json(res, 400, { message: 'Invalid body' });
      if (session) return json(res, 409, { message: 'Blocked by another session' });
      const from = remember(body.info, ip) || { alias: str(body.info?.alias, 60) || 'LocalSend', ip };
      const list = Object.values(body.files).slice(0, 1000).filter((f) => f && typeof f.id === 'string').map((f) => ({ id: str(f.id, 200), name: cleanName(f.fileName), size: Math.max(0, Number(f.size) || 0) }));
      if (!list.length) return json(res, 204);
      const s = { id: crypto.randomUUID(), ip, from, files: new Map(), asking: true };
      session = s;
      let ok = false;
      try { ok = await opts.ask(from, list); } catch {}
      s.asking = false;
      if (!ok || session !== s) { if (session === s) session = null; return json(res, 403, { message: 'Rejected' }); }
      const dir = opts.saveDir();
      fs.mkdirSync(dir, { recursive: true });
      const tokens = {};
      for (const f of list) { const token = crypto.randomBytes(16).toString('hex'); s.files.set(f.id, { ...f, token, done: false }); tokens[f.id] = token; }
      // A transfer that stops coming for 10 minutes is ended
      s.timer = setTimeout(() => endSession(s, false), 10 * 60 * 1000);
      return json(res, 200, { sessionId: s.id, files: tokens });
    }
    if (p === `${API}/upload` && req.method === 'POST') {
      const s = session;
      const f = s && s.id === url.searchParams.get('sessionId') ? s.files.get(url.searchParams.get('fileId') || '') : null;
      if (!s || !url.searchParams.get('sessionId')) return json(res, 400, { message: 'Missing parameters' });
      if (!f || f.token !== url.searchParams.get('token') || ip !== s.ip || f.done) { req.resume(); return json(res, 403, { message: 'Invalid token or IP address' }); }
      clearTimeout(s.timer);
      s.timer = setTimeout(() => endSession(s, false), 10 * 60 * 1000);
      const dir = opts.saveDir();
      f.part = path.join(dir, `.${crypto.randomBytes(6).toString('hex')}.localsend-part`);
      const out = fs.createWriteStream(f.part);
      let n = 0, bad = false;
      req.on('data', (c) => { n += c.length; if (f.size && n > f.size) { bad = true; req.destroy(); } });
      req.pipe(out);
      out.on('finish', () => {
        if (bad || (f.size && n !== f.size)) { try { fs.unlinkSync(f.part); } catch {} f.part = null; return json(res, 400, { message: 'Size' }); }
        f.path = freeName(dir, f.name);
        try { fs.renameSync(f.part, f.path); } catch { return json(res, 500, { message: 'Could not save' }); }
        f.part = null;
        f.done = true;
        json(res, 200);
        if ([...s.files.values()].every((x) => x.done)) endSession(s, true);
      });
      out.on('error', () => json(res, 500, { message: 'Could not save' }));
      req.on('error', () => out.destroy());
      return;
    }
    if (p === `${API}/cancel` && req.method === 'POST') {
      if (session && session.id === url.searchParams.get('sessionId') && ip === session.ip) endSession(session, false);
      return json(res, 200);
    }
    json(res, 404, { message: 'Not found' });
  }

  function announce(isAnswer) {
    if (!udp) return;
    const msg = Buffer.from(JSON.stringify({ ...info(), announce: !isAnswer, announcement: !isAnswer }));
    udp.send(msg, PORT, GROUP, () => {});
  }
  function startUdp() {
    udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    udp.on('error', (e) => log('udp', e.message));
    udp.on('message', (buf, rinfo) => {
      let o = null;
      try { o = JSON.parse(buf.toString('utf8')); } catch { return; }
      const d = remember(o, rinfo.address);
      if (!d || !(o.announce || o.announcement)) return;
      // Answer: tell it about this computer by HTTP, else by multicast
      request(d, { path: `${API}/register`, body: Buffer.from(JSON.stringify(info())), timeout: 4000 }).then((r) => { if (r.json) remember(r.json, d.ip); }, () => announce(true));
    });
    udp.bind(PORT, () => {
      for (const list of Object.values(os.networkInterfaces())) {
        for (const a of list || []) if (a.family === 'IPv4' && !a.internal) { try { udp.addMembership(GROUP, a.address); } catch {} }
      }
      try { udp.addMembership(GROUP); } catch {}
      try { udp.setMulticastTTL(4); } catch {}
      announce(false);
    });
  }
  async function start() {
    if (on) return status();
    on = true;
    why = '';
    server = http.createServer((req, res) => { handle(req, res).catch(() => { try { json(res, 500); } catch {} }); });
    await new Promise((resolve) => {
      server.once('error', (e) => { why = e.code === 'EADDRINUSE' ? 'port' : 'error'; server = null; resolve(); });
      server.listen(PORT, '0.0.0.0', resolve);
    });
    try { startUdp(); } catch (e) { log('udp', e.message); }
    timer = setInterval(() => {
      announce(false);
      for (const [k, d] of devices) if (Date.now() - d.seen > 5 * 60 * 1000) devices.delete(k);
    }, 60 * 1000);
    return status();
  }
  function stop() {
    on = false;
    clearInterval(timer);
    try { server?.close(); } catch {}
    try { udp?.close(); } catch {}
    server = udp = null;
    if (session) endSession(session, false);
    devices.clear();
    return status();
  }
  function status() {
    return { on, why, alias: opts.alias(), fingerprint, devices: [...devices.values()].sort((a, b) => a.alias.localeCompare(b.alias)).map((d) => ({ alias: d.alias, deviceModel: d.deviceModel, deviceType: d.deviceType, fingerprint: d.fingerprint })) };
  }
  // Files from this computer to a LocalSend device: { ok, n } or { ok: false, why: declined | busy | error }
  async function send(fp, paths, progress = () => {}) {
    const d = devices.get(fp);
    if (!d) return { ok: false, why: 'gone' };
    const files = {};
    const byId = {};
    for (const p of paths.slice(0, 1000)) {
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (!st.isFile()) continue;
      const id = crypto.randomUUID();
      files[id] = { id, fileName: path.basename(p), size: st.size, fileType: TYPES[path.extname(p).toLowerCase()] || 'application/octet-stream', sha256: null, preview: null, metadata: { modified: st.mtime.toISOString() } };
      byId[id] = { p, size: st.size };
    }
    if (!Object.keys(files).length) return { ok: false, why: 'none' };
    let prep;
    try { prep = await request(d, { path: `${API}/prepare-upload`, body: Buffer.from(JSON.stringify({ info: info(), files })), timeout: 3 * 60 * 1000 }); } catch { return { ok: false, why: 'error' }; }
    if (prep.status === 204) return { ok: true, n: 0 };
    if (prep.status === 403) return { ok: false, why: 'declined' };
    if (prep.status === 409) return { ok: false, why: 'busy' };
    if (prep.status !== 200 || !prep.json?.sessionId || typeof prep.json.files !== 'object') return { ok: false, why: 'error' };
    const total = Object.values(byId).reduce((s, f) => s + f.size, 0) || 1;
    let sent = 0, n = 0;
    for (const [id, token] of Object.entries(prep.json.files)) {
      const f = byId[id];
      if (!f) continue;
      const stream = fs.createReadStream(f.p);
      stream.on('data', (c) => { sent += c.length; progress(sent / total); });
      const q = `?sessionId=${encodeURIComponent(prep.json.sessionId)}&fileId=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`;
      try {
        const r = await request(d, { path: `${API}/upload${q}`, body: stream, size: f.size, type: 'application/octet-stream', timeout: 60 * 1000 });
        if (r.status !== 200) throw new Error(String(r.status));
        n++;
      } catch {
        request(d, { path: `${API}/cancel?sessionId=${encodeURIComponent(prep.json.sessionId)}`, timeout: 4000 }).catch(() => {});
        return { ok: false, why: 'error', n };
      }
    }
    return { ok: true, n };
  }
  return { start, stop, status, send, info, remember, get on() { return on; } };
}

module.exports = { create, cleanName };
