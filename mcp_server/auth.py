import hmac
import os
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import JSONResponse


class BearerAuthMiddleware(BaseHTTPMiddleware):
    """Enforces Bearer authentication on the Streamable HTTP /mcp endpoint."""

    async def dispatch(self, request: Request, call_next):
        if request.url.path == "/health":
            return await call_next(request)

        expected = os.getenv("MCP_AUTH_TOKEN", "").strip()
        if not expected:
            return JSONResponse(
                status_code=503,
                content={
                    "jsonrpc": "2.0",
                    "error": {"code": -32001, "message": "MCP_AUTH_TOKEN is not configured."},
                    "id": None,
                },
            )

        auth_header = request.headers.get("authorization", "")
        if not auth_header.startswith("Bearer "):
            return JSONResponse(
                status_code=401,
                content={
                    "jsonrpc": "2.0",
                    "error": {"code": -32001, "message": "Unauthorized: Bearer token required."},
                    "id": None,
                },
            )

        token = auth_header[len("Bearer ") :].strip()
        if not hmac.compare_digest(token, expected):
            return JSONResponse(
                status_code=401,
                content={
                    "jsonrpc": "2.0",
                    "error": {"code": -32001, "message": "Unauthorized: invalid Bearer token."},
                    "id": None,
                },
            )

        return await call_next(request)
