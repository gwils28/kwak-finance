from collections.abc import Iterator

import pytest
from alembic import command
from kwak_api.db import Base
from kwak_api.migrate import alembic_config
from sqlalchemy import Connection, Engine, text

REVISION = "8b250e2fa490"


@pytest.fixture
def clean(engine: Engine) -> Iterator[None]:
    yield
    with engine.begin() as conn:
        tables = ", ".join(t.name for t in Base.metadata.sorted_tables)
        conn.execute(text(f"TRUNCATE {tables}"))


def _category(conn: Connection, household: str, name: str, kind: str, preset: str | None) -> str:
    category: str = conn.scalar(
        text(
            "INSERT INTO spending_category (id, household_id, name, kind, preset, position)"
            " VALUES (gen_random_uuid(), :h, :n, :k, :p, 0) RETURNING id"
        ),
        {"h": household, "n": name, "k": kind, "p": preset},
    )
    return category


def _fixed(conn: Connection, household: str, category: str, label: str) -> None:
    conn.execute(
        text(
            "INSERT INTO fixed_expense"
            " (id, household_id, label, category_id, amount, frequency, day, first_month)"
            " VALUES (gen_random_uuid(), :h, :l, :c, -10, 'monthly', 1, '2026-01-01')"
        ),
        {"h": household, "l": label, "c": category},
    )


@pytest.mark.usefixtures("clean")
def test_no_fixed_expense_leaves_the_precautions_base_on_upgrade(
    database_url: str, engine: Engine
) -> None:
    config = alembic_config(database_url)
    command.downgrade(config, f"{REVISION}-1")
    with engine.begin() as conn:
        household: str = conn.scalar(
            text("INSERT INTO household (id, name) VALUES (gen_random_uuid(), 'h') RETURNING id")
        )
        # A default category keeps its preset whatever its name became.
        home = _category(conn, household, "Chez nous", "expense", "housing")
        subscriptions = _category(conn, household, "Abonnements", "expense", "subscriptions")
        savings = _category(conn, household, "Épargne", "savings", "savings")
        _fixed(conn, household, home, "Loyer")
        _fixed(conn, household, subscriptions, "Netflix")
        _fixed(conn, household, savings, "Livret")

    command.upgrade(config, "head")

    with engine.connect() as conn:
        essential = dict(conn.execute(text("SELECT name, essential FROM spending_category")).all())
        mandatory = dict(conn.execute(text("SELECT label, mandatory FROM fixed_expense")).all())
    assert essential == {"Chez nous": True, "Abonnements": False, "Épargne": False}
    # The rent follows its category; Netflix counted until now, so it still does.
    assert mandatory == {"Loyer": None, "Netflix": True, "Livret": None}
