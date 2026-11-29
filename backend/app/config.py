from functools import lru_cache
import logging
from typing import Literal
from urllib.parse import unquote, urlsplit
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Все настройки — переменные окружения (или backend/.env). Полный список: docs/OPERATIONS.md."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # В production небезопасные значения не только журналируются, но и блокируют запуск.
    app_env: Literal["development", "production"] = "development"

    # По умолчанию — PostgreSQL и Redis из docker-compose.dev.yml. В контейнере задаются compose/Dokploy;
    # если забыть, backend не запустится, а не станет молча работать без базы
    database_url: str = "postgresql+asyncpg://family:family@localhost:55432/family"
    redis_url: str = "redis://:family@localhost:6379/0"
    # Через запятую: https://app.example.ru,http://localhost:5173
    cors_origins: str = "http://localhost:5173"
    # «Сегодня» и «текущий месяц» считаются в этом поясе, а не в поясе сервера
    timezone: str = "Europe/Moscow"
    # Swagger и OpenAPI на /api/docs; в контуре банка можно выключить
    enable_docs: bool = True

    # Сессия устройства закрывается после стольких дней без запросов
    session_ttl_days: int = 90
    # Даже активная сессия не живёт дольше этого абсолютного срока.
    session_max_age_days: int = 30
    # В dev/e2e на обычном HTTP отключается явно; безопасное значение по умолчанию — для production.
    session_cookie_secure: bool = True
    # Сколько хранить ответы для Idempotency-Key
    idempotency_ttl_hours: int = 24
    # Период фоновой очистки; 0 — выключена
    maintenance_interval_seconds: int = 3600

    # Лимиты запросов: «сколько» за rate_limit_window_seconds
    rate_limit_enabled: bool = True
    rate_limit_window_seconds: int = 60
    # С одного IP: за одним Wi-Fi или NAT (зал хакатона, офис) бывают десятки людей
    rate_limit_invite: int = 120  # просмотр и вход по коду
    rate_limit_signup: int = 60  # создание семьи и вход
    rate_limit_write: int = 120  # изменения данных — на участника
    rate_limit_read: int = 600  # чтение — на участника

    # Защита от исчерпания ресурсов
    max_body_bytes: int = 64 * 1024  # тело запроса
    max_import_bytes: int = 2 * 1024 * 1024  # POST /api/imports: CSV до 1 МБ в JSON
    max_streams_per_member: int = 5  # одновременных потоков /api/events у участника (на экземпляр)
    max_records_per_family: int = 20_000  # расходов и, отдельно, платежей у семьи

    # Интервал пустых сообщений в потоке событий, чтобы прокси не рвали соединение
    events_heartbeat_seconds: int = 15

    # Уведомления и письма (docs/FEATURES.md §9)
    notification_ttl_days: int = 90
    # Журнал действий хранится отдельно от технического access-log.
    audit_ttl_days: int = 365
    # Публичные сведения оператора для /api/legal и страницы политики.
    pd_operator_name: str = ""
    pd_operator_contact: str = ""
    # AES-256-GCM: base64 от 32 байт; старые ключи чтения перечисляются через запятую.
    data_encryption_key: str = ""
    data_encryption_old_keys: str = ""
    # Если пусто, /api/metrics не зарегистрирован как доступный endpoint (возвращает 404).
    metrics_token: str = ""
    # outbox — письма только складываются в email_outbox (разработка, тесты); smtp — отправляются
    email_backend: str = "outbox"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = "Общий план <no-reply@example.ru>"
    smtp_starttls: bool = True
    email_send_interval_seconds: int = 10

    # Вход через ВТБ ID — OpenID Connect (docs/FEATURES.md §11)
    oidc_enabled: bool = False
    oidc_provider_name: str = "ВТБ ID"
    oidc_issuer: str = ""
    oidc_client_id: str = ""
    oidc_client_secret: str = ""
    # Куда провайдер может вернуть пользователя (точное совпадение), через запятую
    oidc_redirect_uris: str = ""
    oidc_scopes: str = "openid"
    # Встроенный тестовый провайдер для демо и тестов. В бою — false
    oidc_mock: bool = False

    # Заменяемые банковские адаптеры. В репозитории есть только безопасные demo-реализации.
    bank_payment_backend: str = "demo"
    bank_statement_backend: str = "demo"

    # Постоянная тестовая семья при старте (docs/TEST_DATA.md); идемпотентно
    seed_showcase: bool = False
    # Постоянный код приглашения витрины (6 латинских букв/цифр); пусто — случайный
    showcase_invite_code: str = ""

    log_level: str = "INFO"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def oidc_redirect_uri_list(self) -> list[str]:
        return [u.strip() for u in self.oidc_redirect_uris.split(",") if u.strip()]

    @property
    def tz(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)


@lru_cache
def get_settings() -> Settings:
    return Settings()


def validate_startup(settings: Settings, logger: logging.Logger) -> None:
    """Отказать при сломанной конфигурации и громко отметить опасные demo/dev-настройки."""
    positive = {
        "SESSION_TTL_DAYS": settings.session_ttl_days,
        "SESSION_MAX_AGE_DAYS": settings.session_max_age_days,
        "IDEMPOTENCY_TTL_HOURS": settings.idempotency_ttl_hours,
        "RATE_LIMIT_WINDOW_SECONDS": settings.rate_limit_window_seconds,
        "RATE_LIMIT_INVITE": settings.rate_limit_invite,
        "RATE_LIMIT_SIGNUP": settings.rate_limit_signup,
        "RATE_LIMIT_WRITE": settings.rate_limit_write,
        "RATE_LIMIT_READ": settings.rate_limit_read,
        "MAX_BODY_BYTES": settings.max_body_bytes,
        "MAX_IMPORT_BYTES": settings.max_import_bytes,
        "MAX_STREAMS_PER_MEMBER": settings.max_streams_per_member,
        "MAX_RECORDS_PER_FAMILY": settings.max_records_per_family,
        "EVENTS_HEARTBEAT_SECONDS": settings.events_heartbeat_seconds,
        "NOTIFICATION_TTL_DAYS": settings.notification_ttl_days,
        "AUDIT_TTL_DAYS": settings.audit_ttl_days,
        "EMAIL_SEND_INTERVAL_SECONDS": settings.email_send_interval_seconds,
    }
    invalid = [name for name, value in positive.items() if value <= 0]
    if settings.maintenance_interval_seconds < 0:
        invalid.append("MAINTENANCE_INTERVAL_SECONDS")
    if invalid:
        raise RuntimeError("Параметры должны быть положительными: " + ", ".join(sorted(invalid)))

    # Проверяем ключи до запуска приложения, а не при первой записи реквизитов.
    from .encryption import _decode_key
    if settings.data_encryption_key:
        _decode_key(settings.data_encryption_key, "DATA_ENCRYPTION_KEY")
    elif settings.app_env == "production":
        raise RuntimeError("В production задайте DATA_ENCRYPTION_KEY")
    else:
        logger.critical("DATA_ENCRYPTION_KEY не задан: используется постоянный тестовый ключ — только для dev/test")
    for old_key in settings.data_encryption_old_keys.split(","):
        if old_key.strip():
            _decode_key(old_key.strip(), "DATA_ENCRYPTION_OLD_KEYS")

    for origin in settings.cors_origin_list:
        parsed = urlsplit(origin)
        if origin == "*":
            raise RuntimeError("CORS_ORIGINS='*' запрещён при передаче credentials")
        if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.path not in {"", "/"} \
                or parsed.query or parsed.fragment or parsed.username or parsed.password:
            raise RuntimeError("CORS_ORIGINS содержит не origin (нужны только схема, хост и порт)")
        if settings.app_env == "production" and parsed.scheme == "http" \
                and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise RuntimeError("В production CORS_ORIGINS вне localhost должен использовать HTTPS")

    if settings.app_env == "production":
        if not settings.session_cookie_secure:
            raise RuntimeError("В production SESSION_COOKIE_SECURE должен быть true")
        if settings.metrics_token and len(settings.metrics_token) < 32:
            raise RuntimeError("В production METRICS_TOKEN должен содержать не меньше 32 символов")
        demo_passwords = {"family", "change-me"}
        unsafe_connections = []
        for name, value in (("DATABASE_URL", settings.database_url), ("REDIS_URL", settings.redis_url)):
            password = unquote(urlsplit(value).password or "")
            if password in demo_passwords:
                unsafe_connections.append(name)
        if unsafe_connections:
            raise RuntimeError(
                "В production запрещены демонстрационные пароли: " + ", ".join(unsafe_connections)
            )

    if settings.email_backend not in {"outbox", "smtp"}:
        raise RuntimeError("EMAIL_BACKEND должен быть outbox или smtp")
    if settings.email_backend == "smtp" and not settings.smtp_host:
        raise RuntimeError("Для EMAIL_BACKEND=smtp задайте SMTP_HOST")

    if settings.oidc_mock and not settings.oidc_enabled:
        raise RuntimeError("OIDC_MOCK требует OIDC_ENABLED=true")
    if settings.oidc_enabled:
        missing = [name for name, value in (
            ("OIDC_ISSUER", settings.oidc_issuer),
            ("OIDC_CLIENT_ID", settings.oidc_client_id),
            ("OIDC_REDIRECT_URIS", settings.oidc_redirect_uris),
        ) if not value]
        if not settings.oidc_mock and not settings.oidc_client_secret:
            missing.append("OIDC_CLIENT_SECRET")
        if missing:
            raise RuntimeError("Для OIDC не заданы: " + ", ".join(missing))
        issuer = urlsplit(settings.oidc_issuer)
        if issuer.scheme not in {"http", "https"} or not issuer.netloc or issuer.query or issuer.fragment \
                or issuer.username or issuer.password:
            raise RuntimeError("OIDC_ISSUER должен быть абсолютным адресом без query, fragment и credentials")
        if not settings.oidc_mock and issuer.scheme != "https":
            raise RuntimeError("Реальный OIDC_ISSUER должен использовать HTTPS")
        if "openid" not in settings.oidc_scopes.split():
            raise RuntimeError("OIDC_SCOPES должен содержать openid")
        for redirect_uri in settings.oidc_redirect_uri_list:
            parsed = urlsplit(redirect_uri)
            if parsed.scheme not in {"http", "https"} or not parsed.netloc or parsed.fragment \
                    or parsed.username or parsed.password:
                raise RuntimeError("OIDC_REDIRECT_URIS содержит недопустимый адрес возврата")
            if parsed.scheme != "https" and parsed.hostname not in {"localhost", "127.0.0.1", "::1"}:
                logger.critical("OIDC redirect URI использует HTTP вне localhost — в бою нужен HTTPS")

    if settings.oidc_mock:
        logger.critical("OIDC_MOCK=true: включён тестовый провайдер входа — не использовать в банковском контуре")
    if settings.seed_showcase:
        logger.critical("SEED_SHOWCASE=true: при старте создаются постоянные демонстрационные учётные записи")
    if settings.enable_docs:
        log = logger.critical if settings.app_env == "production" else logger.warning
        log("ENABLE_DOCS=true: Swagger и OpenAPI доступны по HTTP; для закрытого контура их можно выключить")
    if "family:family@" in settings.database_url or ":family@" in settings.redis_url:
        logger.warning("Используются демонстрационные учётные данные PostgreSQL/Redis из локальной разработки")
    if settings.bank_payment_backend != "demo" or settings.bank_statement_backend != "demo":
        raise RuntimeError("Выбран банковский backend, для которого в сборке нет адаптера")
