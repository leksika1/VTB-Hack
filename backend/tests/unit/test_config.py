import logging

import pytest

from app.config import Settings, validate_startup


def settings(**values) -> Settings:
    # Не зависим от переменных, которые session-fixture e2e выставляет для локального сервера.
    return Settings.model_construct(**values)


def test_oidc_configuration_fails_fast_when_incomplete():
    with pytest.raises(RuntimeError, match="OIDC_CLIENT_ID"):
        validate_startup(settings(oidc_enabled=True, oidc_issuer="https://id.example"), logging.getLogger("test"))
    with pytest.raises(RuntimeError, match="OIDC_MOCK"):
        validate_startup(settings(oidc_mock=True), logging.getLogger("test"))


def test_dangerous_demo_configuration_is_loud(caplog):
    configured = settings(
        oidc_enabled=True,
        oidc_mock=True,
        oidc_issuer="http://localhost:8000/api/mock-idp",
        oidc_client_id="family-budget",
        oidc_redirect_uris="http://localhost:5173/auth/callback",
        seed_showcase=True,
    )
    with caplog.at_level(logging.WARNING):
        validate_startup(configured, logging.getLogger("test.config"))
    assert "OIDC_MOCK=true" in caplog.text
    assert "SEED_SHOWCASE=true" in caplog.text
    assert "ENABLE_DOCS=true" in caplog.text


def test_invalid_resource_limits_fail_before_start():
    with pytest.raises(RuntimeError, match="EVENTS_HEARTBEAT_SECONDS"):
        validate_startup(settings(events_heartbeat_seconds=0), logging.getLogger("test"))


def test_unsafe_cors_and_transport_configuration_fails_fast():
    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        validate_startup(settings(cors_origins="*"), logging.getLogger("test"))
    with pytest.raises(RuntimeError, match="HTTPS"):
        validate_startup(settings(
            oidc_enabled=True,
            oidc_issuer="http://id.example",
            oidc_client_id="client",
            oidc_client_secret="secret",
            oidc_redirect_uris="https://app.example/callback",
        ), logging.getLogger("test"))
    with pytest.raises(RuntimeError, match="SMTP_HOST"):
        validate_startup(settings(email_backend="smtp", smtp_host=""), logging.getLogger("test"))


def test_production_requires_encryption_key():
    with pytest.raises(RuntimeError, match="DATA_ENCRYPTION_KEY"):
        validate_startup(settings(
            app_env="production",
            database_url="postgresql+asyncpg://app:strong-password@db/app",
            redis_url="redis://:strong-password@redis/0",
            cors_origins="https://app.example.ru",
        ), logging.getLogger("test"))


def test_production_accepts_safe_configuration():
    validate_startup(settings(
        app_env="production",
        database_url="postgresql+asyncpg://app:strong-password@db/app",
        redis_url="redis://:strong-password@redis/0",
        cors_origins="https://app.example.ru",
        data_encryption_key="MDEyMzQ1Njc4OTAxMjM0NTY3ODkwMTIzNDU2Nzg5MDE=",
        session_cookie_secure=True,
        metrics_token="m" * 32,
    ), logging.getLogger("test"))
