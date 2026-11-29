"""Единые параметры HttpOnly-cookie браузерной сессии."""
from fastapi import Response

from .config import get_settings

SESSION_COOKIE_NAME = "cp_session"
SESSION_COOKIE_PATH = "/api"
SECONDS_PER_DAY = 86_400


def set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    response.set_cookie(
        SESSION_COOKIE_NAME,
        token,
        max_age=settings.session_ttl_days * SECONDS_PER_DAY,
        path=SESSION_COOKIE_PATH,
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite="strict",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        SESSION_COOKIE_NAME,
        path=SESSION_COOKIE_PATH,
        secure=get_settings().session_cookie_secure,
        httponly=True,
        samesite="strict",
    )
