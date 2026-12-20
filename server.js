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
//   GET  /_ping        → { status: "ok" }  — used by config flow
//   GET  /now_playing  → { player_state, name, artist, album, volume,
//                          speakers }
//   PUT  /play | /pause | /next | /previous  (no body)
//   PUT  /volume       body: { "level": <number 0–100> }

const express = require('express');
const { execFile } = require('child_process');
const crypto = require('crypto');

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

// Returns tab-separated fields so that quotes/backslashes in track metadata
// cannot corrupt the payload (avoids hand-building JSON inside AppleScript).
const NOW_PLAYING_SCRIPT = `
tell application "Music"
    if it is running then
        set tState to player state as text
        set tVol to sound volume
        set tName to ""
        set tArtist to ""
        set tAlbum to ""
        try
            set tName to name of current track
            set tArtist to artist of current track
            set tAlbum to album of current track
        end try
        return tState & tab & tVol & tab & tName & tab & tArtist & tab & tAlbum
    else
        return "stopped"
    end if
end tell
`;

// Returns one active AirPlay output device name per line. Guarded by
// "if it is running" so polling never launches Music.app.
const SPEAKERS_SCRIPT = `
tell application "Music"
    if it is running then
        set d to {}
        repeat with dev in (get AirPlay devices)
            if current of dev is true then set end of d to name of dev
        end repeat
        set AppleScript's text item delimiters to linefeed
        return d as text
    else
        return ""
    end if
end tell
`;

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

  const parts = trackOut.replace(/\r?\n$/, '').split('\t');
  if (parts.length < 5) {
    return res.json({
      player_state: parts[0] || 'stopped',
      name: null,
      artist: null,
      album: null,
      volume: 0,
      speakers: [],
    });
  }

  // The first four fields are fixed; anything beyond belongs to the album,
  // so a tab inside metadata cannot shift the other fields.
  const [state, vol, name, artist] = parts;
  const album = parts.slice(4).join('\t');

  let speakers = [];
  try {
    const spkOut = await runAppleScript(SPEAKERS_SCRIPT);
    speakers = spkOut.split('\n').map(s => s.trim()).filter(Boolean);
  } catch (err) {
    speakers = [];
  }

  res.json({
    player_state: state,
    name: name || null,
    artist: artist || null,
    album: album || null,
    volume: parseInt(vol, 10) || 0,
    speakers,
  });
});

const music = (cmd) => async (req, res) => {
  try {
    await runAppleScript(`tell application "Music" to ${cmd}`);
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(502).json({ error: 'music_app_unreachable' });
  }
};

app.put('/play', music('play'));
app.put('/pause', music('pause'));
app.put('/next', music('next track'));
app.put('/previous', music('previous track'));

app.put('/volume', async (req, res) => {
  const level = req.body ? req.body.level : undefined;
  if (typeof level !== 'number' || !Number.isFinite(level)) {
    return res.status(400).json({ error: 'level must be a number 0-100' });
  }
  const lvl = Math.round(Math.max(0, Math.min(100, level)));
  try {
    await runAppleScript(
      `tell application "Music" to set sound volume to ${lvl}`);
    res.json({ status: 'ok', volume: lvl });
  } catch (err) {
    res.status(502).json({ error: 'music_app_unreachable' });
  }
});

app.use((req, res) => res.status(404).json({ error: 'not_found' }));

if (require.main === module) {
  app.listen(PORT, () =>
    console.log(`Apple Music bridge listening on :${PORT}` +
      (TOKEN ? ' (token required)' : '')));
}

module.exports = { app, tokenMatches };
