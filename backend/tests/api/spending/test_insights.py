"""The statistics of a spending report (F-DSH-7)."""

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from kwak_api.auth.passwords import hash_password
from kwak_api.models import Household, Role, SpendingCategory, SpendingLine, User
from kwak_core.categories import CategoryKind
from sqlalchemy.orm import Session

from tests.api.conftest import PASSWORD, Clock, csrf, log_in

TODAY = datetime(2026, 12, 22, 12, tzinfo=UTC)


@pytest.fixture
def owner_client(client: TestClient, clock: Clock, owner: User) -> TestClient:
    clock.now = TODAY
    log_in(client, clock)
    return client


def _ids(client: TestClient) -> dict[str, str]:
    return {c["name"]: c["id"] for c in client.get("/api/spending/categories").json()}


def _line(client: TestClient, category: str, amount: str, day: str, label: str = "x") -> None:
    body = {"day": day, "label": label, "amount": amount, "category_id": _ids(client)[category]}
    response = client.post("/api/spending/lines", json=body, headers=csrf(client))
    assert response.status_code == 201, response.text


def _get(client: TestClient, path: str, **params: str) -> Any:
    response = client.get(f"/api/spending/report/{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def _autumn(client: TestClient) -> None:
    _line(client, "Salaries", "2000.00", "2026-11-01")
    for day in ("03", "10", "17", "18"):
        _line(client, "Leisure", "-30.00", f"2026-11-{day}")
    _line(client, "Groceries", "-500.00", "2026-11-28")  # after the 20th: not compared
    _line(client, "Salaries", "2000.00", "2026-12-01")
    for day in ("02", "05", "09", "12", "16", "20"):
        _line(client, "Leisure", "-35.00", f"2026-12-{day}")


def test_what_changed_is_compared_up_to_the_last_day_entered(owner_client: TestClient) -> None:
    _autumn(owner_client)
    r = _get(owner_client, "insights", start="2026-12", end="2026-12")
    c = r["comparison"]
    assert (c["before_start"], c["day"], c["whole"]) == ("2026-11", 20, True)
    [leisure] = c["changes"]
    assert (leisure["before"], leisure["after"], leisure["change"]) == ("120.00", "210.00", "90.00")
    assert (leisure["often"], leisure["dearer"], leisure["fixed"]) == ("65.00", "25.00", "0.00")
    assert (leisure["count_before"], leisure["count_after"], leisure["verdict"]) == (4, 6, "few")


def test_without_a_period_before_the_last_month_is_compared_with_the_one_before(
    owner_client: TestClient,
) -> None:
    _autumn(owner_client)
    c = _get(owner_client, "insights", start="2026-11", end="2026-12")["comparison"]
    assert (c["start"], c["before_start"], c["whole"]) == ("2026-12", "2026-11", False)
    # The first month has nothing before it.
    assert _get(owner_client, "insights", start="2026-11", end="2026-11")["comparison"] is None


def test_the_room_the_usual_month_and_the_ranking(owner_client: TestClient) -> None:
    _autumn(owner_client)
    _line(owner_client, "Housing", "-900.00", "2026-12-05", "Rent")
    ids = _ids(owner_client)
    body = {
        "label": "Rent",
        "category_id": ids["Housing"],
        "amount": "-900.00",
        "frequency": "monthly",
        "day": 5,
        "first_month": "2026-12",
    }
    assert (
        owner_client.post("/api/spending/fixed", json=body, headers=csrf(owner_client)).status_code
        == 201
    )
    r = _get(owner_client, "insights", start="2026-12", end="2026-12")
    assert r["room"] == {
        "fixed_mandatory": "900.00",
        "fixed_optional": "0.00",
        "variable_essential": "0.00",
        "variable_chosen": "210.00",
    }
    assert (r["usual_month"], r["usual_months"], r["below_zero"]) == ("620.00", 1, 0)
    assert r["ranking"] == [ids["Housing"], ids["Groceries"], ids["Leisure"]]
    assert r["swing"] is None
    # Rent is fixed: it is not among the purchases.
    assert len(r["dots"]) == 6
    # The ranking follows all the lines, whatever the period.
    november = _get(owner_client, "insights", start="2026-11", end="2026-11")
    assert november["ranking"] == r["ranking"]


def test_an_unusual_line_is_named(owner_client: TestClient) -> None:
    for day in range(1, 11):
        _line(owner_client, "Groceries", f"-{60 + day}.00", f"2026-12-{day:02}")
    _line(owner_client, "Groceries", "-265.00", "2026-12-15", "Christmas")
    dots = _get(owner_client, "insights", start="2026-12", end="2026-12")["dots"]
    [odd] = [d for d in dots if d["unusual"]]
    assert (odd["label"], odd["amount"], odd["ratio"]) == ("Christmas", "265.00", "4.02")


def test_months_below_zero_leave_out_the_running_one(owner_client: TestClient) -> None:
    for month in ("10", "11", "12"):
        _line(owner_client, "Groceries", "-10.00", f"2026-{month}-05")
    assert _get(owner_client, "insights", start="2026-12", end="2026-12")["below_zero"] == 2


def test_the_pace_of_a_month_and_of_one_category(owner_client: TestClient) -> None:
    _autumn(owner_client)
    p = _get(owner_client, "pace", month="2026-12")
    assert (p["day"], len(p["current"]), p["current"][-1]) == (20, 20, "210.00")
    assert [m["month"] for m in p["past"]] == ["2026-11"]
    assert (p["past"][0]["spent"][-1], p["low"]) == ("620.00", [])
    leisure = _get(owner_client, "pace", month="2026-12", category_id=_ids(owner_client)["Leisure"])
    assert leisure["middle"][-1] == "120.00"
    november = _get(owner_client, "pace", month="2026-11")
    assert (november["day"], len(november["current"]), november["past"]) == (None, 30, [])


def test_nothing_entered_says_nothing(owner_client: TestClient) -> None:
    r = _get(owner_client, "insights", start="2026-12", end="2026-12")
    assert (r["comparison"], r["dots"], r["usual_month"]) == (None, [], None)
    assert _get(owner_client, "pace", month="2026-12")["current"] == []


def test_another_household_is_never_read(owner_client: TestClient, session: Session) -> None:
    elsewhere = Household(name="Elsewhere")
    session.add(elsewhere)
    session.flush()
    category = SpendingCategory(
        household_id=elsewhere.id, name="Theirs", kind=CategoryKind.EXPENSE, position=1
    )
    stranger = User(
        household_id=elsewhere.id,
        email="stranger@example.com",
        display_name="Stranger",
        password_hash=hash_password(PASSWORD),
        role=Role.OWNER,
    )
    session.add_all([category, stranger])
    session.flush()
    session.add(
        SpendingLine(
            household_id=elsewhere.id,
            day=date(2026, 12, 2),
            label="Secret",
            amount=Decimal("-50.00"),
            category_id=category.id,
            entered_by_id=stranger.id,
        )
    )
    session.commit()
    _autumn(owner_client)
    r = _get(owner_client, "insights", start="2026-12", end="2026-12")
    assert "Secret" not in str(r)
    assert "Theirs" not in str(r)
    for theirs in (category.id, uuid4()):
        response = owner_client.get(
            "/api/spending/report/pace", params={"month": "2026-12", "category_id": str(theirs)}
        )
        assert response.status_code == 404


def test_the_statistics_need_a_session_and_a_real_period(client: TestClient) -> None:
    for path in ("insights?start=2026-12&end=2026-12", "pace?month=2026-12"):
        assert client.get(f"/api/spending/report/{path}").status_code == 401


def test_an_impossible_period_is_refused(owner_client: TestClient) -> None:
    for path in ("insights?start=2026-12&end=2026-11", "pace?month=2027-02"):
        assert owner_client.get(f"/api/spending/report/{path}").status_code == 422


def test_a_running_period_is_compared_with_the_same_months_as_the_report(
    owner_client: TestClient,
) -> None:
    _line(owner_client, "Leisure", "-10.00", "2026-01-05")
    _autumn(owner_client)
    asked = {"start": "2026-10", "end": "2027-03"}
    report = owner_client.get("/api/spending/report", params=asked).json()
    c = _get(owner_client, "insights", **asked)["comparison"]
    assert (report["end"], report["previous_start"]) == ("2026-12", "2026-04")
    assert (c["start"], c["end"]) == (report["start"], report["end"])
    assert (c["before_start"], c["before_end"]) == (
        report["previous_start"],
        report["previous_end"],
    )
