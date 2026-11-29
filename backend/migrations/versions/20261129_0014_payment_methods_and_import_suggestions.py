"""Способы оплаты и скрытие предложений импорта.

Revision ID: 0014
Revises: 0013
"""
from alembic import op
import sqlalchemy as sa


revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("UPDATE payments SET payment_method='online' WHERE payment_method='manual'")
    op.alter_column(
        "payments", "payment_method", existing_type=sa.String(8),
        server_default="online", existing_nullable=False,
    )
    op.add_column(
        "import_rows", sa.Column("dismissed", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "import_rows", sa.Column("view_count", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    op.add_column("import_rows", sa.Column("last_viewed_on", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("import_rows", "last_viewed_on")
    op.drop_column("import_rows", "view_count")
    op.drop_column("import_rows", "dismissed")
    op.execute("UPDATE payments SET payment_method='manual' WHERE payment_method IN ('online', 'transfer')")
    op.alter_column(
        "payments", "payment_method", existing_type=sa.String(8),
        server_default="manual", existing_nullable=False,
    )
