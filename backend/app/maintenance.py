"""
Фоновые задачи: очистка (старые ответы идемпотентности, просроченные сессии, уведомления и импорты)
и продление повторяющихся платежей.
Запросы идемпотентны, поэтому несколько реплик могут выполнять их одновременно без блокировок.
"""
import asyncio
import logging

from sqlalchemy import delete, or_

from . import db, metrics
from .config import get_settings
from .models import (AuditEvent, EmailOutbox, IdempotencyRecord, InviteLink, MemberSession,
                     Notification, StatementImport, now_ms)

log = logging.getLogger("app.maintenance")

HOUR_MS = 3_600_000


async def cleanup_once(session_factory=None) -> dict[str, int]:
    settings = get_settings()
    now = now_ms()
    async with (session_factory or db.session)() as session:
        removed = {
            "idempotency": (await session.execute(
                delete(IdempotencyRecord).where(
                    IdempotencyRecord.created_at < now - settings.idempotency_ttl_hours * HOUR_MS
                )
            )).rowcount,
            "sessions": (await session.execute(
                delete(MemberSession).where(
                    or_(
                        MemberSession.last_seen_at < now - settings.session_ttl_days * 24 * HOUR_MS,
                        MemberSession.created_at < now - settings.session_max_age_days * 24 * HOUR_MS,
                    )
                )
            )).rowcount,
            "notifications": (await session.execute(
                delete(Notification).where(
                    Notification.created_at < now - settings.notification_ttl_days * 24 * HOUR_MS
                )
            )).rowcount,
            "email_outbox": (await session.execute(
                delete(EmailOutbox).where(
                    EmailOutbox.created_at < now - settings.notification_ttl_days * 24 * HOUR_MS
                )
            )).rowcount,
            "stale_imports": (await session.execute(
                delete(StatementImport).where(
                    StatementImport.status == "pending", StatementImport.created_at < now - 7 * 24 * HOUR_MS
                )
            )).rowcount,
            "invite_links": (await session.execute(delete(InviteLink).where(InviteLink.expires_at < now))).rowcount,
            "audit_events": (await session.execute(delete(AuditEvent).where(
                AuditEvent.created_at < now - settings.audit_ttl_days * 24 * HOUR_MS
            ))).rowcount,
        }
        await session.commit()
    return removed


async def extend_recurring_once(session_factory=None) -> int:
    """Продлить серии повторяющихся платежей до следующего месяца (docs/FEATURES.md §6)."""
    from .services import recurring

    async with (session_factory or db.session)() as session:
        created = await recurring.ensure_all(session)
        await session.commit()
    return created


async def payment_reminders_once(session_factory=None) -> int:
    """Уведомления о платежах со сроком сегодня–через 2 дня (повторы отбрасываются по dedupe_key)."""
    from .services import notifications

    async with (session_factory or db.session)() as session:
        created = await notifications.payments_due(session)
        await session.commit()
    return created


async def autopay_once(session_factory=None) -> int:
    """Оплатить наступившие автоплатежи; блокировки строк исключают дубль между репликами."""
    from .services import finance
    async with (session_factory or db.session)() as session:
        paid = await finance.autopay_due(session)
        await session.commit()
    return paid


async def auto_topup_once(session_factory=None) -> int:
    """Пополнить общий счёт по наступившим правилам и разбудить клиенты затронутых семей."""
    from . import realtime
    from .services import autotopup

    async with (session_factory or db.session)() as session:
        result = await autotopup.run_due(session)
        await session.commit()
    for family_id in result.family_ids:
        await realtime.publish(family_id, {"type": "changed", "by": "auto_topup"})
    return result.created


async def send_emails_periodically(interval: int) -> None:
    from .services import notifications

    while True:
        try:
            async with db.session() as session:
                await notifications.send_pending(session)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("email sending failed")
            await metrics.background_error("email_sender")
        await asyncio.sleep(interval)


async def run_periodically(interval: int) -> None:
    while True:
        try:
            removed = await cleanup_once()
            removed["recurring_created"] = await extend_recurring_once()
            removed["payment_reminders"] = await payment_reminders_once()
            removed["autopay_paid"] = await autopay_once()
            removed["auto_topups"] = await auto_topup_once()
            if any(removed.values()):
                log.info("maintenance", extra={"extra_fields": removed})
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("cleanup failed")
            await metrics.background_error("maintenance")
        await asyncio.sleep(interval)
