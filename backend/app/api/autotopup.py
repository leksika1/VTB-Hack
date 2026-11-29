"""Настройка регулярных пополнений общего счёта."""
from fastapi import APIRouter, Response

from ..deps import CurrentMember, Db
from ..schemas import AutoTopupCreateIn, AutoTopupOut, AutoTopupPatchIn
from ..services import autotopup

router = APIRouter(prefix="/account/auto-topups", tags=["account"])


@router.get("", response_model=list[AutoTopupOut], summary="Автопополнения участников семьи")
async def list_auto_topups(member: CurrentMember, db: Db):
    return await autotopup.list_rules(db, member)


@router.post("", response_model=AutoTopupOut, status_code=201, summary="Настроить автопополнение")
async def create_auto_topup(body: AutoTopupCreateIn, member: CurrentMember, db: Db):
    return await autotopup.create_rule(db, member, body)


@router.patch("/{rule_id}", response_model=AutoTopupOut, summary="Изменить своё автопополнение")
async def patch_auto_topup(rule_id: str, body: AutoTopupPatchIn, member: CurrentMember, db: Db):
    return await autotopup.update_rule(db, member, rule_id, body)


@router.delete("/{rule_id}", status_code=204, summary="Удалить своё автопополнение")
async def delete_auto_topup(rule_id: str, member: CurrentMember, db: Db):
    await autotopup.delete_rule(db, member, rule_id)
    return Response(status_code=204)
