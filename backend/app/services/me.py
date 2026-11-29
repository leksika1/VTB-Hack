"""
Профиль участника: e-mail для уведомлений с подтверждением кодом (docs/FEATURES.md §9).

Код — 6 цифр из secrets, действует 15 минут, 5 попыток; в базе только HMAC-хеш, привязанный к участнику.
Сравнение — за постоянное время. Сменить адрес можно не чаще 5 раз в час (лимит в Redis).
"""
import hashlib
import hmac
import re
import secrets
from datetime import date

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .. import audit
from ..errors import Conflict, TooManyRequests, ValidationFailed
from ..models import (AccountContribution, AuditEvent, AutoTopupRule, EmailOutbox, Expense, Family, GoalContribution,
                      IdempotencyRecord, InviteLink, Member, MemberSession, Notification, Payment,
                      Settlement, StatementImport, now_ms)
from ..ratelimit import hit
from ..schemas import MeOut, PreferencesIn, PreferencesOut
from ..validation import amount_to_kop, kop_to_amount
from .notifications import queue_email

CODE_TTL_MS = 15 * 60_000
MAX_CODE_ATTEMPTS = 5
EMAIL_CHANGES_PER_HOUR = 5
_EMAIL_RE = re.compile(r"^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$")


def to_out(m: Member) -> MeOut:
    return MeOut(
        id=m.id, name=m.name, role="member", status=m.status, email=m.email, email_verified=m.email_verified_at is not None,
        notify_by_email=m.notify_by_email, pending_email=m.pending_email,
        vtb_linked=m.oidc_sub is not None,
        login_id=m.login_id, is_owner=m.family.owner_id == m.id,
        debt_reminder_threshold=kop_to_amount(m.debt_reminder_threshold_kop),
        default_split=m.default_split, calendar_enabled=m.calendar_enabled,
        pd_consent_at=m.pd_consent_at, pd_consent_version=m.pd_consent_version,
    )


def _json_date(value: date | None) -> str | None:
    return value.isoformat() if value else None


async def export_data(db: AsyncSession, member: Member) -> dict:
    """Собрать только данные субъекта, не добавляя чужие контакты или платёжные реквизиты."""
    # Выбираем ровно экспортируемые поля, чтобы eager/selectin-связи не подтянули чужие профили и реквизиты.
    expenses = list((await db.execute(select(
        Expense.id, Expense.title, Expense.amount_kop, Expense.category, Expense.date,
        Expense.source, Expense.split_mode, Expense.split_members, Expense.split_shares,
        Expense.author_id, Expense.paid_by, Expense.created_at,
    ).where(Expense.family_id == member.family_id))).all())
    own_expenses = [item for item in expenses if member.id in {
        item.author_id, item.paid_by, *((item.split_members or []))
    }]
    # Не выбираем payment_details даже во внутреннюю память: реквизиты получателя не относятся к выгрузке субъекта.
    payments = list((await db.execute(select(
        Payment.id, Payment.title, Payment.amount_kop, Payment.category, Payment.due_date,
        Payment.status, Payment.payment_method, Payment.created_at,
    ).where(Payment.family_id == member.family_id, Payment.author_id == member.id))).all())
    contributions = list((await db.scalars(select(AccountContribution).where(
        AccountContribution.member_id == member.id
    ))).all())
    auto_topups = list((await db.scalars(select(AutoTopupRule).where(
        AutoTopupRule.member_id == member.id
    ))).all())
    goal_contributions = list((await db.scalars(select(GoalContribution).where(
        GoalContribution.member_id == member.id
    ))).all())
    settlements = list((await db.scalars(select(Settlement).where(
        (Settlement.from_id == member.id) | (Settlement.to_id == member.id) | (Settlement.created_by == member.id)
    ))).all())
    notifications = list((await db.scalars(select(Notification).where(
        Notification.member_id == member.id
    ).order_by(Notification.created_at))).all())
    imports = list((await db.scalars(select(StatementImport).where(
        StatementImport.created_by == member.id
    ).order_by(StatementImport.created_at))).all())
    result = {
        "exportedAt": now_ms(),
        "profile": {
            "id": member.id, "name": member.name, "status": member.status, "email": member.email,
            "emailVerifiedAt": member.email_verified_at, "pendingEmail": member.pending_email,
            "oidcSub": member.oidc_sub, "vtbIdLinked": member.oidc_sub is not None,
            "loginId": member.login_id, "joinedAt": member.joined_at, "leftAt": member.left_at,
            "pdConsentAt": member.pd_consent_at, "pdConsentVersion": member.pd_consent_version,
        },
        "family": {"name": member.family.name},
        "preferences": {
            "debtReminderThresholdKop": member.debt_reminder_threshold_kop,
            "defaultSplit": member.default_split, "calendarEnabled": member.calendar_enabled,
            "notifyByEmail": member.notify_by_email, "splitNotifications": member.split_notifications,
        },
        "expenses": [{
            "id": item.id, "title": item.title, "amountKop": item.amount_kop,
            "category": item.category, "date": item.date.isoformat(), "source": item.source,
            "splitMode": item.split_mode, "splitMembers": item.split_members,
            "splitShares": item.split_shares, "authorId": item.author_id,
            "paidBy": item.paid_by, "createdAt": item.created_at,
        } for item in own_expenses],
        # Реквизиты намеренно не входят в выгрузку: они могут принадлежать получателю, а не субъекту.
        "paymentsCreated": [{
            "id": item.id, "title": item.title, "amountKop": item.amount_kop,
            "category": item.category, "dueDate": item.due_date.isoformat(), "status": item.status,
            "paymentMethod": item.payment_method, "createdAt": item.created_at,
        } for item in payments],
        "accountContributions": [{
            "id": item.id, "amountKop": item.amount_kop, "date": item.date.isoformat(),
            "createdAt": item.created_at, "source": item.source,
            "autoTopupRuleId": item.auto_topup_rule_id,
        } for item in contributions],
        "autoTopupRules": [{
            "id": item.id, "amountKop": item.amount_kop, "frequency": item.frequency,
            "dayOfWeek": item.day_of_week, "dayOfMonth": item.day_of_month,
            "lastDay": item.last_day, "enabled": item.enabled,
            "nextRunOn": item.next_run_on.isoformat(), "createdAt": item.created_at,
        } for item in auto_topups],
        "goalContributions": [{
            "id": item.id, "goalId": item.goal_id, "amountKop": item.amount_kop,
            "date": item.date.isoformat(), "createdAt": item.created_at,
        } for item in goal_contributions],
        "settlements": [{
            "id": item.id, "monthKey": item.month_key, "fromId": item.from_id, "toId": item.to_id,
            "amountKop": item.amount_kop, "createdAt": item.created_at,
        } for item in settlements],
        "notifications": [{
            "id": item.id, "kind": item.kind, "title": item.title, "body": item.body,
            "createdAt": item.created_at, "readAt": item.read_at,
        } for item in notifications],
        "statementImports": [{
            "id": item.id, "filename": item.filename, "status": item.status,
            "createdAt": item.created_at,
            "rows": [{
                "date": _json_date(row.date), "amountKop": row.amount_kop,
                "description": row.description, "category": row.suggested_category,
            } for row in item.rows],
        } for item in imports],
    }
    audit.record(db, member, "me.export", entity_type="member", entity_id=member.id,
                 summary="Участник выгрузил свои данные")
    await db.commit()
    return result


async def delete_data(db: AsyncSession, member: Member) -> None:
    """Обезличить участника, сохранив семейные финансовые записи."""
    family_id, member_id = member.family_id, member.id
    if member.family.owner_id == member_id and member.active:
        others = await db.scalar(select(func.count()).select_from(Member).where(
            Member.family_id == family_id, Member.id != member_id,
            Member.left_at.is_(None), Member.status == "active"))
        if others:
            raise Conflict("Сначала передайте владение другому участнику")
        # Владелец — единственный подтверждённый участник: хранить записи семьи не для кого,
        # поэтому семья удаляется целиком (каскадом: заявки, сессии, записи, журнал)
        await db.execute(delete(Family).where(Family.id == family_id))
        await db.commit()
        return
    await db.execute(delete(Notification).where(Notification.member_id == member_id))
    await db.execute(delete(EmailOutbox).where(EmailOutbox.member_id == member_id))
    await db.execute(delete(StatementImport).where(StatementImport.created_by == member_id))
    await db.execute(delete(IdempotencyRecord).where(IdempotencyRecord.scope == member_id))
    await db.execute(delete(InviteLink).where(InviteLink.created_by == member_id))
    await db.execute(delete(AutoTopupRule).where(AutoTopupRule.member_id == member_id))
    await db.execute(delete(MemberSession).where(MemberSession.member_id == member_id))
    await db.execute(update(AuditEvent).where(AuditEvent.actor_id == member_id).values(actor_id=None))

    member.name = "Бывший участник"
    member.left_at = now_ms()
    member.status = "left"
    member.login_id = member.login_id_hash = member.oidc_sub = None
    member.pd_consent_at = member.pd_consent_version = None
    member.debt_reminder_threshold_kop = 100_000
    member.default_split = "ask"
    member.calendar_enabled = True
    member.split_notifications = True
    clear_email(member)
    audit.record(db, None, "me.delete", family_id=family_id, entity_type="member",
                 entity_id=member_id, summary="Персональные данные участника удалены")
    await db.commit()


def preferences_out(member: Member) -> PreferencesOut:
    return PreferencesOut(debt_reminder_threshold=kop_to_amount(member.debt_reminder_threshold_kop),
                          default_split=member.default_split, calendar_enabled=member.calendar_enabled,
                          split_notifications=member.split_notifications)


async def set_preferences(db: AsyncSession, member: Member, body: PreferencesIn) -> PreferencesOut:
    if body.debt_reminder_threshold is not None:
        member.debt_reminder_threshold_kop = amount_to_kop(
            body.debt_reminder_threshold, "debtReminderThreshold", allow_zero=True
        )
    if body.default_split is not None:
        member.default_split = body.default_split
    if body.calendar_enabled is not None:
        member.calendar_enabled = body.calendar_enabled
    if body.split_notifications is not None:
        member.split_notifications = body.split_notifications
    await db.commit()
    return preferences_out(member)


def clean_email(value: str) -> str:
    value = (value or "").strip()
    if len(value) > 254 or not _EMAIL_RE.match(value):
        raise ValidationFailed("Проверьте адрес электронной почты", "email")
    local, _, domain = value.partition("@")
    return f"{local}@{domain.lower()}"


def _code_hash(member_id: str, code: str) -> str:
    return hmac.new(member_id.encode(), code.encode(), hashlib.sha256).hexdigest()


async def request_email(db: AsyncSession, member: Member, email: str) -> None:
    address = clean_email(email)
    if not await hit(f"email-change:{member.id}", EMAIL_CHANGES_PER_HOUR, 3600):
        raise TooManyRequests("Слишком много попыток сменить адрес. Попробуйте через час.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    member.pending_email = address
    member.email_code_hash = _code_hash(member.id, code)
    member.email_code_expires_at = now_ms() + CODE_TTL_MS
    member.email_code_attempts = 0
    queue_email(db, member, "Код подтверждения адреса",
                f"Ваш код: {code}\nОн действует 15 минут. Если вы не запрашивали код — просто удалите письмо.",
                to=address)
    await db.commit()


async def verify_email(db: AsyncSession, member: Member, code: str) -> MeOut:
    if not member.pending_email or not member.email_code_hash:
        raise ValidationFailed("Сначала укажите адрес — мы пришлём код", "code")
    if member.email_code_expires_at < now_ms() or member.email_code_attempts >= MAX_CODE_ATTEMPTS:
        raise ValidationFailed("Код устарел. Запросите новый", "code")
    member.email_code_attempts += 1
    if not hmac.compare_digest(member.email_code_hash, _code_hash(member.id, (code or "").strip())):
        await db.commit()
        raise ValidationFailed("Неверный код", "code")
    member.email, member.email_verified_at = member.pending_email, now_ms()
    member.pending_email = member.email_code_hash = member.email_code_expires_at = None
    member.email_code_attempts = 0
    await db.commit()
    return to_out(member)


def clear_email(member: Member) -> None:
    """Стереть адрес и всё, что с ним связано (выход из семьи, по просьбе участника)."""
    member.email = member.email_verified_at = member.pending_email = None
    member.email_code_hash = member.email_code_expires_at = None
    member.email_code_attempts = 0
    member.notify_by_email = False


async def set_email_notifications(db: AsyncSession, member: Member, enabled: bool) -> MeOut:
    if enabled and not member.email_verified_at:
        raise ValidationFailed("Сначала подтвердите адрес электронной почты", "email")
    member.notify_by_email = enabled
    await db.commit()
    return to_out(member)
