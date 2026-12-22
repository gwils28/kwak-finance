"""Carrying a month's rest to the next month (F-DSH-4, invariant 14)."""

from datetime import UTC, date, datetime
from typing import Any

import pytest
from fastapi.testclient import TestClient
from kwak_api.models import Household, SpendingCarry, User
from sqlalchemy.orm import Session

from tests.api.conftest import Clock, csrf, log_in

TODAY = datetime(2026, 12, 3, 12, tzinfo=UTC)


@pytest.fixture
def owner_client(client: TestClient, clock: Clock, owner: User) -> TestClient:
    clock.now = TODAY
    log_in(client, clock)
    return client


def _line(client: TestClient, category: str, amount: str, day: str) -> None:
    categories = {c["name"]: c["id"] for c in client.get("/api/spending/categories").json()}
    body = {"day": day, "label": "x", "amount": amount, "category_id": categories[category]}
    response = client.post("/api/spending/lines", json=body, headers=csrf(client))
    assert response.status_code == 201, response.text


def _month(client: TestClient, month: str) -> Any:
    response = client.get("/api/spending/month", params={"month": month})
    assert response.status_code == 200, response.text
    return response.json()


def _carry(client: TestClient, month: str, on: bool = True) -> int:
    path = f"/api/spending/carries/{month}"
    send = client.put if on else client.delete
    return send(path, headers=csrf(client)).status_code


def _two_months(client: TestClient) -> None:
    """November: rest 300; December: rest 50."""
    _line(client, "Salaries", "1000.00", "2026-11-01")
    _line(client, "Groceries", "-700.00", "2026-11-10")
    _line(client, "Salaries", "1000.00", "2026-12-01")
    _line(client, "Groceries", "-950.00", "2026-12-02")


def test_a_carried_rest_moves_to_the_next_month_until_undone(owner_client: TestClient) -> None:
    _two_months(owner_client)
    assert _month(owner_client, "2026-11")["carried"] is False

    assert _carry(owner_client, "2026-11") == 204
    assert _carry(owner_client, "2026-11") == 204  # twice is once
    november = _month(owner_client, "2026-11")
    assert november["carried"] is True
    assert (november["figures"]["rest"], november["figures"]["carried_out"]) == ("0.00", "300.00")
    december = _month(owner_client, "2026-12")
    assert december["carried"] is False
    assert december["figures"]["carried_in"] == "300.00"
    assert december["figures"]["rest"] == "350.00"
    assert december["previous"]["rest"] == "0.00"
    # Income is the month's own: carrying is not income.
    assert december["figures"]["income"] == "1000.00"

    assert _carry(owner_client, "2026-11", on=False) == 204
    assert _month(owner_client, "2026-12")["figures"]["rest"] == "50.00"


def test_carries_chain_across_months(owner_client: TestClient) -> None:
    _two_months(owner_client)
    _carry(owner_client, "2026-11")
    _carry(owner_client, "2026-12")
    _line(owner_client, "Groceries", "-20.00", "2027-01-05")
    january = _month(owner_client, "2027-01")
    assert january["figures"]["carried_in"] == "350.00"
    assert january["figures"]["rest"] == "330.00"


def test_reports_and_the_matrix_show_the_carried_rests(owner_client: TestClient) -> None:
    _two_months(owner_client)
    _carry(owner_client, "2026-11")
    report = owner_client.get(
        "/api/spending/report", params={"start": "2026-11", "end": "2026-12"}
    ).json()
    assert [m["rest"] for m in report["monthly"]] == ["0.00", "350.00"]
    assert report["totals"]["rest"] == "350.00"
    matrix = owner_client.get(
        "/api/spending/matrix", params={"first": "2026-11", "last": "2026-12"}
    ).json()
    assert [f["rest"] for f in matrix["figures"]] == ["0.00", "350.00"]


def _flows(client: TestClient, start: str, end: str) -> dict[tuple[str, str], str]:
    report = client.get("/api/spending/report", params={"start": start, "end": end}).json()
    return {(f["kind"], f["side"]): f["amount"] for f in report["flows"]}


def test_the_money_flows_count_the_carried_rests(owner_client: TestClient) -> None:
    """A month that spends the rest carried to it is not in deficit."""
    _two_months(owner_client)
    _line(owner_client, "Groceries", "-176.00", "2026-12-03")
    assert _flows(owner_client, "2026-12", "2026-12")["deficit", "in"] == "126.00"
    _carry(owner_client, "2026-11")
    december = _flows(owner_client, "2026-12", "2026-12")
    assert december["carried_in", "in"] == "300.00"
    assert december["unallocated", "out"] == "174.00"
    assert ("deficit", "in") not in december
    november = _flows(owner_client, "2026-11", "2026-11")
    assert november["carried_out", "out"] == "300.00"
    assert ("unallocated", "out") not in november
    # Over both months the carry stays inside the period: it is not a flow.
    both = _flows(owner_client, "2026-11", "2026-12")
    assert {kind for kind, _ in both} == {"income", "spending", "unallocated"}
    assert both["unallocated", "out"] == "174.00"


def test_a_carry_month_is_checked(owner_client: TestClient) -> None:
    assert _carry(owner_client, "2026-13") == 422


def test_another_household_carries_nothing_here(owner_client: TestClient, session: Session) -> None:
    _two_months(owner_client)
    elsewhere = Household(name="Elsewhere")
    session.add(elsewhere)
    session.flush()
    session.add(SpendingCarry(household_id=elsewhere.id, month=date(2026, 11, 1)))
    session.commit()
    assert _month(owner_client, "2026-11")["carried"] is False
    assert _month(owner_client, "2026-12")["figures"]["rest"] == "50.00"


def test_the_projected_rest_and_the_year_with_a_carry(owner_client: TestClient) -> None:
    _two_months(owner_client)
    body = {
        "label": "Rent",
        "category_id": {
            c["name"]: c["id"] for c in owner_client.get("/api/spending/categories").json()
        }["Housing"],
        "amount": "-100.00",
        "frequency": "monthly",
        "day": 28,
        "first_month": "2026-11",
    }
    owner_client.post("/api/spending/fixed", json=body, headers=csrf(owner_client))
    _carry(owner_client, "2026-11")
    # Taken before the carry out: what November will carry once the rent is paid.
    assert _month(owner_client, "2026-11")["projected_rest"] == "200.00"
    year = owner_client.get("/api/spending/year", params={"year": "2026"}).json()
    assert year["totals"]["rest"] == "350.00"
    assert year["totals"]["carried_in"] == year["totals"]["carried_out"] == "300.00"
