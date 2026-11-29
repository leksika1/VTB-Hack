from datetime import datetime as RealDatetime, timezone
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from app import clock


def test_moscow_day_is_used_at_utc_month_boundary(monkeypatch):
    class FixedDatetime:
        @classmethod
        def now(cls, tz):
            return RealDatetime(2026, 1, 31, 22, 30, tzinfo=timezone.utc).astimezone(tz)

    monkeypatch.setattr(clock, "datetime", FixedDatetime)
    monkeypatch.setattr(clock, "get_settings", lambda: SimpleNamespace(tz=ZoneInfo("Europe/Moscow")))
    assert clock.today().isoformat() == "2026-02-01"
    assert clock.current_month_key() == "2026-02"
