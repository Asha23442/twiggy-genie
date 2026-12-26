import os
from typing import Any, Optional
import httpx


class CommerceClient:
    """Async REST client connecting the Twiggy MCP Server to the Twiggy Commerce API."""

    def __init__(self, base_url: Optional[str] = None, auth_token: Optional[str] = None):
        self._explicit_base_url = base_url.rstrip("/") if base_url else None
        self._explicit_auth_token = auth_token

    @property
    def base_url(self) -> str:
        raw = (self._explicit_base_url or os.getenv("COMMERCE_API_URL", "http://localhost:8000")).strip().rstrip("/")
        if not (raw.startswith("http://") or raw.startswith("https://")):
            raise ValueError(f"Invalid COMMERCE_API_URL '{raw}'. Expected an http:// or https:// URL.")
        return raw

    @property
    def auth_token(self) -> str:
        if self._explicit_auth_token is not None:
            return self._explicit_auth_token
        return os.getenv("MCP_AUTH_TOKEN", "").strip()

    def _headers(self, user_id: str) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.auth_token}",
            "X-Twiggy-User-Id": user_id or "user-mcp-default",
            "Content-Type": "application/json",
        }

    async def request(
        self,
        method: str,
        path: str,
        user_id: str = "user-mcp-default",
        params: Optional[dict[str, Any]] = None,
        json_body: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        url = f"{self.base_url}{path}"
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.request(
                method=method,
                url=url,
                params={k: v for k, v in (params or {}).items() if v is not None},
                json=json_body,
                headers=self._headers(user_id),
            )
        try:
            payload = response.json()
        except ValueError:
            payload = {"error": response.text}
        if response.status_code >= 400:
            raise ValueError(payload.get("detail") or payload.get("error") or f"HTTP {response.status_code}")
        return payload
