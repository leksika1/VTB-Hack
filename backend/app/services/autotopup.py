"""Правила и безопасное фоновое выполнение автопополнений общего счёта."""
from calendar import monthrange
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .. import audit, clock
from ..errors import Conflict, Forbidden, NotFound, ValidationFailed
from ..models import AccountContribution, AutoTopupRule, Member, new_id, now_ms
from ..schemas import AutoTopupCreateIn, AutoTopupOut, AutoTopupPatchIn
from ..validation import amount_to_kop
from . import notifications

MAX_RULES_PER_MEMBER = 3


@dataclass(frozen=True)
class RunResult:
    created: int
    family_ids: frozenset[str]


def _month_candidate(year: int, month: int, day_of_month: int | None, last_day: bool) -> date:
    last = monthrange(year, month)[1]
    day = last if last_day else min(day_of_month or 1, last)
    return date(year, month, day)


def next_scheduled_date(
    on_or_after: date, frequency: str, *, day_of_week: int | None = None,
    day_of_month: int | None = None, last_day: bool = False,
) -> date:
    """Ближайшая дата по московскому календарю, включая ``on_or_after``."""
    if frequency == "weekly":
        if day_of_week is None or not 1 <= day_of_week <= 7:
            raise ValidationFailed("Выберите день недели", "dayOfWeek")
        return on_or_after + timedelta(days=(day_of_week - on_or_after.isoweekday()) % 7)
    if frequency != "monthly":
        raise ValidationFailed("Расписание: еженедельно или ежемесячно", "frequency")
    if last_day:
        if day_of_month is not None:
            raise ValidationFailed("Для последнего дня число месяца не указывают", "dayOfMonth")
    elif day_of_month is None or not 1 <= day_of_month <= 28:
        raise ValidationFailed("Выберите день месяца от 1 до 28 или последний день", "dayOfMonth")
    candidate = _month_candidate(on_or_after.year, on_or_after.month, day_of_month, last_day)
    if candidate >= on_or_after:
        return candidate
    year = on_or_after.year + (on_or_after.month == 12)
    month = on_or_after.month % 12 + 1
    return _month_candidate(year, month, day_of_month, last_day)


def _schedule_values(
    frequency: str, day_of_week: int | None, day_of_month: int | None, last_day: bool,
) -> tuple[int | None, int | None, bool]:
    next_scheduled_date(
        clock.today(), frequency, day_of_week=day_of_week,
        day_of_month=day_of_month, last_day=last_day,
    )
    if frequency == "weekly":
        if day_of_month is not None or last_day:
            raise ValidationFailed("Для еженедельного правила нужен только день недели", "frequency")
        return day_of_week, None, False
    if day_of_week is not None:
        raise ValidationFailed("Для ежемесячного правила нужен день месяца", "frequency")
    return None, day_of_month, last_day


def _out(rule: AutoTopupRule, name: str) -> AutoTopupOut:
    return AutoTopupOut.of(rule, name)


async def list_rules(db: AsyncSession, member: Member) -> list[AutoTopupOut]:
    rows = (await db.execute(
        select(AutoTopupRule, Member.name)
        .join(Member, Member.id == AutoTopupRule.member_id)
        .where(
            AutoTopupRule.family_id == member.family_id,
            Member.left_at.is_(None),
            Member.status == "active",
        )
        .order_by(AutoTopupRule.created_at, AutoTopupRule.id)
    )).all()
    return [_out(rule, name) for rule, name in rows]


async def create_rule(db: AsyncSession, member: Member, body: AutoTopupCreateIn) -> AutoTopupOut:
    # Блокировка участника сериализует два параллельных POST и не позволяет превысить лимит.
    await db.execute(select(Member.id).where(Member.id == member.id).with_for_update())
    count = await db.scalar(
        select(func.count()).select_from(AutoTopupRule).where(AutoTopupRule.member_id == member.id)
    )
    if count >= MAX_RULES_PER_MEMBER:
        raise Conflict("Можно настроить не больше трёх автопополнений")
    day_of_week, day_of_month, last_day = _schedule_values(
        body.frequency, body.day_of_week, body.day_of_month, body.last_day,
    )
    rule = AutoTopupRule(
        family_id=member.family_id,
        member_id=member.id,
        amount_kop=amount_to_kop(body.amount),
        frequency=body.frequency,
        day_of_week=day_of_week,
        day_of_month=day_of_month,
        last_day=last_day,
        enabled=body.enabled,
        next_run_on=next_scheduled_date(
            clock.today(), body.frequency, day_of_week=day_of_week,
            day_of_month=day_of_month, last_day=last_day,
        ),
    )
    db.add(rule)
    await db.flush()
    audit.record(
        db, member, "auto_topup.create", entity_type="auto_topup_rule", entity_id=rule.id,
        summary="Настроено автопополнение общего счёта",
    )
    await db.commit()
    return _out(rule, member.name)


async def _owned_rule(db: AsyncSession, member: Member, rule_id: str) -> AutoTopupRule:
    rule = await db.get(AutoTopupRule, rule_id, with_for_update=True)
    if rule is None or rule.family_id != member.family_id:
        raise NotFound("Правило автопополнения не найдено")
    if rule.member_id != member.id:
        raise Forbidden("Изменять автопополнение может только его автор")
    return rule


async def update_rule(
    db: AsyncSession, member: Member, rule_id: str, body: AutoTopupPatchIn,
) -> AutoTopupOut:
    rule = await _owned_rule(db, member, rule_id)
    if body.amount is not None:
        rule.amount_kop = amount_to_kop(body.amount)

    schedule_fields = {"frequency", "day_of_week", "day_of_month", "last_day"}
    schedule_changed = bool(schedule_fields & body.model_fields_set)
    if schedule_changed:
        frequency = body.frequency if "frequency" in body.model_fields_set else rule.frequency
        day_of_week = body.day_of_week if "day_of_week" in body.model_fields_set else rule.day_of_week
        day_of_month = body.day_of_month if "day_of_month" in body.model_fields_set else rule.day_of_month
        last_day = body.last_day if "last_day" in body.model_fields_set else rule.last_day
        day_of_week, day_of_month, last_day = _schedule_values(
            frequency, day_of_week, day_of_month, bool(last_day),
        )
        rule.frequency = frequency
        rule.day_of_week = day_of_week
        rule.day_of_month = day_of_month
        rule.last_day = last_day
        rule.next_run_on = next_scheduled_date(
            clock.today(), frequency, day_of_week=day_of_week,
            day_of_month=day_of_month, last_day=last_day,
        )
    if body.enabled is not None:
        if body.enabled and not rule.enabled and not schedule_changed:
            rule.next_run_on = next_scheduled_date(
                clock.today(), rule.frequency, day_of_week=rule.day_of_week,
                day_of_month=rule.day_of_month, last_day=rule.last_day,
            )
        rule.enabled = body.enabled
    rule.updated_at = now_ms()
    audit.record(
        db, member, "auto_topup.update", entity_type="auto_topup_rule", entity_id=rule.id,
        summary="Изменено автопополнение общего счёта",
    )
    await db.commit()
    return _out(rule, member.name)


async def delete_rule(db: AsyncSession, member: Member, rule_id: str) -> None:
    rule = await _owned_rule(db, member, rule_id)
    audit.record(
        db, member, "auto_topup.delete", entity_type="auto_topup_rule", entity_id=rule.id,
        summary="Удалено автопополнение общего счёта",
    )
    await db.delete(rule)
    await db.commit()


def _short_money(amount_kop: int) -> str:
    if amount_kop % 100 == 0:
        return f"{amount_kop // 100:,}".replace(",", " ") + " ₽"
    return f"{amount_kop / 100:,.2f}".replace(",", " ").replace(".", ",") + " ₽"


async def run_due(db: AsyncSession, today: date | None = None, limit: int = 100) -> RunResult:
    """Выполнить наступившие правила; строки распределяются между репликами без ожидания."""
    run_on = today or clock.today()
    await db.execute(
        update(AutoTopupRule)
        .where(
            AutoTopupRule.enabled.is_(True),
            AutoTopupRule.member_id.in_(select(Member.id).where(
                (Member.left_at.is_not(None)) | (Member.status != "active")
            )),
        )
        .values(enabled=False, updated_at=now_ms())
    )
    rows = (await db.execute(
        select(AutoTopupRule, Member)
        .join(Member, Member.id == AutoTopupRule.member_id)
        .where(
            AutoTopupRule.enabled.is_(True),
            AutoTopupRule.next_run_on <= run_on,
            Member.left_at.is_(None),
            Member.status == "active",
        )
        .order_by(AutoTopupRule.next_run_on, AutoTopupRule.id)
        .limit(limit)
        .with_for_update(of=AutoTopupRule, skip_locked=True)
    )).all()
    created = 0
    families: set[str] = set()
    for rule, member in rows:
        scheduled_on = rule.next_run_on
        contribution_id = await db.scalar(
            insert(AccountContribution)
            .values(
                id=new_id(), family_id=rule.family_id, member_id=rule.member_id,
                amount_kop=rule.amount_kop, date=scheduled_on, source="auto_topup",
                auto_topup_rule_id=rule.id, created_at=now_ms(),
            )
            .on_conflict_do_nothing(constraint="uq_account_contributions_auto_topup_run")
            .returning(AccountContribution.id)
        )
        rule.next_run_on = next_scheduled_date(
            scheduled_on + timedelta(days=1), rule.frequency,
            day_of_week=rule.day_of_week, day_of_month=rule.day_of_month,
            last_day=rule.last_day,
        )
        rule.updated_at = now_ms()
        if contribution_id is None:
            continue
        created += 1
        families.add(rule.family_id)
        message = f"Общий счёт пополнен на {_short_money(rule.amount_kop)} автоматически"
        await notifications.notify(
            db, rule.family_id, [member], "auto_topup", "Автопополнение выполнено", message,
            {"ruleId": rule.id, "contributionId": contribution_id, "amount": rule.amount_kop / 100},
            dedupe_key=f"auto_topup:{rule.id}:{scheduled_on.isoformat()}",
        )
        audit.record(
            db, member, "auto_topup.execute", entity_type="account_contribution",
            entity_id=contribution_id, summary=message,
        )
    return RunResult(created=created, family_ids=frozenset(families))
