"""Семейные категории: общий справочник, ссылки и изоляция семей."""
from .helpers import MONTH, TODAY, add_expense, add_payment, assert_error, create_family, join


def create_category(member, name: str = "Питомцы") -> dict:
    response = member.post("/api/categories", {"name": name})
    assert response.status_code == 201, response.text
    return response.json()


def test_category_is_shared_and_name_is_unique_without_case(api, new_client):
    anna = create_family(api)
    boris = join(new_client(), anna)

    before = anna.get("/api/categories").json()
    assert [item["key"] for item in before] == ["food", "housing", "transport", "kids", "other"]
    assert all(item["builtin"] for item in before)

    custom = create_category(boris)
    assert custom["key"].startswith("custom:")
    assert custom["name"] == "Питомцы" and custom["builtin"] is False
    assert custom in anna.get("/api/categories").json()
    assert_error(anna.post("/api/categories", {"name": "пИтОмЦы"}), 409, "conflict")
    assert_error(anna.post("/api/categories", {"name": "я" * 31}), 422, field="name")


def test_custom_category_is_isolated_between_families(api, new_client):
    first = create_family(api, family="Первые")
    second = create_family(new_client(), family="Вторые")
    custom = create_category(first)

    assert custom not in second.get("/api/categories").json()
    response = second.post("/api/expenses", {
        "title": "Чужая категория",
        "amount": 100,
        "category": custom["key"],
        "date": TODAY,
    })
    assert_error(response, 422, "validation_error", "category")
    assert add_expense(first, category=custom["key"])["category"] == custom["key"]


def test_family_category_limit_and_builtin_name_collision(api):
    anna = create_family(api)
    assert_error(anna.post("/api/categories", {"name": "Продукты"}), 409, "conflict")
    for index in range(30):
        create_category(anna, f"Своя {index + 1}")
    assert_error(anna.post("/api/categories", {"name": "Лишняя"}), 409, "conflict")


def test_rename_and_delete_move_all_financial_references_to_other(api):
    anna = create_family(api)
    custom = create_category(anna, "Домашние животные")
    category_id = custom["key"].removeprefix("custom:")
    renamed = api.patch(
        f"/api/categories/{category_id}",
        headers=anna.h,
        json={"name": "Питомцы"},
    )
    assert renamed.status_code == 200 and renamed.json()["name"] == "Питомцы"

    expense = add_expense(anna, amount=120, category=custom["key"])
    payment = add_payment(anna, amount=300, category=custom["key"])
    budget = anna.put(f"/api/budgets/{MONTH}", {
        "totalAmount": 1000,
        "categoryPlans": {"other": 25, custom["key"]: 50},
    })
    assert budget.status_code == 200, budget.text

    deleted = anna.delete(f"/api/categories/{category_id}")
    assert deleted.status_code == 204
    expenses = anna.get("/api/expenses").json()
    payments = anna.get("/api/payments").json()
    assert next(item for item in expenses if item["id"] == expense["id"])["category"] == "other"
    assert next(item for item in payments if item["id"] == payment["id"])["category"] == "other"
    plans = anna.get(f"/api/budgets/{MONTH}").json()["categoryPlans"]
    assert custom["key"] not in plans and plans["other"] == 75

    actions = {item["action"] for item in anna.get("/api/family/audit?limit=100").json()["items"]}
    assert {"category.create", "category.delete"} <= actions
