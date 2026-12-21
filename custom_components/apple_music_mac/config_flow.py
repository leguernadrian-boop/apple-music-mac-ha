"""Config flow for the Apple Music for Mac integration.

The Mac bridge announces itself on the network with Bonjour
(_apple-music-bridge._tcp), so Home Assistant offers it on its own: one
click to confirm, and the token only if the bridge asks for one. When the
Mac's IP address changes, the discovery updates the existing entry.
Manual setup (host + port) is still available.
"""

from __future__ import annotations

import requests
import voluptuous as vol
from homeassistant import config_entries
from homeassistant.const import CONF_HOST, CONF_PORT

from .const import CONF_TOKEN, DOMAIN

DEFAULT_PORT = 8181


def _check_connection(host: str, port: int, token: str) -> str | None:
    """Return an error key if the bridge cannot be reached, else None."""
    headers = {"X-Bridge-Token": token} if token else {}
    try:
        response = requests.get(
            f"http://{host}:{port}/_ping", headers=headers, timeout=5
        )
    except requests.RequestException:
        return "cannot_connect"
    if response.status_code == 401:
        return "invalid_auth"
    if response.status_code != 200:
        return "cannot_connect"
    return None


def _format_host(host: str) -> str:
    """Bracket an IPv6 literal so it can sit in a URL."""
    return f"[{host}]" if ":" in host and not host.startswith("[") else host


class AppleMusicFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle the Apple Music for Mac config flow."""

    VERSION = 1

    def __init__(self) -> None:
        self._host: str | None = None
        self._port: int = DEFAULT_PORT
        self._name: str = "Apple Music Mac"
        self._needs_token = False

    async def async_step_user(self, user_input=None):
        """Manual setup: host, port and optional token."""
        errors: dict[str, str] = {}
        if user_input is not None:
            host = user_input[CONF_HOST].strip()
            port = user_input[CONF_PORT]
            token = (user_input.get(CONF_TOKEN) or "").strip()

            await self.async_set_unique_id(f"{host}:{port}")
            self._abort_if_unique_id_configured()

            error = await self.hass.async_add_executor_job(
                _check_connection, host, port, token
            )
            if error is None:
                return self.async_create_entry(
                    title="Apple Music Mac",
                    data={CONF_HOST: host, CONF_PORT: port, CONF_TOKEN: token},
                )
            errors["base"] = error

        return self.async_show_form(
            step_id="user",
            data_schema=vol.Schema(
                {
                    vol.Required(CONF_HOST): str,
                    vol.Required(CONF_PORT, default=DEFAULT_PORT): int,
                    vol.Optional(CONF_TOKEN, default=""): str,
                }
            ),
            errors=errors,
        )

    async def async_step_zeroconf(self, discovery_info):
        """A bridge announced itself on the network."""
        properties = discovery_info.properties or {}
        bridge_id = properties.get("id")
        if not bridge_id:
            return self.async_abort(reason="not_supported")

        host = _format_host(str(discovery_info.ip_address))
        port = discovery_info.port or DEFAULT_PORT

        # An entry made by hand for this same Mac: adopt it, keep it.
        for entry in self._async_current_entries(include_ignore=False):
            if entry.unique_id == bridge_id:
                break
            if (
                entry.data.get(CONF_HOST) == host
                and entry.data.get(CONF_PORT) == port
            ):
                self.hass.config_entries.async_update_entry(
                    entry, unique_id=bridge_id
                )
                return self.async_abort(reason="already_configured")

        await self.async_set_unique_id(bridge_id)
        # Known bridge: follow its new address and stop here.
        self._abort_if_unique_id_configured(
            updates={CONF_HOST: host, CONF_PORT: port}
        )

        self._host = host
        self._port = port
        self._needs_token = properties.get("auth") == "1"
        self._name = (discovery_info.name or "").split("._", 1)[0] or self._name
        self.context["title_placeholders"] = {"name": self._name}
        return await self.async_step_zeroconf_confirm()

    async def async_step_zeroconf_confirm(self, user_input=None):
        """One click to add the discovered Mac (token only if required)."""
        errors: dict[str, str] = {}
        if user_input is not None:
            token = (user_input.get(CONF_TOKEN) or "").strip()
            error = await self.hass.async_add_executor_job(
                _check_connection, self._host, self._port, token
            )
            if error is None:
                return self.async_create_entry(
                    title=self._name,
                    data={
                        CONF_HOST: self._host,
                        CONF_PORT: self._port,
                        CONF_TOKEN: token,
                    },
                )
            if error == "invalid_auth":
                self._needs_token = True
            errors["base"] = error

        schema = (
            vol.Schema({vol.Required(CONF_TOKEN): str})
            if self._needs_token
            else vol.Schema({})
        )
        return self.async_show_form(
            step_id="zeroconf_confirm",
            data_schema=schema,
            description_placeholders={"name": self._name},
            errors=errors,
        )
