"""Автопополнение счёта и настройка уведомлений о тратах на поделить.

Revision ID: 0016
Revises: 0013
"""
from alembic import op
import sqlalchemy as sa


revision = "0016"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "members",
        sa.Column("split_notifications", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )
    op.create_table(
        "auto_topup_rules",
        sa.Column("id", sa.String(36), primary_key=True),
        sa.Column("family_id", sa.String(36), sa.ForeignKey("families.id", ondelete="CASCADE"), nullable=False),
        sa.Column("member_id", sa.String(36), sa.ForeignKey("members.id", ondelete="CASCADE"), nullable=False),
        sa.Column("amount_kop", sa.BigInteger(), nullable=False),
        sa.Column("frequency", sa.String(8), nullable=False),
        sa.Column("day_of_week", sa.Integer(), nullable=True),
        sa.Column("day_of_month", sa.Integer(), nullable=True),
        sa.Column("last_day", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("next_run_on", sa.Date(), nullable=False),
        sa.Column("created_at", sa.BigInteger(), nullable=False),
        sa.Column("updated_at", sa.BigInteger(), nullable=False),
        sa.CheckConstraint("frequency IN ('weekly', 'monthly')", name="ck_auto_topup_frequency"),
        sa.CheckConstraint(
            "(frequency = 'weekly' AND day_of_week BETWEEN 1 AND 7 AND day_of_month IS NULL AND last_day = false) "
            "OR (frequency = 'monthly' AND day_of_week IS NULL AND "
            "((day_of_month BETWEEN 1 AND 28 AND last_day = false) OR (day_of_month IS NULL AND last_day = true)))",
            name="ck_auto_topup_schedule",
        ),
    )
    op.create_index("ix_auto_topup_rules_family_id", "auto_topup_rules", ["family_id"])
    op.create_index("ix_auto_topup_rules_member_id", "auto_topup_rules", ["member_id"])
    op.create_index("ix_auto_topup_rules_due", "auto_topup_rules", ["enabled", "next_run_on"])

    op.add_column(
        "account_contributions",
        sa.Column("source", sa.String(20), nullable=False, server_default="manual"),
    )
    op.add_column(
        "account_contributions",
        sa.Column(
            "auto_topup_rule_id",
            sa.String(36),
            sa.ForeignKey("auto_topup_rules.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_unique_constraint(
        "uq_account_contributions_auto_topup_run",
        "account_contributions",
        ["auto_topup_rule_id", "date"],
    )

    # Выход и исключение проходят через разные сервисы. Триггер гарантирует одно правило:
    # как только участник перестал быть активным, его расписания больше не исполняются.
    op.execute("""
        CREATE FUNCTION disable_auto_topups_for_inactive_member() RETURNS trigger AS $$
        BEGIN
            IF NEW.left_at IS NOT NULL OR NEW.status <> 'active' THEN
                UPDATE auto_topup_rules
                   SET enabled = false,
                       updated_at = (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::bigint
                 WHERE member_id = NEW.id AND enabled = true;
            END IF;
            RETURN NEW;
        END;
        $$ LANGUAGE plpgsql
    """)
    op.execute("""
        CREATE TRIGGER trg_disable_auto_topups_for_inactive_member
        AFTER UPDATE OF left_at, status ON members
        FOR EACH ROW
        WHEN (OLD.left_at IS DISTINCT FROM NEW.left_at OR OLD.status IS DISTINCT FROM NEW.status)
        EXECUTE FUNCTION disable_auto_topups_for_inactive_member()
    """)


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS trg_disable_auto_topups_for_inactive_member ON members")
    op.execute("DROP FUNCTION IF EXISTS disable_auto_topups_for_inactive_member()")
    op.drop_constraint(
        "uq_account_contributions_auto_topup_run", "account_contributions", type_="unique"
    )
    op.drop_column("account_contributions", "auto_topup_rule_id")
    op.drop_column("account_contributions", "source")
    op.drop_index("ix_auto_topup_rules_due", table_name="auto_topup_rules")
    op.drop_index("ix_auto_topup_rules_member_id", table_name="auto_topup_rules")
    op.drop_index("ix_auto_topup_rules_family_id", table_name="auto_topup_rules")
    op.drop_table("auto_topup_rules")
    op.drop_column("members", "split_notifications")
