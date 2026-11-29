"""Безопасный журнал действий: только короткие описания без тел запросов и секретов."""
import base64

from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from .middleware import request_id_var
from .models import AuditEvent, Member


def record(db: AsyncSession, actor: Member | None, action: str, *, family_id: str | None = None,
           entity_type: str | None = None, entity_id: str | None = None, summary: str) -> AuditEvent:
    event = AuditEvent(
        family_id=actor.family_id if actor else family_id,
        actor_id=actor.id if actor else None,
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        summary=summary[:300],
        request_id=request_id_var.get() if request_id_var.get() != "-" else None,
    )
    db.add(event)
    return event


def encode_cursor(event: AuditEvent) -> str:
    return base64.urlsafe_b64encode(f"{event.created_at}:{event.id}".encode()).decode().rstrip("=")


def decode_cursor(value: str) -> tuple[int, str]:
    from .errors import ValidationFailed

    try:
        raw = base64.urlsafe_b64decode(value + "=" * (-len(value) % 4)).decode()
        created_at, event_id = raw.split(":", 1)
        return int(created_at), event_id
    except (ValueError, UnicodeError) as exc:
        raise ValidationFailed("Неверный курсор журнала", "cursor") from exc


async def list_events(db: AsyncSession, member: Member, limit: int, cursor: str | None):
    query = select(AuditEvent).where(AuditEvent.family_id == member.family_id)
    if cursor:
        created_at, event_id = decode_cursor(cursor)
        query = query.where(or_(
            AuditEvent.created_at < created_at,
            and_(AuditEvent.created_at == created_at, AuditEvent.id < event_id),
        ))
    rows = list((await db.scalars(query.order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc()).limit(limit + 1))).all())
    return rows[:limit], encode_cursor(rows[limit - 1]) if len(rows) > limit else None
