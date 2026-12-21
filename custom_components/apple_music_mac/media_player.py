"""Media player platform for the Apple Music for Mac integration."""

from __future__ import annotations

import hashlib
import logging
import re
import unicodedata

import requests
from homeassistant.components.media_player import (
    BrowseMedia,
    MediaClass,
    MediaPlayerEntity,
    MediaPlayerEntityFeature,
    MediaType,
)
from homeassistant.const import STATE_OFF, STATE_PAUSED, STATE_PLAYING
from homeassistant.helpers.device_registry import DeviceInfo
from homeassistant.util import dt as dt_util

from .const import CONF_DEVICE_KEY, CONF_TOKEN, DOMAIN

_LOGGER = logging.getLogger(__name__)

TIMEOUT = 5
REPEAT_MODES = ("off", "one", "all")


async def async_setup_entry(hass, config_entry, async_add_entities):
    """Set up the media player from a config entry."""
    async_add_entities(
        [
            AppleMusicModern(
                config_entry.data.get("host"),
                config_entry.data.get("port", 8181),
                config_entry.data.get(CONF_TOKEN, ""),
                config_entry.data.get(CONF_DEVICE_KEY),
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
        | MediaPlayerEntityFeature.VOLUME_MUTE
        | MediaPlayerEntityFeature.SEEK
        | MediaPlayerEntityFeature.SHUFFLE_SET
        | MediaPlayerEntityFeature.REPEAT_SET
        | MediaPlayerEntityFeature.SELECT_SOURCE
        | MediaPlayerEntityFeature.PLAY_MEDIA
        | MediaPlayerEntityFeature.BROWSE_MEDIA
    )

    def __init__(self, host, port, token="", device_key=None):
        self._url = f"http://{host}:{port}"
        self._headers = {"X-Bridge-Token": token} if token else {}
        key = device_key or f"{host}:{port}"
        self._attr_unique_id = "apple_music_mac_" + key.replace(":", "_")
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, key)},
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
        self._airplay_devices: list[dict] = []
        self._image_url = None
        self._artwork_key = None
        self._volume = 0.0
        self._muted = False
        self._duration = None
        self._position = None
        self._position_updated_at = None
        self._shuffle = False
        self._repeat = "off"
        self._loved = False

    @property
    def available(self):
        return self._available

    @property
    def state(self):
        return self._state

    @property
    def media_content_type(self):
        return MediaType.MUSIC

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
    def media_duration(self):
        return self._duration

    @property
    def media_position(self):
        return self._position

    @property
    def media_position_updated_at(self):
        return self._position_updated_at

    @property
    def volume_level(self):
        return self._volume

    @property
    def is_volume_muted(self):
        return self._muted

    @property
    def shuffle(self):
        return self._shuffle

    @property
    def repeat(self):
        return self._repeat

    @property
    def source(self):
        """First currently active AirPlay output, when reported."""
        return self._speakers[0] if self._speakers else None

    @property
    def source_list(self):
        """All AirPlay outputs the Mac can see."""
        return [d.get("name") for d in self._airplay_devices if d.get("name")]

    @property
    def extra_state_attributes(self):
        return {
            "airplay_speakers": self._speakers,
            "loved": self._loved,
        }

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
            self._set_artwork_url(new_artist, new_title, new_album)

        self._title = new_title
        self._artist = new_artist
        self._album = new_album
        self._speakers = data.get("speakers") or []
        self._airplay_devices = data.get("airplay_devices") or [
            {"name": name, "active": True} for name in self._speakers
        ]
        self._muted = bool(data.get("muted"))
        self._shuffle = bool(data.get("shuffle"))
        repeat = data.get("repeat")
        self._repeat = repeat if repeat in REPEAT_MODES else "off"
        self._loved = bool(data.get("loved"))
        self._duration = data.get("duration")
        self._position = data.get("position")
        self._position_updated_at = (
            dt_util.utcnow() if self._position is not None else None
        )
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

    def _set_artwork_url(self, artist, title, album):
        """Point the image at the bridge's /artwork for this track.

        The query string only changes with the track, so Home Assistant's
        image cache refreshes exactly when the song changes.
        """
        if not title:
            self._image_url = None
            return
        key = "\x1f".join(part or "" for part in (artist, title, album))
        digest = hashlib.sha1(key.encode("utf-8")).hexdigest()[:16]
        self._image_url = f"{self._url}/artwork?track={digest}"

    async def async_get_media_image(self):
        """Fetch the artwork ourselves so the bridge token is sent."""
        if self._image_url is None:
            return None, None
        return await self.hass.async_add_executor_job(self._get_artwork)

    def _get_artwork(self):
        """Exact artwork from Music.app, else a checked iTunes lookup."""
        try:
            response = requests.get(
                self._image_url, headers=self._headers, timeout=TIMEOUT
            )
            if response.status_code == 200 and response.content:
                return (
                    response.content,
                    response.headers.get("Content-Type", "image/png"),
                )
        except requests.RequestException as err:
            _LOGGER.debug("Bridge artwork failed: %s", err)

        url = self._itunes_artwork_url(self._artist, self._title)
        if not url:
            return None, None
        try:
            response = requests.get(url, timeout=TIMEOUT)
            if response.status_code == 200 and response.content:
                return (
                    response.content,
                    response.headers.get("Content-Type", "image/jpeg"),
                )
        except requests.RequestException as err:
            _LOGGER.debug("iTunes artwork download failed: %s", err)
        return None, None

    @staticmethod
    def _normalize(text):
        text = unicodedata.normalize("NFKD", text or "")
        text = "".join(c for c in text if not unicodedata.combining(c))
        return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()

    def _itunes_artwork_url(self, artist, title):
        """Fallback: search iTunes and keep only a result that matches."""
        if not artist or not title:
            return None
        params = {
            "term": f"{artist} {title}",
            "media": "music",
            "entity": "song",
            "limit": 25,
        }
        country = getattr(getattr(self.hass, "config", None), "country", None)
        if country:
            params["country"] = country
        try:
            response = requests.get(
                "https://itunes.apple.com/search", params=params, timeout=TIMEOUT
            )
            results = response.json().get("results") or []
        except (requests.RequestException, ValueError) as err:
            _LOGGER.debug("Artwork lookup failed: %s", err)
            return None

        want_title = self._normalize(title)
        want_artist = self._normalize(artist)
        best = None
        for item in results:
            if not item.get("artworkUrl100"):
                continue
            got_title = self._normalize(item.get("trackName"))
            got_artist = self._normalize(item.get("artistName"))
            artist_ok = bool(got_artist) and (
                got_artist in want_artist or want_artist in got_artist
            )
            if got_title == want_title and artist_ok:
                best = item
                break
        if best is None:
            return None
        return best["artworkUrl100"].replace("100x100", "600x600")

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

    def _fetch_playlists(self):
        try:
            response = requests.get(
                f"{self._url}/playlists", headers=self._headers, timeout=TIMEOUT
            )
            response.raise_for_status()
            return response.json().get("playlists") or []
        except (requests.RequestException, ValueError) as err:
            _LOGGER.warning("Apple Music playlists lookup failed: %s", err)
            return []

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

    def mute_volume(self, mute):
        self._command("/mute", {"muted": bool(mute)})
        self._muted = bool(mute)

    def media_seek(self, position):
        position = max(0.0, float(position))
        self._command("/seek", {"position": position})
        self._position = position
        self._position_updated_at = dt_util.utcnow()

    def set_shuffle(self, shuffle):
        self._command("/shuffle", {"enabled": bool(shuffle)})
        self._shuffle = bool(shuffle)

    def set_repeat(self, repeat):
        mode = str(getattr(repeat, "value", repeat))
        if mode not in REPEAT_MODES:
            _LOGGER.warning("Unsupported repeat mode: %s", repeat)
            return
        self._command("/repeat", {"mode": mode})
        self._repeat = mode

    def select_source(self, source):
        self._command("/airplay", {"name": source})

    def play_media(self, media_type, media_id, **kwargs):
        """Play a playlist by name (as listed by browse_media)."""
        name = str(media_id)
        if name.startswith("playlist:"):
            name = name[len("playlist:"):]
        self._command("/play_playlist", {"name": name})

    async def async_browse_media(self, media_content_type=None, media_content_id=None):
        """List the user's Music.app playlists."""
        playlists = await self.hass.async_add_executor_job(self._fetch_playlists)
        children = [
            BrowseMedia(
                media_class=MediaClass.PLAYLIST,
                media_content_id=f"playlist:{name}",
                media_content_type=MediaType.PLAYLIST,
                title=name,
                can_play=True,
                can_expand=False,
            )
            for name in playlists
        ]
        return BrowseMedia(
            media_class=MediaClass.DIRECTORY,
            media_content_id="playlists",
            media_content_type=MediaType.PLAYLIST,
            title="Playlists",
            can_play=False,
            can_expand=True,
            children=children,
            children_media_class=MediaClass.PLAYLIST,
        )
