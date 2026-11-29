"""Семейные категории.

Revision ID: 0015
Revises: 0013
"""
from alembic import op
import sqlalchemy as sa


revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "family_categories",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("family_id", sa.String(36), sa.ForeignKey("families.id", ondelete="CASCADE"), nullable=False),
        sa.Column("name", sa.String(30), nullable=False),
        sa.Column("color", sa.String(7), nullable=False),
        sa.Column("created_by", sa.String(36), sa.ForeignKey("members.id", ondelete="SET NULL"), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_family_categories_family_id", "family_categories", ["family_id"])
    op.create_index(
        "uq_family_categories_family_name_ci",
        "family_categories",
        ["family_id", sa.text("lower(name)")],
        unique=True,
    )

    for table, column in (
        ("payments", "category"),
        ("expenses", "category"),
        ("import_rows", "suggested_category"),
        ("category_rules", "category"),
    ):
        op.alter_column(table, column, existing_type=sa.String(16), type_=sa.String(64), existing_nullable=False)


def downgrade() -> None:
    bind = op.get_bind()
    budgets = bind.execute(sa.text(
        "SELECT family_id, month_key, category_plans_kop FROM budgets"
    )).mappings().all()
    update_budget = sa.text(
        "UPDATE budgets SET category_plans_kop=:plans WHERE family_id=:family_id AND month_key=:month_key"
    ).bindparams(sa.bindparam("plans", type_=sa.JSON()))
    for budget in budgets:
        plans = dict(budget["category_plans_kop"] or {})
        moved = sum(int(value) for key, value in plans.items() if key.startswith("custom:"))
        plans = {key: value for key, value in plans.items() if not key.startswith("custom:")}
        plans["other"] = int(plans.get("other", 0)) + moved
        bind.execute(update_budget, {
            "family_id": budget["family_id"],
            "month_key": budget["month_key"],
            "plans": plans,
        })
    for table, column in (
        ("payments", "category"),
        ("expenses", "category"),
        ("import_rows", "suggested_category"),
        ("category_rules", "category"),
    ):
        bind.execute(sa.text(f"UPDATE {table} SET {column}='other' WHERE {column} LIKE 'custom:%'"))
        op.alter_column(table, column, existing_type=sa.String(64), type_=sa.String(16), existing_nullable=False)

    op.drop_index("uq_family_categories_family_name_ci", table_name="family_categories")
    op.drop_index("ix_family_categories_family_id", table_name="family_categories")
    op.drop_table("family_categories")
