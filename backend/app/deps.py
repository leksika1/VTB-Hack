from typing import Annotated
from urllib.parse import urlsplit

from fastapi import Depends, Header, Request, Security
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .db import get_db
from .errors import CsrfFailed, Forbidden, PendingApproval, Unauthorized
from .models import Member, MemberSession, now_ms
from .ratelimit import check_member_limit
from .security import hash_token
from .session_cookie import SESSION_COOKIE_NAME

Db = Annotated[AsyncSession, Depends(get_db)]
# 16+ символов: короткий ключ легко угадать
IdempotencyKey = Annotated[str | None, Header(alias="Idempotency-Key", min_length=16, max_length=100)]
_bearer = HTTPBearer(
    auto_error=False,
    scheme_name="BearerAuth",
    description="Токен сессии из ответов входа или создания семьи",
)
BearerCredentials = Annotated[HTTPAuthorizationCredentials | None, Security(_bearer)]

DAY_MS = 86_400_000
# last_seen_at обновляется не чаще раза в час, чтобы не писать в базу на каждый запрос
_TOUCH_EVERY_MS = 3_600_000


async def resolve_member(db: AsyncSession, token: str | None) -> Member:
    """Участник по открытому токену. Закрывает сессию по неактивности и абсолютному сроку."""
    if not token:
        raise Unauthorized()
    session = await db.get(MemberSession, hash_token(token.strip()))
    if session is None:
        raise Unauthorized()

    now = now_ms()
    settings = get_settings()
    if now - session.last_seen_at > settings.session_ttl_days * DAY_MS \
            or now - session.created_at > settings.session_max_age_days * DAY_MS:
        await db.execute(delete(MemberSession).where(MemberSession.token_hash == session.token_hash))
        await db.commit()
        raise Unauthorized()

    member = await db.get(Member, session.member_id)
    # Ожидающий подтверждения входа тоже авторизован: ему нужны GET /family, выход и поток событий
    if member is None or not member.present:
        await db.execute(delete(MemberSession).where(MemberSession.token_hash == session.token_hash))
        await db.commit()
        raise Unauthorized()

    if now - session.last_seen_at > _TOUCH_EVERY_MS:
        session.last_seen_at = now
        await db.commit()
    return member


def request_session_token(request: Request, credentials: HTTPAuthorizationCredentials | None) -> tuple[str | None, bool]:
    """Bearer имеет приоритет; второй элемент отмечает аутентификацию через cookie."""
    if credentials is not None:
        return credentials.credentials, False
    token = request.cookies.get(SESSION_COOKIE_NAME)
    return token, token is not None


def verify_cookie_csrf(request: Request) -> None:
    """Изменения по cookie требуют нестандартный заголовок и доверенный Origin, если он передан."""
    if request.method in {"GET", "HEAD"}:
        return
    if request.headers.get("x-requested-with") != "common-plan":
        raise CsrfFailed()
    origin = request.headers.get("origin")
    if not origin:
        return
    try:
        parsed = urlsplit(origin)
        valid_origin = (
            parsed.scheme in {"http", "https"}
            and bool(parsed.netloc)
            and parsed.path in {"", "/"}
            and not parsed.query
            and not parsed.fragment
            and not parsed.username
            and not parsed.password
        )
    except ValueError:
        valid_origin = False
        parsed = None
    request_host = request.headers.get("host", "").lower()
    allowed = {value.rstrip("/").lower() for value in get_settings().cors_origin_list}
    if not valid_origin or (parsed.netloc.lower() != request_host and origin.rstrip("/").lower() not in allowed):
        raise CsrfFailed("Источник запроса не разрешён")


async def any_member(request: Request, db: Db, credentials: BearerCredentials) -> Member:
    token, via_cookie = request_session_token(request, credentials)
    request.state.auth_via_cookie = via_cookie
    request.state.session_token = token
    try:
        member = await resolve_member(db, token)
    except Unauthorized:
        if via_cookie:
            request.state.clear_session_cookie = True
        raise
    if via_cookie:
        verify_cookie_csrf(request)
    # Для журнала и события «данные изменились» (middleware.py)
    request.state.family_id = member.family_id
    request.state.member_id = member.id
    await check_member_limit(member.id, write=request.method not in {"GET", "HEAD"})
    return member


# Участник, в том числе ожидающий подтверждения входа: только там, где данные семьи не отдаются
AnyMember = Annotated[Member, Depends(any_member)]


async def current_member(member: AnyMember) -> Member:
    if member.status != "active":
        raise PendingApproval()
    return member


CurrentMember = Annotated[Member, Depends(current_member)]

async def parent_member(member: CurrentMember) -> Member:
    """Устаревшее имя зависимости: в v2 права есть у любого активного участника."""
    return member


# Сохранено как псевдоним для совместимости внутренних маршрутов.
ParentMember = Annotated[Member, Depends(parent_member)]


async def owner_member(member: CurrentMember) -> Member:
    if member.family.owner_id != member.id:
        raise Forbidden("Это действие доступно только владельцу семьи")
    return member


OwnerMember = Annotated[Member, Depends(owner_member)]


def mark_silent(request: Request) -> None:
    """POST без изменения данных (например, проверка покупки) — событие не рассылаем."""
    request.state.silent = True
