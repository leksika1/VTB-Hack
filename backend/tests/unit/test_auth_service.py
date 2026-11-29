import asyncio
from types import SimpleNamespace

import pytest

from app.errors import Unauthorized
from app.services import auth


class Db:
    def __init__(self, member):
        self.member = member

    async def scalar(self, _query):
        return self.member


def test_login_success_and_failure_have_the_same_minimum_delay(monkeypatch):
    delays = []
    times = iter((100.0, 100.01, 200.0, 200.01))

    async def sleep(delay):
        delays.append(delay)

    async def issue_session(_db, member_id):
        return {"memberId": member_id}

    monkeypatch.setattr(auth, "_monotonic", lambda: next(times))
    monkeypatch.setattr(auth, "_sleep", sleep)
    monkeypatch.setattr(auth.families, "issue_session", issue_session)

    result = asyncio.run(auth.login_by_id(Db(SimpleNamespace(id="member-1", present=True)), "AAAAA-AAAAA"))
    assert result == {"memberId": "member-1"}
    with pytest.raises(Unauthorized):
        asyncio.run(auth.login_by_id(Db(None), "BBBBB-BBBBB"))
    assert delays == pytest.approx([0.065, 0.065])
