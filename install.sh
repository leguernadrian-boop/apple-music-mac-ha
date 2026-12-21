#!/bin/bash
# Apple Music for Mac — one-line installer for the Mac companion server.
#
#   curl -fsSL https://raw.githubusercontent.com/leguernadrian-boop/apple-music-mac-ha/main/install.sh | bash
#
# Options (pass after "bash -s --"):
#   --token        generate a shared token, kept in the macOS Keychain
#   --port N       listen on port N instead of 8181
#
# Safe to run again: it updates the server in place and restarts it.

set -euo pipefail

REPO="leguernadrian-boop/apple-music-mac-ha"
BRANCH="main"
INSTALL_DIR="$HOME/apple-music-bridge"
LABEL="com.apple-music-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG_DIR="$HOME/Library/Logs/apple-music-bridge"
KEYCHAIN_SERVICE="apple-music-bridge"
PORT=8181
WANT_TOKEN=0

while [ $# -gt 0 ]; do
  case "$1" in
    --token) WANT_TOKEN=1 ;;
    --port) shift; PORT="${1:-}" ;;
    *) echo "Unknown option: $1" >&2; exit 1 ;;
  esac
  shift
done

if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1024 ] || [ "$PORT" -gt 65535 ]; then
  echo "✗ --port must be a number between 1024 and 65535" >&2; exit 1
fi

say()  { printf '\033[1m%s\033[0m\n' "$*"; }
ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
fail() { printf '  \033[31m✗\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = "Darwin" ] || fail "This installer runs on macOS only."

say "🍎 Apple Music for Mac — installing the companion server"

# 1. Node.js (>= 18)
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  if command -v brew >/dev/null 2>&1; then
    say "Installing Node.js with Homebrew…"
    brew install node
  else
    fail "Node.js is missing. Install it from https://nodejs.org (LTS), then run this command again."
  fi
fi
NODE_BIN="$(command -v node)"
NODE_MAJOR="$("$NODE_BIN" -p 'process.versions.node.split(".")[0]')"
[ "$NODE_MAJOR" -ge 18 ] || fail "Node.js $NODE_MAJOR is too old (18 or newer needed). Update it, then run this again."
ok "Node.js $("$NODE_BIN" -v) ($NODE_BIN)"

# 2. Server files (git checkout if present, else the branch tarball)
if [ -d "$INSTALL_DIR/.git" ] && command -v git >/dev/null 2>&1; then
  git -C "$INSTALL_DIR" pull -q --ff-only
else
  mkdir -p "$INSTALL_DIR"
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  curl -fsSL "https://codeload.github.com/$REPO/tar.gz/refs/heads/$BRANCH" -o "$TMP/src.tgz"
  tar -xzf "$TMP/src.tgz" -C "$TMP"
  SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"
  cp "$SRC/server.js" "$SRC/package.json" "$INSTALL_DIR/"
  [ -f "$SRC/package-lock.json" ] && cp "$SRC/package-lock.json" "$INSTALL_DIR/"
fi
(cd "$INSTALL_DIR" && npm install --omit=dev --no-audit --no-fund --silent)
"$NODE_BIN" --check "$INSTALL_DIR/server.js"
ok "Server installed in $INSTALL_DIR"

# 3. Optional shared token, stored in the Keychain (never in a file)
TOKEN_SHOWN=""
if [ "$WANT_TOKEN" -eq 1 ]; then
  if ! security find-generic-password -s "$KEYCHAIN_SERVICE" -w >/dev/null 2>&1; then
    TOKEN_SHOWN="$(openssl rand -hex 24)"
    security add-generic-password -U -a "$USER" -s "$KEYCHAIN_SERVICE" -w "$TOKEN_SHOWN"
    ok "Token created and stored in the Keychain"
  else
    ok "Token already in the Keychain (kept)"
  fi
fi

# 4. Background service (starts at login, restarts if it stops)
mkdir -p "$LOG_DIR" "$(dirname "$PLIST")"
launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true
# bootout returns before the old job is gone: wait, or bootstrap fails (error 5)
for _ in $(seq 1 20); do
  launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || break
  sleep 0.5
done
cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/zsh</string>
    <string>-c</string>
    <string>export APPLE_MUSIC_BRIDGE_PORT=$PORT; t=\$(security find-generic-password -s $KEYCHAIN_SERVICE -w 2&gt;/dev/null) &amp;&amp; export APPLE_MUSIC_BRIDGE_TOKEN="\$t"; exec "$NODE_BIN" "$INSTALL_DIR/server.js"</string>
  </array>
  <key>WorkingDirectory</key><string>$INSTALL_DIR</string>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>$LOG_DIR/out.log</string>
  <key>StandardErrorPath</key><string>$LOG_DIR/err.log</string>
</dict>
</plist>
EOF
plutil -lint -s "$PLIST"
if ! launchctl bootstrap "gui/$(id -u)" "$PLIST" 2>/dev/null; then
  sleep 2
  launchctl bootstrap "gui/$(id -u)" "$PLIST" \
    || fail "Could not start the background service (launchctl bootstrap)."
fi

for _ in 1 2 3 4 5 6 7 8 9 10; do
  curl -s -m 2 "http://127.0.0.1:$PORT/_ping" >/dev/null 2>&1 && break
  sleep 1
done
curl -s -m 2 "http://127.0.0.1:$PORT/_ping" >/dev/null 2>&1 \
  || fail "The server did not start. See $LOG_DIR/err.log"
ok "Server running on port $PORT (starts automatically with your Mac)"

# 5. Ask macOS for the Music permission now, while the user is here
open -g -a Music || true
sleep 2
HDR=()
if t="$(security find-generic-password -s "$KEYCHAIN_SERVICE" -w 2>/dev/null)"; then
  HDR=(-H "X-Bridge-Token: $t")
fi
curl -s -m 30 ${HDR[@]+"${HDR[@]}"} "http://127.0.0.1:$PORT/now_playing" >/dev/null 2>&1 || true
ok "If macOS asks whether node may control Music, click OK."

# 6. What to do in Home Assistant
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "your Mac's IP")"
echo
say "✅ Done on the Mac. Now in Home Assistant:"
echo "  1. Add the integration to the Marketplace (HACS), install it, restart Home Assistant:"
echo "     https://my.home-assistant.io/redirect/hacs_repository/?owner=leguernadrian-boop&repository=apple-music-mac-ha&category=integration"
echo "  2. Home Assistant finds this Mac by itself: Settings → Devices & services →"
echo "     \"Discovered: Apple Music\" → Add. (Manual setup: host $IP, port $PORT)"
if [ -n "$TOKEN_SHOWN" ]; then
  echo "     Token: $TOKEN_SHOWN"
  echo "     (shown once; read it again with: security find-generic-password -s $KEYCHAIN_SERVICE -w)"
fi
echo
echo "  Tip: reserve $IP for this Mac in your router (static DHCP lease)."
echo "  Uninstall: curl -fsSL https://raw.githubusercontent.com/$REPO/$BRANCH/uninstall.sh | bash"
