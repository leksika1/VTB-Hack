"""Семейный справочник категорий и проверка его ссылок."""
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from .. import audit
from ..errors import Conflict, NotFound
from ..models import (
    Budget,
    CategoryRule,
    Expense,
    Family,
    FamilyCategory,
    ImportRow,
    Member,
    Payment,
    StatementImport,
)
from ..schemas import FamilyCategoryOut
from ..validation import CATEGORIES, clean_name

MAX_FAMILY_CATEGORIES = 30
CUSTOM_PREFIX = "custom:"

# Цвета уже входят в палитру категорий интерфейса; фронтенд сопоставляет их с
# теми же CSS-переменными, поэтому тёмная тема получает свои оттенки.
PALETTE = ("#2549b2", "#4e73cd", "#197eae", "#6b54c5", "#6a7687")
BUILTIN_NAMES = {
    "food": "Продукты",
    "housing": "Жильё",
    "transport": "Транспорт",
    "kids": "Дети",
    "other": "Другое",
}


def key(category_id: str) -> str:
    return f"{CUSTOM_PREFIX}{category_id}"


def _out(category: FamilyCategory) -> FamilyCategoryOut:
    return FamilyCategoryOut(
        key=key(category.id),
        name=category.name,
        color=category.color,
        builtin=False,
    )


async def list_categories(db: AsyncSession, family_id: str) -> list[FamilyCategoryOut]:
    custom = list(await db.scalars(
        select(FamilyCategory)
        .where(FamilyCategory.family_id == family_id)
        .order_by(FamilyCategory.created_at, FamilyCategory.id)
    ))
    builtin = [
        FamilyCategoryOut(key=item, name=BUILTIN_NAMES[item], color=PALETTE[index], builtin=True)
        for index, item in enumerate(CATEGORIES)
    ]
    return [*builtin, *(_out(item) for item in custom)]


async def _duplicate(
    db: AsyncSession,
    family_id: str,
    name: str,
    *,
    exclude_id: str | None = None,
) -> bool:
    if name.lower() in {item.lower() for item in BUILTIN_NAMES.values()}:
        return True
    query = select(FamilyCategory.id).where(
        FamilyCategory.family_id == family_id,
        func.lower(FamilyCategory.name) == name.lower(),
    )
    if exclude_id:
        query = query.where(FamilyCategory.id != exclude_id)
    return await db.scalar(query) is not None


async def create_category(db: AsyncSession, member: Member, raw_name: str) -> FamilyCategoryOut:
    name = clean_name(raw_name, "name", "Укажите название категории", max_len=30)
    # Семейная блокировка последовательно проверяет лимит и имя при параллельных запросах.
    await db.scalar(select(Family.id).where(Family.id == member.family_id).with_for_update())
    count = int(await db.scalar(
        select(func.count()).select_from(FamilyCategory).where(FamilyCategory.family_id == member.family_id)
    ))
    if count >= MAX_FAMILY_CATEGORIES:
        raise Conflict(f"В семье можно создать не больше {MAX_FAMILY_CATEGORIES} своих категорий")
    if await _duplicate(db, member.family_id, name):
        raise Conflict("Категория с таким названием уже есть")

    category = FamilyCategory(
        family_id=member.family_id,
        name=name,
        color=PALETTE[count % len(PALETTE)],
        created_by=member.id,
    )
    db.add(category)
    await db.flush()
    audit.record(
        db,
        member,
        "category.create",
        entity_type="family_category",
        entity_id=category.id,
        summary=f"Создана категория «{category.name}»",
    )
    return _out(category)


async def _get(db: AsyncSession, member: Member, category_id: str, *, lock: bool = False) -> FamilyCategory:
    category = await db.get(FamilyCategory, category_id, with_for_update=lock, populate_existing=lock)
    if category is None or category.family_id != member.family_id:
        raise NotFound("Категория не найдена")
    return category


async def rename_category(
    db: AsyncSession,
    member: Member,
    category_id: str,
    raw_name: str,
) -> FamilyCategoryOut:
    category = await _get(db, member, category_id, lock=True)
    name = clean_name(raw_name, "name", "Укажите название категории", max_len=30)
    if await _duplicate(db, member.family_id, name, exclude_id=category.id):
        raise Conflict("Категория с таким названием уже есть")
    category.name = name
    await db.flush()
    audit.record(
        db,
        member,
        "category.update",
        entity_type="family_category",
        entity_id=category.id,
        summary=f"Переименована категория «{category.name}»",
    )
    return _out(category)


async def delete_category(db: AsyncSession, member: Member, category_id: str) -> None:
    category = await _get(db, member, category_id, lock=True)
    custom_key = key(category.id)

    await db.execute(update(Expense).where(
        Expense.family_id == member.family_id,
        Expense.category == custom_key,
    ).values(category="other"))
    await db.execute(update(Payment).where(
        Payment.family_id == member.family_id,
        Payment.category == custom_key,
    ).values(category="other"))
    await db.execute(update(CategoryRule).where(
        CategoryRule.family_id == member.family_id,
        CategoryRule.category == custom_key,
    ).values(category="other"))
    family_imports = select(StatementImport.id).where(StatementImport.family_id == member.family_id)
    await db.execute(update(ImportRow).where(
        ImportRow.import_id.in_(family_imports),
        ImportRow.suggested_category == custom_key,
    ).values(suggested_category="other"))

    budgets = list(await db.scalars(
        select(Budget).where(Budget.family_id == member.family_id).with_for_update()
    ))
    for budget in budgets:
        plans = dict(budget.category_plans_kop or {})
        removed = int(plans.pop(custom_key, 0))
        if removed:
            plans["other"] = int(plans.get("other", 0)) + removed
        budget.category_plans_kop = plans

    name = category.name
    await db.delete(category)
    await db.flush()
    audit.record(
        db,
        member,
        "category.delete",
        entity_type="family_category",
        entity_id=category_id,
        summary=f"Удалена категория «{name}», записи перенесены в «Другое»",
    )
