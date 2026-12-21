<div align="center">
  <img src="logo.png" width="200" alt="Logo Apple Music">
</div>

# 🍎 Apple Music for Mac (Modern)

![hacs_badge](https://img.shields.io/badge/HACS-Custom-orange.svg)
![version](https://img.shields.io/badge/version-2026.12.2-blue.svg)
![maintained](https://img.shields.io/badge/Maintained%3F-yes-green.svg)
![platform](https://img.shields.io/badge/platform-macOS-lightgrey.svg)

A Home Assistant integration that bridges your Mac's Music app to your dashboard — playback control, live track info, HD album art, and AirPlay speaker detection.

---

## ✨ Features

- 🛠 **Full control** — Play, Pause, Next, Previous, seek, shuffle, repeat, mute
- 🔊 **Volume** — Precise control of Music.app volume
- 🖼 **Exact artwork** — Album art read straight from Music.app (iTunes lookup only as a checked fallback)
- 🎶 **Live info** — Track, Artist, Album, duration and position in real time
- 📡 **AirPlay speakers** — See active outputs and switch output from Home Assistant
- 📚 **Playlists** — Browse and play your Music.app playlists from Home Assistant
- ❤️ **Favorite** — Loved state of the current track is exposed as an attribute
- 🚀 **Local only** — Direct communication via a lightweight local server, no cloud

---

## 🛠 Installation

### 1. Mac companion server

The integration requires a small Node.js server running on your Mac that bridges Music.app over HTTP.

**Prerequisites:** Node.js installed on the Mac ([nodejs.org](https://nodejs.org) or `brew install node`)

```bash
# Create a folder for the server
mkdir ~/apple-music-bridge && cd ~/apple-music-bridge

# Copy server.js and package.json from this repo into that folder, then:
npm install
node server.js
# → "Apple Music bridge listening on :8181"
```

**Optional but recommended — shared token:** anyone on your local network
can otherwise control playback. Start the server with a secret token and
enter the same token in the Home Assistant config flow:

```bash
APPLE_MUSIC_BRIDGE_TOKEN=choose-a-secret node server.js
```

**macOS permission (required):**

Go to **System Settings → Privacy & Security → Automation** and enable **Music** under Terminal (or whichever app runs the server). Without this, every osascript call silently fails.

To verify: `osascript -e 'tell application "Music" to get name of current track'`

**Keep it running across reboots** using a launchd plist (`~/Library/LaunchAgents/`):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.apple-music-bridge</string>
    <key>ProgramArguments</key>
    <array>
        <string>/opt/homebrew/bin/node</string>
        <string>/Users/YOUR_USERNAME/apple-music-bridge/server.js</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
</dict>
</plist>
```

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.apple-music-bridge.plist
```

The Node path above is the Apple Silicon Homebrew path; on Intel Macs it is
usually `/usr/local/bin/node` (check with `which node`). To use the shared
token with launchd, add an `EnvironmentVariables` dict with
`APPLE_MUSIC_BRIDGE_TOKEN` to the plist.

### 2. Home Assistant integration (via HACS)

1. HACS → **Custom Repositories** → add `leguernadrian-boop/apple-music-mac-ha` → category: **Integration**
2. Install and **restart Home Assistant**
3. **Settings → Devices & Services → Add Integration** → search **Apple Music**
4. Enter your Mac's IP address and port `8181`

---

## 🔌 Server API reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/_ping` | Health check — called by HA during setup to verify connection |
| GET | `/now_playing` | Playback state, track info, volume, duration/position, shuffle/repeat/mute/loved, AirPlay devices |
| GET | `/playlists` | Names of your Music.app user playlists |
| GET | `/artwork` | Current track artwork (PNG/JPEG) read from Music.app, 404 if none |
| PUT | `/play` | Start playback |
| PUT | `/pause` | Pause playback |
| PUT | `/next` | Next track |
| PUT | `/previous` | Previous track |
| PUT | `/volume` | Set volume — body: `{ "level": 0–100 }` |
| PUT | `/seek` | Seek — body: `{ "position": <seconds> }` |
| PUT | `/shuffle` | Shuffle — body: `{ "enabled": true/false }` |
| PUT | `/repeat` | Repeat — body: `{ "mode": "off"/"one"/"all" }` |
| PUT | `/mute` | Mute — body: `{ "muted": true/false }` |
| PUT | `/favorite` | Love/unlove current track — body: `{ "loved": true/false }` |
| PUT | `/airplay` | Switch AirPlay output — body: `{ "name": "Kitchen" }` |
| PUT | `/play_playlist` | Play a playlist — body: `{ "name": "My Playlist" }` |

**`/now_playing` response:**
```json
{
  "player_state": "playing",
  "name": "Track Title",
  "artist": "Artist Name",
  "album": "Album Name",
  "volume": 75,
  "duration": 213.5,
  "position": 42.1,
  "shuffle": false,
  "repeat": "off",
  "muted": false,
  "loved": true,
  "speakers": ["Kitchen"],
  "airplay_devices": [
    { "name": "Kitchen", "active": true },
    { "name": "Living Room", "active": false }
  ]
}
```

`player_state` values: `"playing"` / `"paused"` / `"stopped"`

---

## 🤝 Credits

Developed by [@leguernadrian-boop](https://github.com/leguernadrian-boop), with contributions from [@matt-drazba](https://github.com/matt-drazba).  
Inspired by [opal](https://github.com/neonxsl/opal) by [@neonxsl](https://github.com/neonxsl) (MIT), which bridged Apple Music to Home Assistant's former iTunes integration, and by the need for a modern macOS integration for Home Assistant.
