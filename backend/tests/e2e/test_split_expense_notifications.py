from .helpers import TODAY, create_family, join


def patch(member, path: str, body: dict):
    return member.client.patch(path, headers=member.h, json=body)


def test_split_expense_notifications_are_deduplicated_and_respect_preference(api, new_client):
    masha = create_family(api, user="Маша")
    petya = join(new_client(), masha, user="Петя")
    body = {
        "title": "Продукты", "amount": 1250, "category": "food", "date": TODAY,
        "splitMode": "equal", "splitMembers": [masha.id, petya.id],
    }
    created = masha.post("/api/expenses", body)
    assert created.status_code == 201, created.text
    path = f"/api/expenses/{created.json()['id']}"

    split = [item for item in petya.get("/api/notifications").json() if item["kind"] == "split_expense"]
    assert len(split) == 1
    assert split[0]["body"] == "Маша добавила «Продукты» 1 250 ₽ — ваша доля 625 ₽"
    assert split[0]["data"]["expenseId"] == created.json()["id"]

    assert masha.put(path, body).status_code == 200
    assert len([item for item in petya.get("/api/notifications").json() if item["kind"] == "split_expense"]) == 1
    assert masha.put(path, {**body, "amount": 1500}).status_code == 200
    assert len([item for item in petya.get("/api/notifications").json() if item["kind"] == "split_expense"]) == 2

    assert petya.get("/api/me/preferences").json()["splitNotifications"] is True
    disabled = patch(petya, "/api/me/preferences", {"splitNotifications": False})
    assert disabled.status_code == 200 and disabled.json()["splitNotifications"] is False
    assert masha.post("/api/expenses", {**body, "title": "Аптека"}).status_code == 201
    assert len([item for item in petya.get("/api/notifications").json() if item["kind"] == "split_expense"]) == 2
