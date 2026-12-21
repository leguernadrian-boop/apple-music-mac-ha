// Apple Music for Mac — companion server
// Runs on the Mac, bridges Music.app to Home Assistant via REST.
//
// Setup:
//   1. npm install
//   2. node server.js
//
// Optional but recommended on shared networks: require a shared token.
//   APPLE_MUSIC_BRIDGE_TOKEN=choose-a-secret node server.js
// Then enter the same token in the Home Assistant config flow. Clients must
// send it in the X-Bridge-Token header. Without the variable, no token is
// required (backwards compatible).
//
// The port can be changed with APPLE_MUSIC_BRIDGE_PORT (default 8181).
//
// macOS permission required:
//   System Settings → Privacy & Security → Automation → enable Music under
//   Terminal (or whichever app runs this server).
//   Test: osascript -e 'tell application "Music" to get name of current track'
//
// Endpoints consumed by the HA integration
// (custom_components/apple_music_mac/):
//   GET  /_ping         → { status: "ok" }  — used by config flow
//   GET  /now_playing   → { player_state, name, artist, album, volume,
//                           duration, position, shuffle, repeat, muted,
//                           loved, speakers, airplay_devices }
//   GET  /playlists     → { playlists: ["Name", ...] }
//   GET  /artwork       → image bytes (PNG/JPEG) of the current track's
//                         artwork, read from Music.app itself; 404 if none
//   PUT  /play | /pause | /next | /previous  (no body)
//   PUT  /volume        body: { "level": <number 0–100> }
//   PUT  /seek          body: { "position": <seconds> }
//   PUT  /shuffle       body: { "enabled": <bool> }
//   PUT  /repeat        body: { "mode": "off" | "one" | "all" }
//   PUT  /mute          body: { "muted": <bool> }
//   PUT  /favorite      body: { "loved": <bool, default true> }
//   PUT  /airplay       body: { "name": "<AirPlay device name>" }
//   PUT  /play_playlist body: { "name": "<playlist name>" }

const express = require('express');
const { execFile, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const app = express();
const PORT = parseInt(process.env.APPLE_MUSIC_BRIDGE_PORT, 10) || 8181;
const TOKEN = process.env.APPLE_MUSIC_BRIDGE_TOKEN || '';

app.use(express.json({ limit: '16kb' }));

function tokenMatches(provided) {
  if (!TOKEN) return true;
  if (typeof provided !== 'string') return false;
  const expected = Buffer.from(TOKEN);
  const actual = Buffer.from(provided);
  return expected.length === actual.length &&
    crypto.timingSafeEqual(expected, actual);
}

app.use((req, res, next) => {
  if (!tokenMatches(req.get('x-bridge-token'))) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  next();
});

// Run AppleScript without a shell: the script is passed as a single argument,
// so apostrophes (e.g. "AppleScript's text item delimiters") and any other
// quoting in the script cannot break the command.
function runAppleScript(script) {
  return new Promise((resolve, reject) => {
    execFile('osascript', ['-e', script], { timeout: 5000 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

// Escape a value for safe inclusion inside a double-quoted AppleScript
// string. Callers additionally validate names against the real device /
// playlist list before using them.
function appleScriptString(value) {
  return '"' + String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

async function runCommand(res, script, extra = {}) {
  try {
    await runAppleScript(script);
    return res.json({ status: 'ok', ...extra });
  } catch (err) {
    return res.status(502).json({ error: 'music_app_unreachable' });
  }
}

// Tab-separated fields, fixed-order scalars first and free-text metadata
// last, so quotes/tabs in metadata cannot shift the other fields.
const NOW_PLAYING_SCRIPT = `
tell application "Music"
    if it is running then
        set tState to player state as text
        set tVol to sound volume
        set tDuration to 0
        set tPosition to 0
        set tShuffle to false
        set tRepeat to "off"
        set tMuted to false
        set tLoved to false
        set tName to ""
        set tArtist to ""
        set tAlbum to ""
        try
            set tPosition to player position
        end try
        try
            set tShuffle to shuffle enabled
        end try
        try
            set tRepeat to song repeat as text
        end try
        try
            set tMuted to mute
        end try
        try
            set tName to name of current track
            set tArtist to artist of current track
            set tAlbum to album of current track
            set tDuration to duration of current track
        end try
        try
            set tLoved to loved of current track
        end try
        return tState & tab & tVol & tab & tDuration & tab & tPosition & tab & tShuffle & tab & tRepeat & tab & tMuted & tab & tLoved & tab & tName & tab & tArtist & tab & tAlbum
    else
        return "stopped"
    end if
end tell
`;

// One line per AirPlay device: "<name><tab>1" when active, "<name><tab>0"
// otherwise. Guarded by "if it is running" so polling never launches Music.
const AIRPLAY_SCRIPT = `
tell application "Music"
    if it is running then
        set out to {}
        repeat with dev in (get AirPlay devices)
            set flag to "0"
            try
                if current of dev is true then set flag to "1"
            end try
            set end of out to (name of dev) & tab & flag
        end repeat
        set AppleScript's text item delimiters to linefeed
        return out as text
    else
        return ""
    end if
end tell
`;

const PLAYLISTS_SCRIPT = `
tell application "Music"
    set out to {}
    repeat with pl in (get user playlists)
        set end of out to name of pl
    end repeat
    set AppleScript's text item delimiters to linefeed
    return out as text
end tell
`;

async function listAirPlayDevices() {
  const out = await runAppleScript(AIRPLAY_SCRIPT);
  return out.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const idx = line.lastIndexOf('\t');
    if (idx === -1) return { name: line, active: false };
    return { name: line.slice(0, idx), active: line.slice(idx + 1) === '1' };
  });
}

async function listPlaylists() {
  const out = await runAppleScript(PLAYLISTS_SCRIPT);
  return out.split('\n').map(s => s.trim()).filter(Boolean);
}

// Called by config_flow.py during HA setup to verify the server is reachable
// (and that the token, when configured, is accepted).
app.get('/_ping', (req, res) => res.json({ status: 'ok' }));

app.get('/now_playing', async (req, res) => {
  let trackOut;
  try {
    trackOut = await runAppleScript(NOW_PLAYING_SCRIPT);
  } catch (err) {
    return res.status(502).json({
      error: 'music_app_unreachable',
      player_state: 'stopped',
    });
  }

  const empty = {
    name: null, artist: null, album: null, volume: 0,
    duration: null, position: null, shuffle: false, repeat: 'off',
    muted: false, loved: false, speakers: [], airplay_devices: [],
  };
  const parts = trackOut.replace(/\r?\n$/, '').split('\t');
  if (parts.length < 11) {
    return res.json({ player_state: parts[0] || 'stopped', ...empty });
  }

  const [state, vol, duration, position, shuffle, repeat, muted, loved,
    name, artist] = parts;
  const album = parts.slice(10).join('\t');

  let airplayDevices = [];
  try {
    airplayDevices = await listAirPlayDevices();
  } catch (err) {
    airplayDevices = [];
  }

  const num = (v) => {
    const n = parseFloat(String(v).replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  };

  res.json({
    player_state: state,
    name: name || null,
    artist: artist || null,
    album: album || null,
    volume: parseInt(vol, 10) || 0,
    duration: num(duration),
    position: num(position),
    shuffle: shuffle === 'true',
    repeat: ['off', 'one', 'all'].includes(repeat) ? repeat : 'off',
    muted: muted === 'true',
    loved: loved === 'true',
    speakers: airplayDevices.filter(d => d.active).map(d => d.name),
    airplay_devices: airplayDevices,
  });
});

// Exact artwork of the current track, straight from Music.app (works for
// library and streamed tracks). Written to a private temp file by
// AppleScript, then sent as-is. Requests are serialised so two calls never
// write the same file at once.
const ARTWORK_FILE = path.join(os.tmpdir(),
  `apple-music-bridge-artwork-${process.pid}`);
let artworkQueue = Promise.resolve();

const ARTWORK_SCRIPT = `
tell application "Music"
    if it is not running then return "none"
    try
        set d to raw data of artwork 1 of current track
    on error
        return "none"
    end try
end tell
set fh to open for access (POSIX file ${appleScriptString(ARTWORK_FILE)}) with write permission
try
    set eof fh to 0
    write d to fh
    close access fh
on error errMsg
    try
        close access fh
    end try
    error errMsg
end try
return "ok"
`;

function imageType(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50) return 'image/png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8) return 'image/jpeg';
  return 'application/octet-stream';
}

app.get('/artwork', (req, res) => {
  artworkQueue = artworkQueue.then(async () => {
    try {
      const out = (await runAppleScript(ARTWORK_SCRIPT)).trim();
      if (out !== 'ok') {
        return res.status(404).json({ error: 'no_artwork' });
      }
      const buf = await fs.promises.readFile(ARTWORK_FILE);
      if (!buf.length) return res.status(404).json({ error: 'no_artwork' });
      res.set('Cache-Control', 'no-store');
      res.type(imageType(buf)).send(buf);
    } catch (err) {
      res.status(502).json({ error: 'music_app_unreachable' });
    }
  }).catch(() => {});
});

app.get('/playlists', async (req, res) => {
  try {
    res.json({ playlists: await listPlaylists() });
  } catch (err) {
    res.status(502).json({ error: 'music_app_unreachable' });
  }
});

const music = (cmd) => async (req, res) =>
  runCommand(res, `tell application "Music" to ${cmd}`);

app.put('/play', music('play'));
app.put('/pause', music('pause'));
app.put('/next', music('next track'));
app.put('/previous', music('previous track'));

app.put('/volume', async (req, res) => {
  const level = req.body ? req.body.level : undefined;
  if (typeof level !== 'number' || !Number.isFinite(level)) {
    return badRequest(res, 'level must be a number 0-100');
  }
  const lvl = Math.round(Math.max(0, Math.min(100, level)));
  return runCommand(res,
    `tell application "Music" to set sound volume to ${lvl}`,
    { volume: lvl });
});

app.put('/seek', async (req, res) => {
  const position = req.body ? req.body.position : undefined;
  if (typeof position !== 'number' || !Number.isFinite(position) ||
      position < 0) {
    return badRequest(res, 'position must be a number of seconds >= 0');
  }
  const pos = Math.round(position * 10) / 10;
  return runCommand(res,
    `tell application "Music" to set player position to ${pos}`,
    { position: pos });
});

app.put('/shuffle', async (req, res) => {
  const enabled = req.body ? req.body.enabled : undefined;
  if (typeof enabled !== 'boolean') {
    return badRequest(res, 'enabled must be a boolean');
  }
  return runCommand(res,
    `tell application "Music" to set shuffle enabled to ${enabled}`,
    { shuffle: enabled });
});

app.put('/repeat', async (req, res) => {
  const mode = req.body ? req.body.mode : undefined;
  if (!['off', 'one', 'all'].includes(mode)) {
    return badRequest(res, 'mode must be "off", "one" or "all"');
  }
  return runCommand(res,
    `tell application "Music" to set song repeat to ${mode}`,
    { repeat: mode });
});

app.put('/mute', async (req, res) => {
  const muted = req.body ? req.body.muted : undefined;
  if (typeof muted !== 'boolean') {
    return badRequest(res, 'muted must be a boolean');
  }
  return runCommand(res,
    `tell application "Music" to set mute to ${muted}`,
    { muted });
});

app.put('/favorite', async (req, res) => {
  const loved = req.body && req.body.loved !== undefined
    ? req.body.loved : true;
  if (typeof loved !== 'boolean') {
    return badRequest(res, 'loved must be a boolean');
  }
  return runCommand(res,
    `tell application "Music" to set loved of current track to ${loved}`,
    { loved });
});

app.put('/airplay', async (req, res) => {
  const name = req.body ? req.body.name : undefined;
  if (typeof name !== 'string' || !name) {
    return badRequest(res, 'name must be a non-empty string');
  }
  let devices;
  try {
    devices = await listAirPlayDevices();
  } catch (err) {
    return res.status(502).json({ error: 'music_app_unreachable' });
  }
  if (!devices.some(d => d.name === name)) {
    return res.status(404).json({ error: 'airplay_device_not_found' });
  }
  return runCommand(res,
    'tell application "Music" to set current AirPlay devices to ' +
    `{first AirPlay device whose name is ${appleScriptString(name)}}`,
    { airplay: name });
});

app.put('/play_playlist', async (req, res) => {
  const name = req.body ? req.body.name : undefined;
  if (typeof name !== 'string' || !name) {
    return badRequest(res, 'name must be a non-empty string');
  }
  let playlists;
  try {
    playlists = await listPlaylists();
  } catch (err) {
    return res.status(502).json({ error: 'music_app_unreachable' });
  }
  if (!playlists.includes(name)) {
    return res.status(404).json({ error: 'playlist_not_found' });
  }
  return runCommand(res,
    `tell application "Music" to play user playlist ${appleScriptString(name)}`,
    { playlist: name });
});

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

// Bonjour: announce the bridge so Home Assistant finds it by itself
// (and follows it if the Mac's IP address changes). Uses macOS's built-in
// dns-sd; launchd stops it together with the server.
const SERVICE_TYPE = '_apple-music-bridge._tcp';
const BRIDGE_ID = crypto.createHash('sha1')
  .update(`${os.hostname()}:${PORT}`).digest('hex').slice(0, 12);

function advertise() {
  if (process.platform !== 'darwin' ||
      process.env.APPLE_MUSIC_BRIDGE_NO_BONJOUR) return;
  const name = `Apple Music (${os.hostname().replace(/\.local$/, '')})`;
  const child = spawn('dns-sd', ['-R', name, SERVICE_TYPE, 'local',
    String(PORT), `id=${BRIDGE_ID}`, `auth=${TOKEN ? 1 : 0}`, 'v=1'],
  { stdio: 'ignore' });
  child.on('error', () => {});
  const stop = () => { try { child.kill(); } catch (e) { /* gone */ } };
  process.on('exit', stop);
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => { stop(); process.exit(0); });
  }
}

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Apple Music bridge listening on :${PORT}` +
      (TOKEN ? ' (token required)' : ''));
    advertise();
  });
}

module.exports = { app, tokenMatches, appleScriptString, BRIDGE_ID };
