import asyncio
from datetime import date

from app.services import insights


class Db:
    async def scalars(self, _query):
        return []


def test_calendar_uses_constant_number_of_balance_queries(monkeypatch):
    calls = []

    async def balance_at(_db, _family_id, on):
        calls.append(on)
        return 10_000

    async def no_rows(*_args, **_kwargs):
        return []

    monkeypatch.setattr(insights.clock, "today", lambda: date(2026, 11, 15))
    monkeypatch.setattr(insights.account, "balance_at", balance_at)
    monkeypatch.setattr(insights.finance, "list_expenses", no_rows)
    monkeypatch.setattr(insights.finance, "list_payments", no_rows)

    result = asyncio.run(insights.calendar(Db(), "family-1", "2026-11"))
    assert len(result.days) == 30
    assert calls == [date(2026, 11, 15), date(2026, 10, 31)]
    assert all(day.account_balance == 100 for day in result.days)
