"""add essential categories and mandatory fixed expenses

The essential monthly base (F-GOAL-2) counts the mandatory fixed expenses and the variable
spending of the essential categories (F-CAT-7, F-FIX-5). The default categories that are
essential are marked by their preset (a category renamed before presets existed, or added by
hand, has none and stays unmarked: the guide asks the household to check). Until now every
fixed expense in an expense category counted towards the precaution: those in a category left
unmarked are said mandatory, so that none leaves the base by itself; the household unticks the
ones it could cut.

Revision ID: 8b250e2fa490
Revises: 2067f2ccb8b8
Create Date: 2026-12-18 14:28:01.191453
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "8b250e2fa490"
down_revision: str | None = "2067f2ccb8b8"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("fixed_expense", sa.Column("mandatory", sa.Boolean(), nullable=True))
    op.add_column(
        "spending_category",
        sa.Column("essential", sa.Boolean(), server_default=sa.text("false"), nullable=False),
    )
    op.execute(
        """
        UPDATE spending_category SET essential = true
        WHERE kind = 'expense'
          AND preset IN ('housing', 'groceries', 'transport', 'children', 'health')
        """
    )
    op.execute(
        """
        UPDATE fixed_expense f SET mandatory = true
        FROM spending_category c
        WHERE c.id = f.category_id AND c.kind = 'expense' AND NOT c.essential
        """
    )


def downgrade() -> None:
    op.drop_column("spending_category", "essential")
    op.drop_column("fixed_expense", "mandatory")
