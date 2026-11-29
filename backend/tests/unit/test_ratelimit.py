import asyncio
from types import SimpleNamespace

import pytest
from starlette.requests import Request

from app import ratelimit
from app.errors import RateLimitUnavailable


def _request() -> Request:
    return Request({
        "type": "http",
        "method": "POST",
        "path": "/api/auth/login",
        "headers": [],
        "client": ("203.0.113.10", 12345),
        "server": ("testserver", 80),
        "scheme": "http",
        "query_string": b"",
    })


def test_signup_limit_is_fail_closed_but_member_limit_is_fail_open(monkeypatch):
    configured = SimpleNamespace(
        rate_limit_enabled=True,
        rate_limit_window_seconds=60,
        rate_limit_signup=10,
        rate_limit_write=10,
        rate_limit_read=10,
    )

    async def unavailable(*_args, **_kwargs):
        raise OSError("redis unavailable")

    monkeypatch.setattr(ratelimit, "get_settings", lambda: configured)
    monkeypatch.setattr(ratelimit, "hit", unavailable)

    dependency = ratelimit.limit_by_ip("signup", lambda: configured.rate_limit_signup).dependency
    with pytest.raises(RateLimitUnavailable):
        asyncio.run(dependency(_request()))

    # Обычные лимиты чтения/записи не превращают сбой Redis в недоступность приложения.
    asyncio.run(ratelimit.check_member_limit("member-1", write=True))
