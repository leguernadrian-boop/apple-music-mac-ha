"""Config flow for the Apple Music for Mac integration."""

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


class AppleMusicFlow(config_entries.ConfigFlow, domain=DOMAIN):
    """Handle the Apple Music for Mac config flow."""

    VERSION = 1

    async def async_step_user(self, user_input=None):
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
