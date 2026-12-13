// OmniBeam for Windows and Linux: a paired phone works this computer's mouse, keyboard, sound and power
// (2026-12-11). The page (omnibeam.site, public/pcremote.js) asks only after the person on this computer allowed
// that phone; preload.js passes each command here (OmniBeamApp.pc), main.js checks it came from the app's own window.
//   Windows: one hidden PowerShell that stays open and reads commands, one a line (user32 mouse_event / keybd_event,
//   SendKeys for typing, LockWorkStation, SetSuspendState). Nothing to install.
//   Linux: xdotool for the mouse and keys (X11; on Wayland only sound and power work), pactl for the volume,
//   playerctl (else media keys) for music, loginctl lock-session and systemctl suspend.
//   Mac (2026-12-11): one hidden osascript (JavaScript for Automation) that stays open: CoreGraphics events for the
//   mouse, System Events for keys and typing (macOS asks once to allow OmniBeam in Privacy & Security,
//   Accessibility), AppleScript for the volume, Music and Spotify for play/pause, pmset to lock and sleep.
//   Not yet tried on a real Mac.
// Commands: { a: 'hi' } -> what works here; move {x, y}; click {b: 'l'|'r'|'m'}; down / up {b}; scroll {y};
// type {text}; key {k}; media {k: play|next|prev|volup|voldown|mute}; power {k: lock|sleep}.
// And (2026-12-13, phone as a game controller) kd / ku {k}: a game key (GAME) held down / let go; kr: let all go.
// And (2026-12-12, a tablet as a second screen) abs {x, y}: the pointer to that place on the desktop (main.js turns
// the tablet's tap on one screen into it).
// And (2026-12-11, public/phone.js, asked for by this computer's own page, not by a phone): media {k: pause} pauses
// whatever plays (only what plays), media {k: resume} plays those again: a paired phone is ringing, then the call ended.
// Windows: the system media sessions (Windows.Media.Control); Linux: playerctl.
const { spawn, execFile } = require('child_process');

const WIN = process.platform === 'win32';
const MAC = process.platform === 'darwin';
const KEYS = ['enter', 'backspace', 'esc', 'tab', 'left', 'right', 'up', 'down', 'home', 'end', 'pageup', 'pagedown', 'delete', 'space', 'copy', 'paste', 'undo', 'alttab', 'desktop', 'f5'];
const MEDIA = ['play', 'next', 'prev', 'volup', 'voldown', 'mute', 'pause', 'resume'];
// Game controller (2026-12-13, public/gamepad.js): keys held down and let go, as games need.
// name: [Windows virtual key, extended key flag, X11 keysym (xdotool), Mac key code]
const GAME = {
  up: [0x26, 1, 'Up', 126], down: [0x28, 1, 'Down', 125], left: [0x25, 1, 'Left', 123], right: [0x27, 1, 'Right', 124],
  w: [0x57, 0, 'w', 13], a: [0x41, 0, 'a', 0], s: [0x53, 0, 's', 1], d: [0x44, 0, 'd', 2],
  space: [0x20, 0, 'space', 49], enter: [0x0D, 0, 'Return', 36], shift: [0x10, 0, 'Shift_L', 56], ctrl: [0x11, 0, 'Control_L', 59],
  z: [0x5A, 0, 'z', 6], x: [0x58, 0, 'x', 7], c: [0x43, 0, 'c', 8], v: [0x56, 0, 'v', 9], q: [0x51, 0, 'q', 12], e: [0x45, 0, 'e', 14],
  j: [0x4A, 0, 'j', 38], k: [0x4B, 0, 'k', 40], l: [0x4C, 0, 'l', 37], i: [0x49, 0, 'i', 34], esc: [0x1B, 0, 'Escape', 53], tab: [0x09, 0, 'Tab', 48],
};
const held = new Set(); // game keys held down now (let go when the phone stops or goes)
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

// ---------- Windows ----------
const PS = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class OmniInput {
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int d, IntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, IntPtr e);
  [DllImport("user32.dll")] public static extern bool LockWorkStation();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static void Key(byte vk) { keybd_event(vk, 0, 0, IntPtr.Zero); keybd_event(vk, 0, 2, IntPtr.Zero); }
  public static void Combo(byte a, byte b) { keybd_event(a, 0, 0, IntPtr.Zero); Key(b); keybd_event(a, 0, 2, IntPtr.Zero); }
}
'@
$keys = @{ enter='{ENTER}'; backspace='{BACKSPACE}'; esc='{ESC}'; tab='{TAB}'; left='{LEFT}'; right='{RIGHT}'; up='{UP}'; down='{DOWN}'; home='{HOME}'; end='{END}'; pageup='{PGUP}'; pagedown='{PGDN}'; delete='{DELETE}'; space=' '; copy='^c'; paste='^v'; undo='^z'; f5='{F5}' }
[OmniInput]::SetProcessDPIAware() | Out-Null
$media = @{ play=0xB3; next=0xB0; prev=0xB1; volup=0xAF; voldown=0xAE; mute=0xAD }
$script:omniPaused = @()
function OmniAwait($op, $type) {
  try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $m = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation*' } | Select-Object -First 1
    $task = $m.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait(3000) | Out-Null
    return $task.Result
  } catch { return $null }
}
function OmniSessions() {
  try {
    $T = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $mgr = OmniAwait ($T::RequestAsync()) $T
    if ($mgr) { return @($mgr.GetSessions()) }
  } catch {}
  return @()
}
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $p = $line.Split(' ')
  switch ($p[0]) {
    'move' { [OmniInput]::mouse_event(1, [int]$p[1], [int]$p[2], 0, [IntPtr]::Zero) }
    'abs' { [OmniInput]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null }
    'down' { if ($p[1] -eq 'r') { [OmniInput]::mouse_event(8, 0, 0, 0, [IntPtr]::Zero) } elseif ($p[1] -eq 'm') { [OmniInput]::mouse_event(32, 0, 0, 0, [IntPtr]::Zero) } else { [OmniInput]::mouse_event(2, 0, 0, 0, [IntPtr]::Zero) } }
    'up' { if ($p[1] -eq 'r') { [OmniInput]::mouse_event(16, 0, 0, 0, [IntPtr]::Zero) } elseif ($p[1] -eq 'm') { [OmniInput]::mouse_event(64, 0, 0, 0, [IntPtr]::Zero) } else { [OmniInput]::mouse_event(4, 0, 0, 0, [IntPtr]::Zero) } }
    'scroll' { [OmniInput]::mouse_event(0x800, 0, 0, [int]$p[1], [IntPtr]::Zero) }
    'type' {
      $text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($p[1]))
      $safe = [regex]::Replace($text, '[+^%~(){}\[\]]', '{$0}') -replace "\r?\n", '{ENTER}'
      [System.Windows.Forms.SendKeys]::SendWait($safe)
    }
    'key' {
      if ($p[1] -eq 'alttab') { [OmniInput]::Combo(0x12, 0x09) }
      elseif ($p[1] -eq 'desktop') { [OmniInput]::Combo(0x5B, 0x44) }
      elseif ($keys.ContainsKey($p[1])) { [System.Windows.Forms.SendKeys]::SendWait($keys[$p[1]]) }
    }
    'kd' { [OmniInput]::keybd_event([byte]$p[1], 0, [uint32]$p[2], [IntPtr]::Zero) }
    'ku' { [OmniInput]::keybd_event([byte]$p[1], 0, ([uint32]$p[2] -bor 2), [IntPtr]::Zero) }
    'media' { if ($media.ContainsKey($p[1])) { [OmniInput]::Key([byte]$media[$p[1]]) } }
    'mpause' {
      $script:omniPaused = @()
      foreach ($s in (OmniSessions)) {
        if ($s.GetPlaybackInfo().PlaybackStatus -eq 'Playing') { OmniAwait ($s.TryPauseAsync()) ([bool]) | Out-Null; $script:omniPaused += $s.SourceAppUserModelId }
      }
    }
    'mresume' {
      foreach ($s in (OmniSessions)) { if ($script:omniPaused -contains $s.SourceAppUserModelId) { OmniAwait ($s.TryPlayAsync()) ([bool]) | Out-Null } }
      $script:omniPaused = @()
    }
    'lock' { [OmniInput]::LockWorkStation() | Out-Null }
    'sleep' { [System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false) | Out-Null }
  }
}
`;
let ps = null;
function shell() {
  if (ps && !ps.killed && ps.exitCode === null) return ps;
  const encoded = Buffer.from(PS, 'utf16le').toString('base64');
  ps = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
  ps.on('exit', () => { ps = null; });
  ps.on('error', () => { ps = null; });
  return ps;
}
function win(line) {
  const p = shell();
  if (p?.stdin?.writable) p.stdin.write(line + '\n');
}

// ---------- Linux ----------
const has = {};
function check(cmd, args) {
  if (cmd in has) return Promise.resolve(has[cmd]);
  return new Promise((resolve) => execFile(cmd, args, { timeout: 3000 }, (err) => resolve((has[cmd] = !err))));
}
const run = (cmd, args) => execFile(cmd, args, { timeout: 5000 }, () => {});
const WAYLAND = process.env.XDG_SESSION_TYPE === 'wayland' && !process.env.DISPLAY;
const XKEYS = { enter: 'Return', backspace: 'BackSpace', esc: 'Escape', tab: 'Tab', left: 'Left', right: 'Right', up: 'Up', down: 'Down', home: 'Home', end: 'End', pageup: 'Prior', pagedown: 'Next', delete: 'Delete', space: 'space', copy: 'ctrl+c', paste: 'ctrl+v', undo: 'ctrl+z', alttab: 'alt+Tab', desktop: 'super+d', f5: 'F5' };
const XMEDIA = { play: 'XF86AudioPlay', next: 'XF86AudioNext', prev: 'XF86AudioPrev', volup: 'XF86AudioRaiseVolume', voldown: 'XF86AudioLowerVolume', mute: 'XF86AudioMute' };
// Only the players that play are paused, and only those play again
let pausedPlayers = [];
const out = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { timeout: 3000 }, (err, stdout) => resolve(err ? '' : String(stdout))));
async function pauseLinux() {
  pausedPlayers = [];
  for (const name of (await out('playerctl', ['-l'])).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 10)) {
    if ((await out('playerctl', ['-p', name, 'status'])).trim() === 'Playing') { pausedPlayers.push(name); run('playerctl', ['-p', name, 'pause']); }
  }
}
async function resumeLinux() {
  for (const name of pausedPlayers) run('playerctl', ['-p', name, 'play']);
  pausedPlayers = [];
}
async function linux(cmd) {
  const xdo = !WAYLAND && (await check('xdotool', ['version']));
  const b = cmd.b === 'r' ? '3' : cmd.b === 'm' ? '2' : '1';
  switch (cmd.a) {
    case 'move': if (xdo) run('xdotool', ['mousemove_relative', '--', String(cmd.x), String(cmd.y)]); break;
    case 'abs': if (xdo) run('xdotool', ['mousemove', String(cmd.x), String(cmd.y)]); break;
    case 'click': if (xdo) run('xdotool', ['click', b]); break;
    case 'down': if (xdo) run('xdotool', ['mousedown', b]); break;
    case 'up': if (xdo) run('xdotool', ['mouseup', b]); break;
    case 'scroll': if (xdo) run('xdotool', ['click', '--repeat', String(Math.min(10, Math.max(1, Math.round(Math.abs(cmd.y) / 120)))), cmd.y > 0 ? '4' : '5']); break;
    case 'type': if (xdo) run('xdotool', ['type', '--delay', '2', '--', cmd.text]); break;
    case 'key': if (xdo) run('xdotool', ['key', XKEYS[cmd.k]]); break;
    case 'kd': case 'ku': if (xdo) run('xdotool', [cmd.a === 'kd' ? 'keydown' : 'keyup', GAME[cmd.k][2]]); break;
    case 'media':
      if (cmd.k === 'pause' || cmd.k === 'resume') {
        if (await check('playerctl', ['--version'])) await (cmd.k === 'pause' ? pauseLinux() : resumeLinux());
        break;
      }
      if (cmd.k === 'volup' || cmd.k === 'voldown' || cmd.k === 'mute') {
        if (await check('pactl', ['--version'])) run('pactl', cmd.k === 'mute' ? ['set-sink-mute', '@DEFAULT_SINK@', 'toggle'] : ['set-sink-volume', '@DEFAULT_SINK@', cmd.k === 'volup' ? '+5%' : '-5%']);
        else if (xdo) run('xdotool', ['key', XMEDIA[cmd.k]]);
      } else if (await check('playerctl', ['--version'])) run('playerctl', [cmd.k === 'play' ? 'play-pause' : cmd.k === 'next' ? 'next' : 'previous']);
      else if (xdo) run('xdotool', ['key', XMEDIA[cmd.k]]);
      break;
    case 'power':
      if (cmd.k === 'lock') run('loginctl', ['lock-session']);
      if (cmd.k === 'sleep') run('systemctl', ['suspend']);
      break;
  }
}

// ---------- Mac ----------
// Lines in: "move dx dy", "down l|r|m", "up l|r|m", "scroll dy", "type <base64>", "key <name>". Drags move with the
// button held (a held button makes moves "dragged" events, as macOS expects).
const JXA = String.raw`
ObjC.import('Foundation');
ObjC.import('CoreGraphics');
var se = Application('System Events');
var held = { l: false, r: false, m: false };
var KC = { enter: 36, backspace: 51, esc: 53, tab: 48, left: 123, right: 124, up: 126, down: 125, home: 115, end: 119, pageup: 116, pagedown: 121, delete: 117, space: 49, f5: 96 };
function here() { var e = $.CGEventCreate(null); return $.CGEventGetLocation(e); }
function post(type, pt, button) { var ev = $.CGEventCreateMouseEvent(null, type, pt, button); $.CGEventPost(0, ev); }
function handle(line) {
  var p = line.split(' ');
  var b = p[1] === 'r' ? 'r' : p[1] === 'm' ? 'm' : 'l';
  var btn = b === 'r' ? 1 : b === 'm' ? 2 : 0;
  if (p[0] === 'move') {
    var at = here();
    var pt = $.CGPointMake(at.x + Number(p[1]), at.y + Number(p[2]));
    if (held.l) post(6, pt, 0); else if (held.r) post(7, pt, 1); else if (held.m) post(27, pt, 2); else post(5, pt, 0);
  } else if (p[0] === 'abs') {
    var to = $.CGPointMake(Number(p[1]), Number(p[2]));
    if (held.l) post(6, to, 0); else post(5, to, 0);
  } else if (p[0] === 'down') { held[b] = true; post(b === 'r' ? 3 : b === 'm' ? 25 : 1, here(), btn); }
  else if (p[0] === 'up') { held[b] = false; post(b === 'r' ? 4 : b === 'm' ? 26 : 2, here(), btn); }
  else if (p[0] === 'scroll') { var n = Math.min(10, Math.max(1, Math.round(Math.abs(Number(p[1])) / 120))); for (var i = 0; i < n; i++) se.keyCode(Number(p[1]) > 0 ? 126 : 125); }
  else if (p[0] === 'type') { se.keystroke($.NSString.alloc.initWithDataEncoding($.NSData.alloc.initWithBase64EncodedStringOptions(p[1], 0), 4).js); }
  else if (p[0] === 'kd' || p[0] === 'ku') { $.CGEventPost(0, $.CGEventCreateKeyboardEvent(null, Number(p[1]), p[0] === 'kd')); }
  else if (p[0] === 'key') {
    var k = p[1];
    if (k === 'copy') se.keystroke('c', { using: 'command down' });
    else if (k === 'paste') se.keystroke('v', { using: 'command down' });
    else if (k === 'undo') se.keystroke('z', { using: 'command down' });
    else if (k === 'alttab') se.keyCode(48, { using: 'command down' });
    else if (k === 'desktop') se.keyCode(103);
    else if (KC[k] !== undefined) se.keyCode(KC[k]);
  }
}
var input = $.NSFileHandle.fileHandleWithStandardInput;
var buf = '';
while (true) {
  var data = input.availableData;
  if (!data || data.length === 0) break;
  buf += $.NSString.alloc.initWithDataEncoding(data, 4).js;
  var lines = buf.split('\n');
  buf = lines.pop();
  for (var i = 0; i < lines.length; i++) { try { if (lines[i]) handle(lines[i]); } catch (e) {} }
}
`;
let jxa = null;
function macLine(line) {
  if (!jxa || jxa.killed || jxa.exitCode !== null) {
    jxa = spawn('osascript', ['-l', 'JavaScript', '-e', JXA], { stdio: ['pipe', 'ignore', 'ignore'] });
    jxa.on('exit', () => { jxa = null; });
    jxa.on('error', () => { jxa = null; });
  }
  if (jxa?.stdin?.writable) jxa.stdin.write(line + '\n');
}
const apple = (script) => run('osascript', ['-e', script]);
// Music and Spotify, if open: what was playing is paused, and only that plays again
let pausedMac = [];
const MAC_PLAYERS = ['Music', 'Spotify'];
async function mac(cmd) {
  switch (cmd.a) {
    case 'move': macLine(`move ${cmd.x} ${cmd.y}`); break;
    case 'abs': macLine(`abs ${cmd.x} ${cmd.y}`); break;
    case 'click': macLine(`down ${cmd.b}`); macLine(`up ${cmd.b}`); break;
    case 'down': case 'up': macLine(`${cmd.a} ${cmd.b}`); break;
    case 'scroll': macLine(`scroll ${cmd.y}`); break;
    case 'type': macLine(`type ${Buffer.from(cmd.text, 'utf8').toString('base64')}`); break;
    case 'key': macLine(`key ${cmd.k}`); break;
    case 'kd': case 'ku': macLine(`${cmd.a} ${GAME[cmd.k][3]}`); break;
    case 'media':
      if (cmd.k === 'volup' || cmd.k === 'voldown') apple(`set volume output volume ((output volume of (get volume settings)) ${cmd.k === 'volup' ? '+' : '-'} 6)`);
      else if (cmd.k === 'mute') apple('set volume output muted (not (output muted of (get volume settings)))');
      else if (cmd.k === 'pause') {
        pausedMac = [];
        for (const p of MAC_PLAYERS) {
          if ((await out('osascript', ['-e', `if application "${p}" is running then tell application "${p}" to get player state as string`])).trim() === 'playing') { pausedMac.push(p); apple(`tell application "${p}" to pause`); }
        }
      } else if (cmd.k === 'resume') { for (const p of pausedMac) apple(`tell application "${p}" to play`); pausedMac = []; }
      else {
        const verb = cmd.k === 'play' ? 'playpause' : cmd.k === 'next' ? 'next track' : 'previous track';
        for (const p of MAC_PLAYERS) apple(`if application "${p}" is running then tell application "${p}" to ${verb}`);
      }
      break;
    case 'power':
      if (cmd.k === 'lock') run('pmset', ['displaysleepnow']);
      if (cmd.k === 'sleep') run('pmset', ['sleepnow']);
      break;
  }
}

// One command from the page. Returns what works here for 'hi', else { ok }.
async function pc(cmd) {
  if (!cmd || typeof cmd !== 'object' || typeof cmd.a !== 'string') return { ok: false };
  const a = cmd.a;
  if (a === 'hi') {
    if (WIN || MAC) return { ok: true, mouse: true, keys: true };
    const xdo = !WAYLAND && (await check('xdotool', ['version']));
    return { ok: true, mouse: xdo, keys: xdo, why: xdo ? '' : WAYLAND ? 'wayland' : 'xdotool' };
  }
  const c = { a };
  if (a === 'move') { c.x = clamp(cmd.x, -400, 400); c.y = clamp(cmd.y, -400, 400); if (!c.x && !c.y) return { ok: true }; }
  else if (a === 'abs') { c.x = clamp(cmd.x, -100000, 100000); c.y = clamp(cmd.y, -100000, 100000); }
  else if (a === 'click' || a === 'down' || a === 'up') c.b = ['l', 'r', 'm'].includes(cmd.b) ? cmd.b : 'l';
  else if (a === 'scroll') { c.y = clamp(cmd.y, -1200, 1200); if (!c.y) return { ok: true }; }
  else if (a === 'type') { c.text = String(cmd.text || '').slice(0, 500); if (!c.text) return { ok: true }; }
  else if (a === 'key') { if (!KEYS.includes(cmd.k)) return { ok: false }; c.k = cmd.k; }
  else if (a === 'kd' || a === 'ku') { if (!Object.prototype.hasOwnProperty.call(GAME, cmd.k)) return { ok: false }; c.k = cmd.k; if (a === 'kd') held.add(c.k); else held.delete(c.k); }
  else if (a === 'kr') { for (const k of [...held]) await pc({ a: 'ku', k }); return { ok: true }; }
  else if (a === 'media') { if (!MEDIA.includes(cmd.k)) return { ok: false }; c.k = cmd.k; }
  else if (a === 'power') { if (cmd.k !== 'lock' && cmd.k !== 'sleep') return { ok: false }; c.k = cmd.k; }
  else return { ok: false };
  if (MAC) { await mac(c); return { ok: true }; }
  if (!WIN) { await linux(c); return { ok: true }; }
  if (a === 'move') win(`move ${c.x} ${c.y}`);
  else if (a === 'abs') win(`abs ${c.x} ${c.y}`);
  else if (a === 'click') { win(`down ${c.b}`); win(`up ${c.b}`); }
  else if (a === 'down' || a === 'up') win(`${a} ${c.b}`);
  else if (a === 'scroll') win(`scroll ${c.y}`);
  else if (a === 'type') win(`type ${Buffer.from(c.text, 'utf8').toString('base64')}`);
  else if (a === 'key') win(`key ${c.k}`);
  else if (a === 'kd' || a === 'ku') win(`${a} ${GAME[c.k][0]} ${GAME[c.k][1]}`);
  else if (a === 'media') win(c.k === 'pause' ? 'mpause' : c.k === 'resume' ? 'mresume' : `media ${c.k}`);
  else if (a === 'power') win(c.k);
  return { ok: true };
}
function stop() { try { ps?.kill(); } catch {} ps = null; try { jxa?.kill(); } catch {} jxa = null; }

module.exports = { pc, stop, KEYS, MEDIA, GAME };
