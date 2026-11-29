from datetime import date

import pytest

from app.errors import ValidationFailed
from app.services.autotopup import next_scheduled_date


def test_weekly_schedule_uses_iso_weekdays_and_includes_today():
    monday = date(2027, 3, 1)
    assert next_scheduled_date(monday, "weekly", day_of_week=1) == monday
    assert next_scheduled_date(monday, "weekly", day_of_week=7) == date(2027, 3, 7)


def test_monthly_schedule_handles_month_boundary_and_february():
    assert next_scheduled_date(date(2027, 1, 28), "monthly", day_of_month=28) == date(2027, 1, 28)
    assert next_scheduled_date(date(2027, 1, 31), "monthly", last_day=True) == date(2027, 1, 31)
    assert next_scheduled_date(date(2027, 1, 31), "monthly", day_of_month=28) == date(2027, 2, 28)
    assert next_scheduled_date(date(2027, 2, 1), "monthly", last_day=True) == date(2027, 2, 28)
    assert next_scheduled_date(date(2028, 2, 1), "monthly", last_day=True) == date(2028, 2, 29)


def test_monthly_schedule_accepts_only_1_to_28_or_last_day():
    with pytest.raises(ValidationFailed):
        next_scheduled_date(date(2027, 1, 1), "monthly", day_of_month=31)
    with pytest.raises(ValidationFailed):
        next_scheduled_date(date(2027, 1, 1), "monthly")
    with pytest.raises(ValidationFailed):
        next_scheduled_date(date(2027, 1, 1), "monthly", day_of_month=28, last_day=True)
