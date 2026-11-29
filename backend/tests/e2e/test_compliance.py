"""Комплаенс: шифрование, права субъекта, аудит и закрытые метрики."""
import json

import pytest

from .helpers import add_expense, assert_error, auth, create_family, join


def test_export_contains_only_current_subject_data(api, new_client):
    owner = create_family(api, "Экспорт", "Анна")
    member = join(new_client(), owner, "Борис")
    add_expense(member, 1250, title="Продукты")
    exported = member.get("/api/me/export")
    assert exported.status_code == 200
    body = exported.json()
    assert body["profile"]["name"] == "Борис"
    assert body["profile"]["pdConsentAt"] and body["profile"]["pdConsentVersion"] == "2026-11-29"
    assert body["family"] == {"name": "Экспорт"}
    assert body["expenses"][0]["title"] == "Продукты"
    assert set(body["family"]) == {"name"}
    assert "paymentDetails" not in json.dumps(body, ensure_ascii=False)


def test_delete_anonymizes_member_but_keeps_family_records(api, new_client, needs_db):
    owner = create_family(api)
    member = join(new_client(), owner, "Борис")
    expense = add_expense(member, 500, title="Проезд")
    second_device = new_client()
    login_id = member.get("/api/me").json()["loginId"]
    second_token = second_device.post("/api/auth/login", json={"loginId": login_id}).json()["token"]
    assert member.delete("/api/me").status_code == 204
    assert_error(member.get("/api/me"), 401, "unauthorized")
    assert_error(second_device.get("/api/me", headers=auth(second_token)), 401, "unauthorized")
    state = owner.get("/api/state").json()
    saved = next(item for item in state["expenses"] if item["id"] == expense["id"])
    assert saved["authorName"] == "Бывший участник"
    from tests.conftest import run_sql
    row = run_sql(needs_db, """
        SELECT json_build_object('name', name, 'login', login_id, 'hash', login_id_hash,
                                 'oidc', oidc_sub, 'email', email, 'consent', pd_consent_at)::text
        FROM members WHERE id=$1
    """, member.id)
    assert json.loads(row) == {
        "name": "Бывший участник", "login": None, "hash": None, "oidc": None,
        "email": None, "consent": None,
    }


def test_owner_must_transfer_before_deletion(api, new_client):
    owner = create_family(api)
    join(new_client(), owner, "Борис")
    assert_error(owner.delete("/api/me"), 409, "conflict")


def test_sole_owner_deletion_removes_the_whole_family(api, new_client):
    owner = create_family(api)
    add_expense(owner, 300, title="Хлеб")
    pending = join(new_client(), owner.invite_code, "Гость")  # заявка ждёт подтверждения
    assert owner.delete("/api/me").status_code == 204
    assert_error(owner.get("/api/me"), 401, "unauthorized")
    assert_error(pending.get("/api/me"), 401, "unauthorized")


def test_sensitive_columns_are_encrypted_but_api_contract_is_unchanged(api, needs_db):
    owner = create_family(api)
    details = {
        "recipient": "Получатель", "method": "card", "cardNumber": "4276000012345678",
        "purpose": "Оплата услуг",
    }
    created = owner.post("/api/payments", {
        "title": "Услуги", "amount": 1000, "category": "other", "dueDate": "2026-11-29",
        "paymentMethod": "manual", "paymentDetails": details,
    }).json()
    from tests.conftest import run_sql
    stored_login = run_sql(needs_db, "SELECT login_id FROM members WHERE id=$1", owner.id)
    stored_details = run_sql(needs_db, "SELECT payment_details FROM payments WHERE id=$1", created["id"])
    assert stored_login.startswith("v1:") and stored_login != owner.get("/api/me").json()["loginId"]
    assert stored_details.startswith("v1:") and "4276000012345678" not in stored_details
    assert owner.get(f"/api/payments/{created['id']}").json()["paymentDetails"] == details


def test_audit_is_family_scoped_and_contains_no_payment_details(api, new_client):
    owner = create_family(api, "Первая", "Анна")
    pending = join(new_client(), owner.invite_code, "Ожидающий")
    assert_error(pending.get("/api/family/audit"), 403, "pending_approval")
    other = create_family(new_client(), "Вторая", "Ева")
    payment = owner.post("/api/payments", {
        "title": "Телефон", "amount": 500, "category": "other", "dueDate": "2026-11-29",
        "paymentMethod": "manual", "paymentDetails": {
            "recipient": "Получатель", "method": "sbp_phone", "phone": "+79991234567", "purpose": "Связь",
        },
    }).json()
    assert owner.get(f"/api/payments/{payment['id']}").status_code == 200
    first = owner.get("/api/family/audit").json()
    raw = json.dumps(first, ensure_ascii=False)
    assert any(item["action"] == "payment.create" for item in first["items"])
    assert any(item["action"] == "payment.details_view" for item in first["items"])
    assert "+79991234567" not in raw and "paymentDetails" not in raw
    second = other.get("/api/family/audit").json()
    assert all(item["actorName"] != "Анна" for item in second["items"])


def test_public_legal_settings_have_safe_placeholders(api):
    response = api.get("/api/legal")
    assert response.status_code == 200
    assert set(response.json()) == {"operatorName", "operatorContact", "policyVersion"}
    assert response.json()["operatorName"]
    assert response.json()["policyVersion"] == "2026-11-29"


def test_metrics_require_bearer_token_or_are_explicitly_disabled(api):
    denied = api.get("/api/metrics")
    if denied.status_code == 404:
        pytest.skip("METRICS_TOKEN не задан в этом внешнем окружении")
    assert denied.status_code == 401
    allowed = api.get("/api/metrics", headers={"Authorization": "Bearer test-metrics-token"})
    assert allowed.status_code == 200
    assert "common_plan_http_requests_total" in allowed.text
