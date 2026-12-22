"""The statistics of a spending report (F-DSH-7, invariants 54 to 56)."""

from datetime import date
from decimal import Decimal
from uuid import UUID, uuid4

from hypothesis import given
from hypothesis import strategies as st
from kwak_core.budget import Month, month_range
from kwak_core.fixed import FixedExpense, FixedFrequency
from kwak_core.forecast import Piece
from kwak_core.spending_insights import (
    Purchase,
    Verdict,
    below_zero,
    change,
    changes,
    is_unusual,
    last_day,
    pace,
    purchases,
    quantile,
    room,
    swing,
    total,
    up_to,
    usual,
)

D = Decimal
OUT, FOOD, HOME = uuid4(), uuid4(), uuid4()
NOV, DEC = Month(2026, 11), Month(2026, 12)


def buy(
    amount: str | Decimal, day: date = date(2026, 12, 5), category: UUID = OUT, fixed: bool = False
) -> Purchase:
    return Purchase(category, day, D(amount), "x", fixed)


def test_more_often_and_dearer_share_the_change() -> None:
    """The guide's first example: 4 outings at 30, then 6 at 35."""
    c = change(OUT, [buy("30.00")] * 4, [buy("35.00")] * 6)
    assert (c.often, c.dearer, c.fixed, c.change) == (D("65.00"), D("25.00"), 0, D("90.00"))
    assert (c.count_before, c.count_after) == (4, 6)
    assert (c.average_before, c.average_after) == (D("30.00"), D("35.00"))
    assert c.verdict is Verdict.FEW


def test_less_often_but_dearer_can_cost_more() -> None:
    """The guide's second example: 6 outings at 30, then 4 at 60."""
    c = change(OUT, [buy("30.00")] * 6, [buy("60.00")] * 4)
    assert (c.often, c.dearer, c.change) == (D("-90.00"), D("150.00"), D("60.00"))


def test_a_category_bought_on_one_side_only_has_no_average_to_compare() -> None:
    c = change(OUT, [], [buy("40.00"), buy("20.00")])
    assert (c.often, c.dearer, c.average_before) == (D("60.00"), 0, None)


def test_a_fixed_expense_that_rises_is_neither_more_often_nor_dearer() -> None:
    c = change(OUT, [buy("92.00", fixed=True)], [buy("109.00", fixed=True)])
    assert (c.often, c.dearer, c.fixed) == (0, 0, D("17.00"))


def test_a_change_is_clear_or_chance_only_with_enough_lines() -> None:
    assert change(OUT, [buy("30.00")] * 10, [buy("30.00")] * 12).verdict is Verdict.CHANCE
    assert change(OUT, [buy("30.00")] * 10, [buy("120.00")] * 12).verdict is Verdict.CLEAR
    assert change(OUT, [buy("30.00")] * 9, [buy("90.00")] * 12).verdict is Verdict.FEW


lines = st.lists(
    st.builds(
        buy,
        st.decimals(min_value="0.01", max_value=5000, places=2),
        category=st.sampled_from([OUT, FOOD, HOME]),
        fixed=st.booleans(),
        day=st.dates(date(2026, 1, 1), date(2026, 12, 31)),
    ),
    max_size=40,
)


@given(before=lines, after=lines)
def test_the_effects_add_up_and_swapping_the_periods_negates_them(
    before: list[Purchase], after: list[Purchase]
) -> None:
    """Invariant 54."""
    there = changes(before, after)
    assert sum((c.often + c.dearer + c.fixed for c in there), D(0)) == total(after) - total(before)
    back = {c.category_id: c for c in changes(after, before)}
    for c in there:
        assert c.often + c.dearer + c.fixed == c.change
        b = back[c.category_id]
        assert (b.often, b.dearer, b.fixed) == (-c.often, -c.dearer, -c.fixed)


@given(lines)
def test_the_room_adds_up_to_the_spending(found: list[Purchase]) -> None:
    """Invariant 55."""
    assert room(found, essential={FOOD}, mandatory={}).spent == total(found)


@given(lines)
def test_the_swing_shares_sum_to_one(found: list[Purchase]) -> None:
    """Invariant 56."""
    result = swing(found, month_range(Month(2026, 1), DEC))
    if result is not None:
        assert abs(sum((s for _, s in result.shares), D(0)) - 1) < D("1e-9")


@given(
    st.lists(st.decimals(min_value=1, max_value=500, places=2), min_size=1, max_size=30),
    st.integers(min_value=2, max_value=50),
)
def test_an_unusual_score_does_not_depend_on_the_scale(amounts: list[Decimal], k: int) -> None:
    """Invariant 56."""
    a, b = usual(amounts), usual([x * k for x in amounts])
    assert a is not None
    assert b is not None
    assert all(abs(a.score(x) - b.score(x * k)) < D("1e-9") for x in amounts)


def test_a_line_far_above_its_category_is_unusual() -> None:
    u = usual([D("60"), D("65"), D("70"), D("75"), D("80")] * 2)
    assert u is not None
    assert is_unusual(D("265"), u, monthly_spending=D(3000))
    assert not is_unusual(D("90"), u, monthly_spending=D(3000))
    # Too little money to matter in the month.
    assert not is_unusual(D("265"), u, monthly_spending=D(30000))
    few = usual([D("60")] * 9)
    assert few is not None
    assert not is_unusual(D("265"), few, monthly_spending=D(3000))
    assert usual([]) is None


def test_the_room_follows_the_fixed_expense_then_its_category() -> None:
    gym, rent, gone = uuid4(), uuid4(), uuid4()
    day = date(2026, 12, 1)
    found = [
        Purchase(HOME, day, D(900), "Rent", True, rent),
        Purchase(HOME, day, D(40), "Gym", True, gym),
        Purchase(HOME, day, D(5), "Gone", True, gone),
        Purchase(FOOD, day, D(300), "Food", False),
        Purchase(OUT, day, D(80), "Out", False),
    ]
    r = room(found, essential={FOOD, HOME}, mandatory={rent: True, gym: False})
    assert (r.fixed_mandatory, r.fixed_optional) == (905, 40)
    assert (r.variable_essential, r.variable_chosen) == (300, 80)


def test_purchases_are_fixed_as_in_the_forecast_and_merge_a_line_s_parts() -> None:
    rent = FixedExpense(uuid4(), "Rent", HOME, D(-900), FixedFrequency.MONTHLY, 5, NOV)
    line = uuid4()
    day = date(2026, 12, 5)
    found = purchases(
        [
            Piece(HOME, day, D(-900), "rent"),
            Piece(FOOD, day, D(-20), "Market", split=True, line_id=line),
            Piece(FOOD, day, D(-10), "Market", split=True, line_id=line),
            Piece(OUT, day, D(-5), "Market", split=True, line_id=line),
            Piece(uuid4(), day, D(2000), "Pay"),
        ],
        {HOME, FOOD, OUT},
        [rent],
    )
    assert [(p.category_id, p.amount, p.fixed) for p in found] == [
        (HOME, 900, True),
        (FOOD, 30, False),
        (OUT, 5, False),
    ]


def test_the_running_month_stops_at_its_last_line() -> None:
    today = date(2026, 12, 22)
    found = [buy("1", date(2026, 12, 18)), buy("1", date(2026, 12, 30)), buy("1", NOV.first_day())]
    assert last_day(found, today) == 18
    assert last_day([], today) is None
    cut = up_to([buy("1", date(2026, 11, 18)), buy("2", date(2026, 11, 19))], NOV, 18)
    assert total(cut) == 1


def test_the_pace_adds_up_day_by_day_without_the_fixed_expenses() -> None:
    found = [
        buy("10", date(2026, 12, 1)),
        buy("900", date(2026, 12, 1), fixed=True),
        buy("5", date(2026, 12, 3)),
        buy("40", date(2026, 11, 30)),
    ]
    p = pace(found, DEC, [NOV], days=3)
    assert p.current == [10, 10, 15]
    assert p.past == [(NOV, [D(0)] * 29 + [D(40)] * 2)]
    assert p.middle[-1] == 40
    assert p.low == p.high == []
    assert pace(found, DEC, [], days=3).middle == []


def test_the_pace_has_a_band_from_six_months() -> None:
    months = month_range(Month(2026, 6), NOV)
    found = [buy(D(10 * i), m.first_day()) for i, m in enumerate(months, start=1)]
    p = pace(found, DEC, months, days=1)
    assert (p.low[0], p.middle[0], p.high[0]) == (D("22.50"), D("35.00"), D("47.50"))


def test_swing_says_nothing_of_too_few_months_and_estimates_from_the_lines_below_six() -> None:
    found = [buy("30", date(2026, 11, 2)), buy("10", date(2026, 12, 2), FOOD)]
    assert swing(found, [NOV, DEC]) is None
    result = swing(found, [Month(2026, 10), NOV, DEC])
    assert result is not None
    assert result.from_lines
    assert result.shares == [(OUT, D("0.9")), (FOOD, D("0.1"))]
    assert swing([], month_range(Month(2026, 1), DEC)) is None


def test_months_below_zero_in_a_row() -> None:
    assert below_zero([D(-5), D(3), D(-1), D(-2)]) == 2
    assert below_zero([D(-5), D(0)]) == 0
    assert below_zero([]) == 0


def test_quantile() -> None:
    assert quantile([D(3), D(1), D(2)], D("0.5")) == 2
    assert quantile([D(1), D(2)], D("0.25")) == D("1.25")
