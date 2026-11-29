"""Согласия, шифрование чувствительных полей и семейный журнал.

Revision ID: 0013
Revises: 0012
"""
import json

from alembic import op
import sqlalchemy as sa

from app.encryption import get_field_cipher


revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

POLICY_VERSION = "2026-11-29"


def upgrade() -> None:
    op.add_column("members", sa.Column("pd_consent_at", sa.BigInteger(), nullable=True))
    op.add_column("members", sa.Column("pd_consent_version", sa.String(20), nullable=True))
    op.execute(sa.text(
        "UPDATE members SET pd_consent_at=(EXTRACT(EPOCH FROM clock_timestamp())*1000)::bigint, "
        "pd_consent_version=:version"
    ).bindparams(version=POLICY_VERSION))

    op.alter_column("members", "login_id", existing_type=sa.String(11), type_=sa.Text(), existing_nullable=True)
    op.alter_column("payments", "payment_details", existing_type=sa.JSON(), type_=sa.Text(),
                    postgresql_using="payment_details::text", existing_nullable=True)
    bind = op.get_bind()
    cipher = get_field_cipher()
    member_rows = bind.execute(sa.text(
        "SELECT id, login_id FROM members WHERE login_id IS NOT NULL"
    )).fetchall()
    for member_id, value in member_rows:
        bind.execute(sa.text("UPDATE members SET login_id=:value WHERE id=:id"),
                     {"id": member_id, "value": cipher.encrypt(value)})
    payment_rows = bind.execute(sa.text(
        "SELECT id, payment_details FROM payments WHERE payment_details IS NOT NULL"
    )).fetchall()
    for payment_id, value in payment_rows:
        parsed = json.loads(value)
        if parsed is None:  # JSON null из старой JSON-колонки превращаем в обычный SQL NULL.
            bind.execute(sa.text("UPDATE payments SET payment_details=NULL WHERE id=:id"), {"id": payment_id})
            continue
        if not isinstance(parsed, dict):
            raise RuntimeError(f"payment_details платежа {payment_id} должны быть JSON-объектом")
        normalized = json.dumps(parsed, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
        bind.execute(sa.text("UPDATE payments SET payment_details=:value WHERE id=:id"),
                     {"id": payment_id, "value": cipher.encrypt(normalized)})

    op.create_table(
        "audit_events",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("family_id", sa.String(36), sa.ForeignKey("families.id", ondelete="CASCADE"), nullable=True),
        sa.Column("actor_id", sa.String(36), sa.ForeignKey("members.id", ondelete="SET NULL"), nullable=True),
        sa.Column("action", sa.String(64), nullable=False),
        sa.Column("entity_type", sa.String(40), nullable=True),
        sa.Column("entity_id", sa.String(36), nullable=True),
        sa.Column("summary", sa.String(300), nullable=False),
        sa.Column("request_id", sa.String(64), nullable=True),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
    )
    op.create_index("ix_audit_events_family_id", "audit_events", ["family_id"])
    op.create_index("ix_audit_events_actor_id", "audit_events", ["actor_id"])
    op.create_index("ix_audit_events_created_at", "audit_events", ["created_at"])
    op.create_index("ix_audit_events_family_cursor", "audit_events", ["family_id", "created_at", "id"])


def downgrade() -> None:
    op.drop_index("ix_audit_events_family_cursor", table_name="audit_events")
    op.drop_index("ix_audit_events_created_at", table_name="audit_events")
    op.drop_index("ix_audit_events_actor_id", table_name="audit_events")
    op.drop_index("ix_audit_events_family_id", table_name="audit_events")
    op.drop_table("audit_events")

    bind = op.get_bind()
    cipher = get_field_cipher()
    member_rows = bind.execute(sa.text(
        "SELECT id, login_id FROM members WHERE login_id IS NOT NULL"
    )).fetchall()
    for member_id, value in member_rows:
        bind.execute(sa.text("UPDATE members SET login_id=:value WHERE id=:id"),
                     {"id": member_id, "value": cipher.decrypt(value)})
    payment_rows = bind.execute(sa.text(
        "SELECT id, payment_details FROM payments WHERE payment_details IS NOT NULL"
    )).fetchall()
    for payment_id, value in payment_rows:
        bind.execute(sa.text("UPDATE payments SET payment_details=:value WHERE id=:id"),
                     {"id": payment_id, "value": cipher.decrypt(value)})
    op.alter_column("payments", "payment_details", existing_type=sa.Text(), type_=sa.JSON(),
                    postgresql_using="payment_details::json", existing_nullable=True)
    op.alter_column("members", "login_id", existing_type=sa.Text(), type_=sa.String(11), existing_nullable=True)
    op.drop_column("members", "pd_consent_version")
    op.drop_column("members", "pd_consent_at")
