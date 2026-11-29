"""Шифрование чувствительных полей БД.

Интерфейс намеренно сосредоточен в одном модуле: в банковском контуре реализацию
``FieldCipher`` можно заменить адаптером KMS/HSM, не меняя модели и сервисы.
"""
from __future__ import annotations

import base64
import binascii
import hashlib
import json
from functools import lru_cache
from typing import Any, Protocol

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import Text
from sqlalchemy.types import TypeDecorator

from .config import get_settings


class DataDecryptionError(RuntimeError):
    """Значение нельзя расшифровать ни одним настроенным ключом."""


class FieldCipher(Protocol):
    def encrypt(self, value: str) -> str: ...

    def decrypt(self, value: str) -> str: ...


def _decode_key(value: str, variable: str) -> bytes:
    try:
        key = base64.b64decode(value, validate=True)
    except (ValueError, TypeError) as exc:
        raise RuntimeError(f"{variable} должен быть base64-строкой") from exc
    if len(key) != 32:
        raise RuntimeError(f"{variable} должен содержать ровно 32 байта после base64-декодирования")
    return key


def development_key() -> bytes:
    """Стабильный ключ только для dev/test, чтобы миграции переживали перезапуск."""
    return hashlib.sha256(b"common-plan-development-field-key-v1").digest()


class AesGcmFieldCipher:
    """AES-256-GCM с активным ключом записи и набором старых ключей чтения."""

    def __init__(self, active_key: bytes, old_keys: list[bytes] | None = None):
        if len(active_key) != 32 or any(len(key) != 32 for key in old_keys or []):
            raise ValueError("AES-256-GCM требует 32-байтовые ключи")
        self._active = AESGCM(active_key)
        self._readers = [self._active, *(AESGCM(key) for key in old_keys or [])]

    def encrypt(self, value: str) -> str:
        import os

        nonce = os.urandom(12)
        ciphertext = self._active.encrypt(nonce, value.encode("utf-8"), b"common-plan:v1")
        return "v1:" + base64.urlsafe_b64encode(nonce).decode() + ":" + base64.urlsafe_b64encode(ciphertext).decode()

    def decrypt(self, value: str) -> str:
        try:
            version, nonce_raw, ciphertext_raw = value.split(":", 2)
            if version != "v1":
                raise ValueError
            nonce = base64.urlsafe_b64decode(nonce_raw)
            ciphertext = base64.urlsafe_b64decode(ciphertext_raw)
        except (binascii.Error, ValueError, TypeError) as exc:
            raise DataDecryptionError("Неизвестный формат зашифрованного значения") from exc
        for reader in self._readers:
            try:
                return reader.decrypt(nonce, ciphertext, b"common-plan:v1").decode("utf-8")
            except (InvalidTag, UnicodeDecodeError, ValueError):
                continue
        raise DataDecryptionError("Не удалось расшифровать данные: проверьте DATA_ENCRYPTION_KEY и старые ключи")


@lru_cache
def get_field_cipher() -> FieldCipher:
    settings = get_settings()
    active = _decode_key(settings.data_encryption_key, "DATA_ENCRYPTION_KEY") \
        if settings.data_encryption_key else development_key()
    old = [
        _decode_key(value.strip(), "DATA_ENCRYPTION_OLD_KEYS")
        for value in settings.data_encryption_old_keys.split(",") if value.strip()
    ]
    return AesGcmFieldCipher(active, old)


class EncryptedString(TypeDecorator[str]):
    """Строка, которая прозрачно шифруется перед записью в БД."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value: str | None, dialect) -> str | None:
        return get_field_cipher().encrypt(value) if value is not None else None

    def process_result_value(self, value: str | None, dialect) -> str | None:
        return get_field_cipher().decrypt(value) if value is not None else None


class EncryptedJson(TypeDecorator[dict[str, Any]]):
    """JSON как зашифрованный UTF-8 текст; наружу по-прежнему возвращается dict."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value: dict[str, Any] | None, dialect) -> str | None:
        if value is None:
            return None
        raw = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        return get_field_cipher().encrypt(raw)

    def process_result_value(self, value: str | None, dialect) -> dict[str, Any] | None:
        if value is None:
            return None
        try:
            result = json.loads(get_field_cipher().decrypt(value))
        except json.JSONDecodeError as exc:
            raise DataDecryptionError("Расшифрованные платёжные реквизиты содержат неверный JSON") from exc
        if not isinstance(result, dict):
            raise DataDecryptionError("Расшифрованные платёжные реквизиты должны быть объектом")
        return result
