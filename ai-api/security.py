"""
Request security for the TutorMina AI API: authentication, rate limiting, upload limits and
SSRF-safe outbound fetching.

Why this exists: the API is a public URL on a Hugging Face Space and fronts paid services (Groq,
AssemblyAI, Deepgram) plus an email sender. CORS only stops *browsers* on other origins; anyone can
call the API directly with curl. Without the checks here, anybody who finds the URL could run up
the LLM bill, relay mail from the TutorMina domain, or use /scrape-url to reach internal services.
"""

import asyncio
import ipaddress
import logging
import socket
import time
from collections import deque
from typing import Any, Optional
from urllib.parse import urljoin, urlparse

import httpx
from fastapi import Depends, HTTPException, Request, UploadFile, WebSocket
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

logger = logging.getLogger("tutormina-ai")

_bearer = HTTPBearer(auto_error=False)


def client_ip(request: Request) -> str:
    """Best-effort client address behind the Hugging Face proxy.

    The proxy appends the address it saw to X-Forwarded-For, so the *last* entry is the one we can
    trust; anything before it is client-supplied and trivially spoofable.
    """
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.split(",")[-1].strip()
    return request.client.host if request.client else "unknown"


class Guard:
    """Owns authentication state (token cache) and rate-limit counters for one app instance."""

    def __init__(self, supabase_client: Any, require_auth: bool = True, token_ttl_seconds: int = 60):
        self.supabase = supabase_client
        self.require_auth = require_auth
        self._token_ttl = token_ttl_seconds
        self._token_cache: dict[str, tuple[float, Any]] = {}
        self._hits: dict[str, deque] = {}
        self._last_prune = time.monotonic()

        # FastAPI dependencies must not have a `self` parameter (it would be read as a required
        # query parameter), so these are closures over this Guard rather than bound methods.
        def optional_user(credentials: Optional[HTTPAuthorizationCredentials] = Depends(_bearer)):
            """The signed-in user, or None. Never raises."""
            if not credentials or not self.supabase:
                return None
            return self._verify_token(credentials.credentials)

        def require_user(user: Any = Depends(optional_user)):
            """The signed-in user, or a 401. This is what protects an endpoint."""
            if not self.require_auth:
                return user  # REQUIRE_AUTH=false: emergency escape hatch only
            if not self.supabase:
                # Misconfiguration (missing SUPABASE_* secrets). Say so instead of a baffling 401.
                logger.error("Authentication unavailable: SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set.")
                raise HTTPException(status_code=503, detail="Authentication is not configured on the server.")
            if user is None:
                raise HTTPException(
                    status_code=401,
                    detail="Please sign in to use this feature.",
                    headers={"WWW-Authenticate": "Bearer"},
                )
            return user

        self.optional_user = optional_user
        self.require_user = require_user

    # ---- authentication ----

    def _verify_token(self, token: str) -> Optional[Any]:
        """Validate a Supabase access token. Cached briefly: every call otherwise costs a network
        round trip to Supabase, and one page of AI features can fire several requests."""
        now = time.monotonic()
        cached = self._token_cache.get(token)
        if cached and cached[0] > now:
            return cached[1]

        user = None
        try:
            response = self.supabase.auth.get_user(token)
            user = response.user if response and response.user else None
        except Exception as exc:  # expired / malformed / revoked tokens all land here
            logger.info("Token rejected: %s", exc)

        if user is not None:
            self._token_cache[token] = (now + self._token_ttl, user)
            if len(self._token_cache) > 2000:
                self._token_cache = {t: v for t, v in self._token_cache.items() if v[0] > now}
        return user

    def authenticate_websocket(self, websocket: WebSocket) -> Optional[Any]:
        """Browsers can't set headers on a WebSocket, so the token travels as ?token=..."""
        if not self.require_auth:
            return True
        token = websocket.query_params.get("token")
        if not token or not self.supabase:
            return None
        return self._verify_token(token)

    # ---- rate limiting ----

    def _allow(self, key: str, limit: int, window_seconds: int) -> Optional[int]:
        """Sliding window. Returns None when allowed, else the seconds until a slot frees up."""
        now = time.monotonic()
        hits = self._hits.setdefault(key, deque())
        while hits and hits[0] <= now - window_seconds:
            hits.popleft()
        if len(hits) >= limit:
            return max(1, int(hits[0] + window_seconds - now) + 1)
        hits.append(now)

        if now - self._last_prune > 300:  # keep the table from growing forever
            self._last_prune = now
            self._hits = {k: d for k, d in self._hits.items() if d and d[-1] > now - 3600}
        return None

    def limit(self, bucket: str, limit: int, window_seconds: int, *, anonymous: bool = False):
        """Dependency factory: `user = Depends(guard.limit("ai", 30, 60))`.

        Authenticated limits are per user; `anonymous=True` is for the few public endpoints and is
        per client IP (and does not require sign-in)."""
        guard = self

        if anonymous:
            async def anonymous_dependency(request: Request):
                retry = guard._allow(f"{bucket}:ip:{client_ip(request)}", limit, window_seconds)
                if retry:
                    raise HTTPException(status_code=429, detail="Too many requests. Please try again later.",
                                        headers={"Retry-After": str(retry)})
                return None
            return anonymous_dependency

        async def authenticated_dependency(request: Request, user: Any = Depends(self.require_user)):
            who = getattr(user, "id", None) or client_ip(request)
            retry = guard._allow(f"{bucket}:{who}", limit, window_seconds)
            if retry:
                raise HTTPException(status_code=429, detail="You're doing that too quickly. Please wait a moment.",
                                    headers={"Retry-After": str(retry)})
            return user
        return authenticated_dependency


# ---- uploads ----

async def read_upload(file: UploadFile, max_megabytes: int) -> bytes:
    """Read an upload fully, but refuse as soon as it passes the limit instead of buffering a
    multi-gigabyte body into the container's memory first."""
    limit = max_megabytes * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(1024 * 1024)
        if not chunk:
            break
        total += len(chunk)
        if total > limit:
            raise HTTPException(status_code=413, detail=f"File is too large (maximum {max_megabytes} MB).")
        chunks.append(chunk)
    return b"".join(chunks)


# ---- safe outbound fetching (SSRF) ----

def _host_is_public(host: str) -> bool:
    """True only if every address the name resolves to is globally routable. Loopback, private
    ranges, link-local (cloud metadata at 169.254.169.254) and similar are all refused."""
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return False
    for info in infos:
        try:
            if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
                return False
        except ValueError:
            return False
    return bool(infos)


async def fetch_public_page(url: str, *, timeout: float = 15.0, max_bytes: int = 2_000_000,
                            max_redirects: int = 4) -> tuple[str, str]:
    """Fetch a web page the way /scrape-url needs to, without letting the caller aim the server at
    its own network. Every hop (including redirects) is re-validated. Returns (final_url, text).

    Residual risk: DNS can change between our check and the connection (rebinding). That is why
    this is only reachable by signed-in, rate-limited users and why the response is size-capped."""
    current = url
    async with httpx.AsyncClient(follow_redirects=False, timeout=timeout) as client:
        for _ in range(max_redirects + 1):
            parsed = urlparse(current)
            if parsed.scheme not in ("http", "https") or not parsed.hostname:
                raise HTTPException(status_code=400, detail="Only http(s) URLs can be fetched.")
            if parsed.port not in (None, 80, 443):
                raise HTTPException(status_code=400, detail="That URL's port is not allowed.")
            if not await asyncio.to_thread(_host_is_public, parsed.hostname):
                raise HTTPException(status_code=400, detail="That address can't be fetched.")

            try:
                async with client.stream("GET", current, headers={
                    "User-Agent": "Mozilla/5.0 (TutorMina Educational Platform)",
                    "Accept": "text/html,text/plain;q=0.9,*/*;q=0.1",
                }) as resp:
                    if resp.is_redirect:
                        location = resp.headers.get("location")
                        if not location:
                            raise HTTPException(status_code=502, detail="Bad redirect from the page.")
                        current = urljoin(current, location)
                        continue
                    resp.raise_for_status()
                    body = bytearray()
                    async for part in resp.aiter_bytes():
                        body.extend(part)
                        if len(body) > max_bytes:
                            break
                    return current, bytes(body[:max_bytes]).decode(resp.encoding or "utf-8", errors="replace")
            except HTTPException:
                raise
            except httpx.HTTPError as exc:
                raise HTTPException(status_code=502, detail=f"Could not fetch URL: {exc}") from exc

    raise HTTPException(status_code=400, detail="Too many redirects.")
