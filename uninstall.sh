#!/bin/bash
# Apple Music for Mac — removes the companion server from this Mac.
#   curl -fsSL https://raw.githubusercontent.com/leguernadrian-boop/apple-music-mac-ha/main/uninstall.sh | bash
# The server folder and the plist go to the Trash (recoverable).
# The Keychain token is kept unless you pass --remove-token.

set -euo pipefail

LABEL="com.apple-music-bridge"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
INSTALL_DIR="$HOME/apple-music-bridge"

launchctl bootout "gui/$(id -u)/$LABEL" >/dev/null 2>&1 || true

to_trash() {
  [ -e "$1" ] || return 0
  local dest
  dest="$HOME/.Trash/$(basename "$1")"
  [ -e "$dest" ] && dest="$dest-$(date +%Y%m%d-%H%M%S)"
  mv "$1" "$dest"
  echo "  moved to Trash: $1"
}
to_trash "$PLIST"
to_trash "$INSTALL_DIR"

if [ "${1:-}" = "--remove-token" ]; then
  security delete-generic-password -s apple-music-bridge >/dev/null 2>&1 \
    && echo "  token removed from the Keychain" || true
fi

echo "✅ Apple Music bridge removed. Remove the integration in Home Assistant too (Settings → Devices & services)."
