"""add spending carries: a month's rest carried to the next month (F-DSH-4)

Revision ID: 2067f2ccb8b8
Revises: fa4d3abca7b3
Create Date: 2026-12-03 12:55:38.508297
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "2067f2ccb8b8"
down_revision: str | None = "fa4d3abca7b3"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "spending_carry",
        sa.Column("household_id", sa.Uuid(), nullable=False),
        sa.Column("month", sa.Date(), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "extract(day FROM month) = 1", name=op.f("ck_spending_carry_month_start")
        ),
        sa.ForeignKeyConstraint(
            ["household_id"],
            ["household.id"],
            name=op.f("fk_spending_carry_household_id_household"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_spending_carry")),
        sa.UniqueConstraint(
            "household_id", "month", name=op.f("uq_spending_carry_household_id_month")
        ),
    )


def downgrade() -> None:
    op.drop_table("spending_carry")
