from decimal import Decimal
from uuid import uuid4

import pytest
from hypothesis import given
from hypothesis import strategies as st
from kwak_core.budget import (
    BudgetStatus,
    Month,
    budget_status,
    build_matrix,
    month_range,
    target_for,
)

D = Decimal
FOOD, GROCERIES, BAKERY, HOUSING = uuid4(), uuid4(), uuid4(), uuid4()
CATEGORIES = [
    (FOOD, None, "Food"),
    (GROCERIES, FOOD, "Groceries"),
    (BAKERY, FOOD, "Bakery"),
    (HOUSING, None, "Housing"),
]
JAN, FEB, MAR = Month(2026, 1), Month(2026, 2), Month(2026, 3)


@pytest.mark.parametrize(
    ("spent", "target", "status"),
    [
        ("94.99", "100", BudgetStatus.UNDER),
        ("95.00", "100", BudgetStatus.ON),
        ("100", "100", BudgetStatus.ON),
        ("105.00", "100", BudgetStatus.ON),
        ("105.01", "100", BudgetStatus.OVER),
        ("0", "0", BudgetStatus.ON),
        ("1", "0", BudgetStatus.OVER),
        ("50", None, BudgetStatus.NONE),
    ],
)
def test_status_uses_a_5_percent_band(spent: str, target: str | None, status: BudgetStatus) -> None:
    assert budget_status(D(spent), None if target is None else D(target)) is status


@pytest.mark.parametrize(
    ("saved", "objective", "status"),
    [
        ("94.99", "100", BudgetStatus.BEHIND),
        ("95.00", "100", BudgetStatus.ON),
        ("105.00", "100", BudgetStatus.ON),
        ("105.01", "100", BudgetStatus.AHEAD),
        ("0", "0", BudgetStatus.ON),
        ("1", "0", BudgetStatus.AHEAD),
        ("-1", "0", BudgetStatus.BEHIND),
        ("50", None, BudgetStatus.NONE),
    ],
)
def test_an_objective_is_a_minimum(saved: str, objective: str | None, status: BudgetStatus) -> None:
    target = None if objective is None else D(objective)
    assert budget_status(D(saved), target, minimum=True) is status


@pytest.mark.parametrize(
    ("amount", "target", "minimum", "status"),
    [
        ("160.00", "100", False, BudgetStatus.OVER),
        ("160.01", "100", False, BudgetStatus.FAR_OVER),
        ("40.00", "20", False, BudgetStatus.OVER),
        ("40.01", "20", False, BudgetStatus.FAR_OVER),
        ("2110.00", "1400", False, BudgetStatus.OVER),
        ("2110.01", "1400", False, BudgetStatus.FAR_OVER),
        ("0", "100", False, BudgetStatus.UNDER),
        ("10.00", "0", False, BudgetStatus.OVER),
        ("10.01", "0", False, BudgetStatus.FAR_OVER),
        ("40.00", "100", True, BudgetStatus.BEHIND),
        ("39.99", "100", True, BudgetStatus.FAR_BEHIND),
        ("0", "20", True, BudgetStatus.BEHIND),
        ("-0.01", "20", True, BudgetStatus.FAR_BEHIND),
        ("200", "100", True, BudgetStatus.FAR_AHEAD),
        ("-10.01", "0", True, BudgetStatus.FAR_BEHIND),
        ("50", None, True, BudgetStatus.NONE),
    ],
)
def test_the_wrong_side_of_a_target_is_critical_beyond_half_of_it_and_10_euros(
    amount: str, target: str | None, minimum: bool, status: BudgetStatus
) -> None:
    wanted = None if target is None else D(target)
    assert budget_status(D(amount), wanted, months=1, minimum=minimum) is status


@pytest.mark.parametrize(
    ("amount", "target", "maximum", "minimum"),
    [
        ("90.00", "100", BudgetStatus.ON, BudgetStatus.ON),
        ("110.00", "100", BudgetStatus.ON, BudgetStatus.ON),
        ("89.99", "100", BudgetStatus.UNDER, BudgetStatus.BEHIND),
        ("110.01", "100", BudgetStatus.OVER, BudgetStatus.AHEAD),
        ("26.00", "20", BudgetStatus.ON, BudgetStatus.ON),
        ("26.01", "20", BudgetStatus.OVER, BudgetStatus.AHEAD),
        ("1475.00", "1400", BudgetStatus.ON, BudgetStatus.ON),
        ("1475.01", "1400", BudgetStatus.OVER, BudgetStatus.AHEAD),
        ("5.00", "0", BudgetStatus.ON, BudgetStatus.ON),
        ("5.01", "0", BudgetStatus.OVER, BudgetStatus.AHEAD),
    ],
)
def test_a_month_is_on_target_within_5_percent_and_5_euros(
    amount: str, target: str, maximum: BudgetStatus, minimum: BudgetStatus
) -> None:
    assert budget_status(D(amount), D(target), months=1) is maximum
    assert budget_status(D(amount), D(target), months=1, minimum=True) is minimum


@pytest.mark.parametrize(
    ("amount", "target", "minimum", "status"),
    [
        ("3760.00", "2500", True, BudgetStatus.AHEAD),
        ("3760.01", "2500", True, BudgetStatus.FAR_AHEAD),
        ("40.00", "20", True, BudgetStatus.AHEAD),
        ("40.01", "20", True, BudgetStatus.FAR_AHEAD),
        ("0", "200", False, BudgetStatus.UNDER),
        ("50.00", "300", False, BudgetStatus.UNDER),
        ("49.99", "300", False, BudgetStatus.FAR_UNDER),
        ("599.99", "1400", False, BudgetStatus.FAR_UNDER),
    ],
)
def test_the_right_side_of_a_target_has_a_far_step_too(
    amount: str, target: str, minimum: bool, status: BudgetStatus
) -> None:
    assert budget_status(D(amount), D(target), months=1, minimum=minimum) is status


@given(target=st.decimals(0, 200, places=2), spent=st.decimals(0, 1000, places=2))
def test_spending_is_never_far_under_a_target_of_200_euros_or_less(
    target: Decimal, spent: Decimal
) -> None:
    assert budget_status(spent, target, months=1) is not BudgetStatus.FAR_UNDER


def test_spending_is_not_far_under_before_its_month_is_settled() -> None:
    assert budget_status(D("0"), D("1400"), months=1, settled=False) is BudgetStatus.UNDER
    targets = {HOUSING: [(JAN, D("1400"))], PEA: [(JAN, D("100"))]}
    matrix = build_matrix(
        CATEGORIES,
        targets,
        {(PEA, JAN): D("500"), (PEA, FEB): D("500")},
        [JAN, FEB],
        savings=SAVINGS_CATEGORIES,
        unsettled={FEB},
    )
    housing = next(r for r in matrix.rows if r.category_id == HOUSING)
    expected = [BudgetStatus.FAR_UNDER, BudgetStatus.UNDER]
    assert [c.status for c in housing.cells] == expected
    assert [c.status for c in matrix.total.cells] == expected
    # Money received or saved is already there.
    assert {c.status for c in matrix.savings_total.cells} == {BudgetStatus.FAR_AHEAD}


def test_a_refund_on_a_zero_target_is_on_target() -> None:
    assert budget_status(D("-500"), D("0"), months=1) is BudgetStatus.ON


@given(
    target=st.decimals(0, 10_000, places=2),
    gap=st.decimals(0, 10, places=2),
    minimum=st.booleans(),
)
def test_a_gap_of_10_euros_or_less_is_never_critical(
    target: Decimal, gap: Decimal, minimum: bool
) -> None:
    amount = target - gap if minimum else target + gap
    status = budget_status(amount, target, minimum=minimum, months=1)
    assert status not in {BudgetStatus.FAR_OVER, BudgetStatus.FAR_BEHIND}


def test_without_months_nothing_is_critical() -> None:
    # The goals' statuses (F-GOAL-4) have no critical step.
    assert budget_status(D("10"), D("100"), minimum=True) is BudgetStatus.BEHIND
    assert budget_status(D("500"), D("100")) is BudgetStatus.OVER
    assert budget_status(D("500"), D("100"), minimum=True) is BudgetStatus.AHEAD


def test_the_band_is_a_setting() -> None:
    assert budget_status(D("108"), D("100"), band=D("0.10")) is BudgetStatus.ON


def test_month_range_is_inclusive_and_crosses_years() -> None:
    assert month_range(Month(2025, 11), Month(2026, 2)) == [
        Month(2025, 11),
        Month(2025, 12),
        Month(2026, 1),
        Month(2026, 2),
    ]


def test_a_target_applies_from_its_month_until_changed() -> None:
    history = [(JAN, D("400")), (MAR, D("450"))]
    assert target_for(history, Month(2025, 12)) is None
    assert target_for(history, JAN) == D("400")
    assert target_for(history, FEB) == D("400")
    assert target_for(history, MAR) == D("450")
    assert target_for([(JAN, D("400")), (FEB, None)], MAR) is None  # removed


def _matrix(
    spending: dict[tuple[object, Month], Decimal],
    targets: dict[object, list[tuple[Month, Decimal | None]]],
):  # type: ignore[no-untyped-def]
    return build_matrix(CATEGORIES, targets, spending, [JAN, FEB, MAR])


def test_a_cell_shows_spending_gap_in_euros_and_percent_and_status() -> None:
    matrix = _matrix({(GROCERIES, JAN): D("440")}, {GROCERIES: [(JAN, D("400"))]})
    cell = next(r for r in matrix.rows if r.category_id == GROCERIES).cells[0]
    assert (cell.spent, cell.target, cell.gap, cell.gap_ratio) == (
        D("440"),
        D("400"),
        D("40"),
        D("0.1"),
    )
    assert cell.status is BudgetStatus.OVER


def test_a_parent_adds_its_children_and_uses_their_targets_unless_it_has_one() -> None:
    spending = {(GROCERIES, JAN): D("300"), (BAKERY, JAN): D("50"), (FOOD, JAN): D("10")}
    children_only = _matrix(spending, {GROCERIES: [(JAN, D("300"))], BAKERY: [(JAN, D("60"))]})
    food = next(r for r in children_only.rows if r.category_id == FOOD)
    assert (food.cells[0].spent, food.cells[0].target) == (D("360"), D("360"))
    own = _matrix(spending, {FOOD: [(JAN, D("500"))], GROCERIES: [(JAN, D("300"))]})
    assert next(r for r in own.rows if r.category_id == FOOD).cells[0].target == D("500")


def test_rows_come_parent_first_then_children() -> None:
    matrix = _matrix({}, {})
    assert [(r.name, r.level) for r in matrix.rows] == [
        ("Food", 0),
        ("Bakery", 1),
        ("Groceries", 1),
        ("Housing", 0),
    ]


def test_uncategorised_spending_has_its_own_row_and_counts_in_the_total() -> None:
    matrix = _matrix({(None, FEB): D("25"), (HOUSING, FEB): D("700")}, {})
    assert matrix.uncategorised.cells[1].spent == D("25")
    assert matrix.total.cells[1].spent == D("725")


amounts = st.integers(min_value=-500_00, max_value=5_000_00).map(lambda c: Decimal(c) / 100)
spending_strategy = st.dictionaries(
    st.tuples(
        st.sampled_from([FOOD, GROCERIES, BAKERY, HOUSING, None]), st.sampled_from([JAN, FEB, MAR])
    ),
    amounts,
    max_size=15,
)


@given(spending_strategy)
def test_the_total_row_is_every_top_level_row_plus_uncategorised(spending: dict) -> None:  # type: ignore[type-arg]
    matrix = _matrix(spending, {})
    for i, month in enumerate([JAN, FEB, MAR]):
        top = sum((r.cells[i].spent for r in matrix.rows if r.level == 0), Decimal(0))
        assert matrix.total.cells[i].spent == top + matrix.uncategorised.cells[i].spent
        assert matrix.total.cells[i].spent == sum(
            (v for (_, m), v in spending.items() if m == month), Decimal(0)
        )


def test_the_total_target_is_the_sum_of_top_level_targets() -> None:
    matrix = _matrix({}, {GROCERIES: [(JAN, D("400"))], HOUSING: [(JAN, D("800"))]})
    assert matrix.total.target == D("1200")
    assert _matrix({}, {}).total.target is None


def test_a_row_says_when_its_target_is_its_childrens_sum() -> None:
    children = _matrix({}, {GROCERIES: [(JAN, D("300"))]})
    food = next(r for r in children.rows if r.category_id == FOOD)
    assert (food.target, food.target_from_children) == (D("300"), True)
    own = _matrix({}, {FOOD: [(JAN, D("500"))]})
    assert next(r for r in own.rows if r.category_id == FOOD).target_from_children is False


PEA, LIVRET, SAVINGS = uuid4(), uuid4(), uuid4()
SAVINGS_CATEGORIES = [
    (SAVINGS, None, "Savings"),
    (LIVRET, SAVINGS, "Livret"),
    (PEA, SAVINGS, "PEA"),
]


def test_savings_have_their_own_section_and_total_apart_from_spending() -> None:
    matrix = build_matrix(
        CATEGORIES,
        {PEA: [(JAN, D("300"))], LIVRET: [(JAN, D("100"))], HOUSING: [(JAN, D("800"))]},
        {(HOUSING, JAN): D("800"), (PEA, JAN): D("300"), (LIVRET, JAN): D("50")},
        [JAN],
        savings=SAVINGS_CATEGORIES,
    )
    assert [r.name for r in matrix.savings] == ["Savings", "Livret", "PEA"]
    assert [r.category_id for r in matrix.rows] == [FOOD, BAKERY, GROCERIES, HOUSING]
    assert (matrix.total.cells[0].spent, matrix.total.target) == (D("800"), D("800"))
    total = matrix.savings_total
    assert (total.cells[0].spent, total.target) == (D("350"), D("400"))
    assert total.cells[0].status is BudgetStatus.BEHIND
    livret, pea = matrix.savings[1], matrix.savings[2]
    assert (livret.cells[0].status, pea.cells[0].status) == (
        BudgetStatus.BEHIND,
        BudgetStatus.ON,
    )


def test_without_savings_categories_the_savings_section_is_empty() -> None:
    matrix = _matrix({}, {})
    assert matrix.savings == []
    assert matrix.savings_total.cells[1].spent == 0
    assert matrix.savings_total.target is None
