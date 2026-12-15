"""HTTP client for the booking API, authenticated as a machine account (role SERVICE_REVIEWS)."""

from __future__ import annotations

import time

import httpx

from .config import Settings


class NotFound(Exception):
    """The review no longer exists: nothing to do."""


class TokenProvider:
    """OAuth2 client credentials, cached until shortly before expiry."""

    def __init__(self, settings: Settings, http: httpx.AsyncClient, clock=time.monotonic) -> None:
        self._s, self._http, self._clock = settings, http, clock
        self._token: str | None = None
        self._expires_at = 0.0

    async def get(self) -> str:
        if self._token is None or self._clock() >= self._expires_at:
            res = await self._http.post(
                f"{self._s.gateway_url}/auth/token",
                json={"clientId": self._s.client_id, "clientSecret": self._s.client_secret},
            )
            res.raise_for_status()
            body = res.json()
            self._token = body["accessToken"]
            self._expires_at = self._clock() + max(30, int(body.get("expiresIn", 300)) - 30)
        return self._token

    def invalidate(self) -> None:
        self._token = None


class BookingClient:
    def __init__(self, settings: Settings, http: httpx.AsyncClient, tokens: TokenProvider) -> None:
        self._s, self._http, self._tokens = settings, http, tokens

    async def save_analysis(self, review_id: str, payload: dict) -> None:
        for attempt in (1, 2):
            headers = {"Authorization": f"Bearer {await self._tokens.get()}"}
            res = await self._http.put(f"{self._s.booking_api_url}/api/internal/reviews/{review_id}/analysis", json=payload, headers=headers)
            if res.status_code == 401 and attempt == 1:
                self._tokens.invalidate()  # rotated or expired early: one new token, once
                continue
            if res.status_code == 404:
                raise NotFound(review_id)
            res.raise_for_status()
            return
