"""Media player platform for the Apple Music for Mac integration."""

from __future__ import annotations

import logging
import urllib.parse

import requests
from homeassistant.components.media_player import (
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
)
from homeassistant.const import STATE_OFF, STATE_PAUSED, STATE_PLAYING
from homeassistant.helpers.device_registry import DeviceInfo

from .const import CONF_TOKEN, DOMAIN

_LOGGER = logging.getLogger(__name__)

TIMEOUT = 5


async def async_setup_entry(hass, config_entry, async_add_entities):
    """Set up the media player from a config entry."""
    async_add_entities(
        [
            AppleMusicModern(
                config_entry.data.get("host"),
                config_entry.data.get("port", 8181),
                config_entry.data.get(CONF_TOKEN, ""),
            )
        ]
    )


class AppleMusicModern(MediaPlayerEntity):
    """Representation of Music.app on a Mac, via the companion server."""

    _attr_name = "Apple Music Mac"
    _attr_supported_features = (
        MediaPlayerEntityFeature.PLAY
        | MediaPlayerEntityFeature.PAUSE
        | MediaPlayerEntityFeature.NEXT_TRACK
        | MediaPlayerEntityFeature.PREVIOUS_TRACK
        | MediaPlayerEntityFeature.VOLUME_SET
    )

    def __init__(self, host, port, token=""):
        self._url = f"http://{host}:{port}"
        self._headers = {"X-Bridge-Token": token} if token else {}
        self._attr_unique_id = f"apple_music_mac_{host}_{port}"
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{host}:{port}")},
            name="Apple Music Mac",
            manufacturer="Apple",
            model="Music.app (macOS)",
        )
        self._state = STATE_OFF
        self._available = False
        self._title = None
        self._artist = None
        self._album = None
        self._speakers: list[str] = []
        self._image_url = None
        self._artwork_key = None
        self._volume = 0.0

    @property
    def available(self):
        return self._available

    @property
    def state(self):
        return self._state

    @property
    def media_title(self):
        return self._title

    @property
    def media_artist(self):
        return self._artist

    @property
    def media_album_name(self):
        return self._album

    @property
    def media_image_url(self):
        return self._image_url

    @property
    def volume_level(self):
        return self._volume

    @property
    def source(self):
        """Currently active AirPlay outputs, when the server reports them."""
        return ", ".join(self._speakers) if self._speakers else None

    @property
    def extra_state_attributes(self):
        return {"airplay_speakers": self._speakers}

    def update(self):
        try:
            response = requests.get(
                f"{self._url}/now_playing", headers=self._headers, timeout=TIMEOUT
            )
            response.raise_for_status()
            data = response.json()
        except (requests.RequestException, ValueError) as err:
            if self._available:
                _LOGGER.warning("Apple Music bridge unreachable: %s", err)
            self._available = False
            self._state = STATE_OFF
            return

        self._available = True
        new_title = data.get("name")
        new_artist = data.get("artist")
        new_album = data.get("album")

        artwork_key = (new_artist, new_title, new_album)
        if artwork_key != self._artwork_key:
            self._artwork_key = artwork_key
            self._fetch_artwork(new_artist, new_title, new_album)

        self._title = new_title
        self._artist = new_artist
        self._album = new_album
        self._speakers = data.get("speakers") or []
        try:
            self._volume = max(0.0, min(1.0, float(data.get("volume", 0)) / 100))
        except (TypeError, ValueError):
            self._volume = 0.0

        state = data.get("player_state")
        if state == "playing":
            self._state = STATE_PLAYING
        elif state == "paused":
            self._state = STATE_PAUSED
        else:
            self._state = STATE_OFF

    def _fetch_artwork(self, artist, title, album):
        """Look up HD artwork on the iTunes Search API."""
        self._image_url = None
        if not artist or not title:
            return
        try:
            term = urllib.parse.quote(
                " ".join(part for part in (artist, album, title) if part)
            )
            response = requests.get(
                f"https://itunes.apple.com/search?term={term}&limit=1&media=music",
                timeout=TIMEOUT,
            )
            results = response.json().get("results") or []
            if results and results[0].get("artworkUrl100"):
                self._image_url = results[0]["artworkUrl100"].replace(
                    "100x100", "600x600"
                )
        except (requests.RequestException, ValueError) as err:
            _LOGGER.debug("Artwork lookup failed: %s", err)

    def _command(self, path, payload=None):
        try:
            response = requests.put(
                f"{self._url}{path}",
                headers=self._headers,
                json=payload,
                timeout=TIMEOUT,
            )
            response.raise_for_status()
        except requests.RequestException as err:
            _LOGGER.warning("Apple Music command %s failed: %s", path, err)

    def media_play(self):
        self._command("/play")

    def media_pause(self):
        self._command("/pause")

    def media_next_track(self):
        self._command("/next")

    def media_previous_track(self):
        self._command("/previous")

    def set_volume_level(self, volume):
        volume = max(0.0, min(1.0, volume))
        self._command("/volume", {"level": round(volume * 100)})
        self._volume = volume
