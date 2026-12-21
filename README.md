<div align="center">
  <img src="logo.png" width="200" alt="Logo Apple Music">
</div>

# 🍎 Apple Music for Mac (Modern)

![hacs_badge](https://img.shields.io/badge/HACS-Custom-orange.svg)
![version](https://img.shields.io/badge/version-2026.12.3-blue.svg)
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
- 🔎 **Auto-discovery** — Home Assistant finds the Mac on its own (Bonjour) and follows IP changes

---

## 🛠 Installation

Two steps, about 3 minutes.

### 1. On the Mac — one command

Open **Terminal** and paste:

```bash
curl -fsSL https://raw.githubusercontent.com/leguernadrian-boop/apple-music-mac-ha/main/install.sh | bash
```

It checks Node.js (installs it with Homebrew if needed), installs the server
in `~/apple-music-bridge`, starts it as a background service that comes back
after every reboot, and prints your Mac's IP address. If macOS asks whether
**node** may control **Music**, click **OK**.

Want a shared token so only Home Assistant can control playback? Add `--token`:

```bash
curl -fsSL https://raw.githubusercontent.com/leguernadrian-boop/apple-music-mac-ha/main/install.sh | bash -s -- --token
```

The token is kept in the macOS Keychain, never in a file, and shown once for
Home Assistant. Run the same command again any time to update.

### 2. In Home Assistant — two clicks

[![Open in the Marketplace](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=leguernadrian-boop&repository=apple-music-mac-ha&category=integration)

Install, then **restart Home Assistant**.

Home Assistant then **finds your Mac by itself** (Bonjour): a notification
*“New devices discovered — Apple Music (your Mac)”* appears under
**Settings → Devices & services**. Click **Add**, done. No IP address to
type, and if your Mac's address changes later, Home Assistant follows it.

The token is asked only if you installed with `--token`. Prefer manual setup?
[![Add the integration](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=apple_music_mac)
with the IP address the installer printed and port `8181`.


### Uninstall

```bash
curl -fsSL https://raw.githubusercontent.com/leguernadrian-boop/apple-music-mac-ha/main/uninstall.sh | bash
```

The server folder goes to the Trash. Then remove the integration in Home Assistant.

<details>
<summary>Manual installation (advanced)</summary>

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

#### Home Assistant integration (via HACS)

1. HACS → **Custom Repositories** → add `leguernadrian-boop/apple-music-mac-ha` → category: **Integration**
2. Install and **restart Home Assistant**
3. **Settings → Devices & Services → Add Integration** → search **Apple Music**
4. Enter your Mac's IP address and port `8181`

---

</details>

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
