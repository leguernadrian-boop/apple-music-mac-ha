"""The Apple Music for Mac integration."""

from __future__ import annotations

from homeassistant.config_entries import ConfigEntry
from homeassistant.const import CONF_HOST, CONF_PORT
from homeassistant.core import HomeAssistant

from .const import CONF_DEVICE_KEY

PLATFORMS = ["media_player"]


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Apple Music for Mac from a config entry."""
    # Freeze the entity/device identity at first setup, so a new IP address
    # (followed automatically through Bonjour) keeps the same entity.
    if CONF_DEVICE_KEY not in entry.data:
        key = f"{entry.data.get(CONF_HOST)}:{entry.data.get(CONF_PORT, 8181)}"
        hass.config_entries.async_update_entry(
            entry, data={**entry.data, CONF_DEVICE_KEY: key}
        )
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload a config entry."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
