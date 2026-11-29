import asyncio
from datetime import date

from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.services import autotopup

from .helpers import TODAY, assert_error, create_family, join


def patch(member, path: str, body: dict):
    return member.client.patch(path, headers=member.h, json=body)


def test_auto_topup_crud_permissions_limit_and_worker_idempotency(api, new_client, needs_db):
    petya = create_family(api, user="Петя")
    masha = join(new_client(), petya, user="Маша")
    created = petya.post("/api/account/auto-topups", {
        "amount": 5000, "frequency": "monthly", "lastDay": True,
    })
    assert created.status_code == 201, created.text
    rule = created.json()
    assert (rule["memberId"], rule["memberName"], rule["amount"], rule["lastDay"]) == (
        petya.id, "Петя", 5000, True,
    )
    assert masha.get("/api/account/auto-topups").json() == [rule]
    path = f"/api/account/auto-topups/{rule['id']}"
    assert_error(patch(masha, path, {"enabled": False}), 403, "forbidden")
    changed = patch(petya, path, {"amount": 4500, "enabled": True})
    assert changed.status_code == 200, changed.text
    assert changed.json()["amount"] == 4500

    assert petya.post("/api/account/auto-topups", {
        "amount": 1000, "frequency": "weekly", "dayOfWeek": 1,
    }).status_code == 201
    assert petya.post("/api/account/auto-topups", {
        "amount": 2000, "frequency": "monthly", "dayOfMonth": 15,
    }).status_code == 201
    assert_error(petya.post("/api/account/auto-topups", {
        "amount": 3000, "frequency": "monthly", "dayOfMonth": 20,
    }), 409, "conflict")
    assert_error(petya.post("/api/account/auto-topups", {
        "amount": 3000, "frequency": "monthly", "dayOfMonth": 31,
    }), 422, "validation_error", "dayOfMonth")

    from tests.conftest import run_sql
    run_sql(needs_db, "UPDATE auto_topup_rules SET next_run_on=$1 WHERE id=$2", date.fromisoformat(TODAY), rule["id"])

    async def run_workers():
        engine = create_async_engine(needs_db)
        factory = async_sessionmaker(engine, expire_on_commit=False)

        async def worker():
            async with factory() as session:
                result = await autotopup.run_due(session)
                await session.commit()
                return result.created

        try:
            return await asyncio.gather(worker(), worker())
        finally:
            await engine.dispose()

    assert sum(asyncio.run(run_workers())) == 1
    contributions = petya.get("/api/state").json()["accountContributions"]
    [automatic] = [item for item in contributions if item["autoTopupRuleId"] == rule["id"]]
    assert automatic["source"] == "auto_topup"
    notifications = petya.get("/api/notifications").json()
    assert any(item["kind"] == "auto_topup" and "автоматически" in item["body"] for item in notifications)

    own = masha.post("/api/account/auto-topups", {
        "amount": 700, "frequency": "weekly", "dayOfWeek": 5,
    }).json()
    assert masha.post("/api/family/leave").status_code == 204
    assert run_sql(needs_db, "SELECT enabled FROM auto_topup_rules WHERE id=$1", own["id"]) is False


def test_auto_topup_schedule_validation(api):
    member = create_family(api)
    assert_error(member.post("/api/account/auto-topups", {
        "amount": 100, "frequency": "weekly", "dayOfMonth": 5,
    }), 422, "validation_error")
    assert_error(member.post("/api/account/auto-topups", {
        "amount": 100, "frequency": "monthly", "lastDay": True, "dayOfMonth": 28,
    }), 422, "validation_error")
