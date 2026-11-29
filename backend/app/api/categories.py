"""Семейные категории: встроенные доступны только для чтения, свои — для всех активных участников."""
from fastapi import APIRouter, Response

from ..deps import CurrentMember, Db
from ..schemas import CategoryCreateIn, CategoryUpdateIn, FamilyCategoryOut
from ..services import categories

router = APIRouter(prefix="/categories", tags=["categories"])


@router.get("", response_model=list[FamilyCategoryOut], summary="Категории семьи")
async def list_family_categories(member: CurrentMember, db: Db):
    return await categories.list_categories(db, member.family_id)


@router.post("", response_model=FamilyCategoryOut, status_code=201, summary="Создать свою категорию")
async def create_family_category(body: CategoryCreateIn, member: CurrentMember, db: Db):
    result = await categories.create_category(db, member, body.name)
    await db.commit()
    return result


@router.patch("/{category_id}", response_model=FamilyCategoryOut, summary="Переименовать свою категорию")
async def rename_family_category(category_id: str, body: CategoryUpdateIn, member: CurrentMember, db: Db):
    result = await categories.rename_category(db, member, category_id, body.name)
    await db.commit()
    return result


@router.delete("/{category_id}", status_code=204, summary="Удалить свою категорию")
async def delete_family_category(category_id: str, member: CurrentMember, db: Db):
    await categories.delete_category(db, member, category_id)
    await db.commit()
    return Response(status_code=204)
