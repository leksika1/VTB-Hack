"""Проверки ввода с понятными сообщениями — те же правила, что в форме на фронтенде."""
import math
import re
import unicodedata
import uuid
from datetime import date

from .errors import ValidationFailed

CATEGORIES = ("food", "housing", "transport", "kids", "other")
MAX_AMOUNT_KOP = 100_000_000 * 100
MIN_YEAR = 2000
MAX_YEAR = 2100

_MONTH_RE = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")
_INVITE_RE = re.compile(r"^[A-Z0-9]{6}([A-Z0-9]{10})?$")


def amount_to_kop(value: float, field: str = "amount", allow_zero: bool = False) -> int:
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
        raise ValidationFailed("Введите число, например 1 500 или 1 500,50", field)
    kop = round(value * 100)
    if abs(value * 100 - kop) > 1e-6:
        raise ValidationFailed("Не больше двух знаков после запятой", field)
    if kop < 0:
        raise ValidationFailed("Сумма не может быть отрицательной", field)
    if kop == 0 and not allow_zero:
        raise ValidationFailed("Сумма должна быть больше нуля", field)
    if kop > MAX_AMOUNT_KOP:
        raise ValidationFailed("Слишком большая сумма", field)
    return kop


def kop_to_amount(kop: int) -> float:
    return kop / 100


def clean_title(title: str, field: str = "title") -> str:
    title = unicodedata.normalize("NFC", title or "").strip()
    if not title:
        raise ValidationFailed("Укажите название", field)
    if any(unicodedata.category(ch).startswith("C") for ch in title):
        raise ValidationFailed("Уберите управляющие и невидимые символы", field)
    if len(title) > 120:
        raise ValidationFailed("Название длиннее 120 символов", field)
    return title


def clean_name(value: str, field: str, empty_message: str, max_len: int = 60) -> str:
    value = unicodedata.normalize("NFC", value or "").strip()
    if not value:
        raise ValidationFailed(empty_message, field)
    if any(unicodedata.category(ch).startswith("C") for ch in value):
        raise ValidationFailed("Уберите управляющие и невидимые символы", field)
    if len(value) > max_len:
        raise ValidationFailed(f"Не длиннее {max_len} символов", field)
    return value


def parse_date(value: str, field: str = "date") -> date:
    try:
        parsed = date.fromisoformat(value)
    except (TypeError, ValueError):
        raise ValidationFailed("Укажите дату", field) from None
    if not MIN_YEAR <= parsed.year <= MAX_YEAR:
        raise ValidationFailed(f"Год должен быть от {MIN_YEAR} до {MAX_YEAR}", field)
    return parsed


def check_category(value: str, field: str = "category") -> str:
    if value not in CATEGORIES:
        raise ValidationFailed("Выберите категорию", field)
    return value


async def validate_category(db, family_id: str, value: str, field: str = "category") -> str:
    """Встроенный ключ либо существующая пользовательская категория именно этой семьи."""
    if value in CATEGORIES:
        return value
    if not isinstance(value, str) or not value.startswith("custom:"):
        raise ValidationFailed("Выберите категорию", field)
    try:
        category_id = str(uuid.UUID(value.removeprefix("custom:")))
    except (ValueError, AttributeError):
        raise ValidationFailed("Выберите категорию", field) from None

    # Локальные импорты не создают цикл models -> validation -> models.
    from sqlalchemy import select
    from .models import FamilyCategory

    exists = await db.scalar(select(FamilyCategory.id).where(
        FamilyCategory.id == category_id,
        FamilyCategory.family_id == family_id,
    ))
    if exists is None:
        raise ValidationFailed("Категория не найдена в вашей семье", field)
    return f"custom:{category_id}"


def check_month_key(value: str, field: str = "monthKey") -> str:
    if not _MONTH_RE.match(value or ""):
        raise ValidationFailed("Месяц в формате ГГГГ-ММ", field)
    year = int(value[:4])
    if not MIN_YEAR <= year <= MAX_YEAR:
        raise ValidationFailed(f"Год должен быть от {MIN_YEAR} до {MAX_YEAR}", field)
    return value


def normalize_invite_code(code: str) -> str:
    normalized = (code or "").strip().upper()
    if not _INVITE_RE.match(normalized):
        raise ValidationFailed("Код состоит из 6 латинских букв и цифр", "code")
    return normalized


def month_bounds(month_key: str) -> tuple[date, date]:
    """[первый день месяца, первый день следующего)"""
    year, month = map(int, month_key.split("-"))
    start = date(year, month, 1)
    end = date(year + (month == 12), month % 12 + 1, 1)
    return start, end


def shift_month(month_key: str, delta: int) -> str:
    year, month = map(int, month_key.split("-"))
    index = year * 12 + (month - 1) + delta
    return f"{index // 12:04d}-{index % 12 + 1:02d}"


def money_text(kop: int) -> str:
    """Сумма для текстов пользователю: «1 250,00 ₽» — пробел между разрядами, запятая перед копейками."""
    whole = f"{kop / 100:,.2f}"
    return whole.replace(",", " ").replace(".", ",") + " ₽"
