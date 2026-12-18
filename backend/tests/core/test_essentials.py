"""The essential monthly base (F-CAT-7, F-FIX-5, F-GOAL-2, invariant §8.53)."""

from decimal import Decimal

import pytest
from hypothesis import given
from hypothesis import strategies as st
from kwak_core.budget import Month
from kwak_core.essentials import (
    MAX_HISTORY,
    MIN_HISTORY,
    base,
    history,
    is_mandatory,
    kept_choice,
    variable_average,
)

D = Decimal


@pytest.mark.parametrize(
    ("choice", "essential", "mandatory"),
    [
        (None, True, True),
        (None, False, False),
        (False, True, False),  # a streaming subscription in an essential category
        (True, False, True),  # a loan's insurance in a category that is not
    ],
)
def test_a_fixed_expense_follows_its_category_unless_it_says_otherwise(
    choice: bool | None, essential: bool, mandatory: bool
) -> None:
    assert is_mandatory(choice, essential) is mandatory


def test_a_choice_equal_to_the_categorys_is_not_kept() -> None:
    assert kept_choice(True, category_essential=True) is None
    assert kept_choice(False, category_essential=False) is None
    assert kept_choice(False, category_essential=True) is False
    assert kept_choice(True, category_essential=False) is True
    assert kept_choice(None, category_essential=True) is None


@given(st.booleans(), st.booleans())
def test_a_kept_choice_gives_back_what_was_chosen(mandatory: bool, essential: bool) -> None:
    kept = kept_choice(mandatory, category_essential=essential)
    assert is_mandatory(kept, essential) is mandatory


def test_the_history_is_the_complete_months_before_this_one_twelve_at_most() -> None:
    december = Month(2026, 12)
    assert history(None, december) == []
    assert history(Month(2026, 12), december) == []
    assert history(Month(2026, 10), december) == [Month(2026, 10), Month(2026, 11)]
    long = history(Month(2024, 1), december)
    assert (len(long), long[0], long[-1]) == (MAX_HISTORY, Month(2025, 12), Month(2026, 11))


def test_the_variable_average_is_the_mean_month() -> None:
    assert variable_average([D("400"), D("500"), D("-30"), D("330")]) == D("300.00")
    assert variable_average([D("100"), D("100"), D("101")]) == D("100.33")


def test_the_variable_average_is_never_below_zero() -> None:
    assert variable_average([D("50"), D("-200"), D("20")]) == D("0.00")


def test_the_variable_part_is_left_out_below_three_months() -> None:
    assert MIN_HISTORY == 3
    assert variable_average([D("400"), D("500")]) is None
    assert variable_average([]) is None


def test_the_base_adds_the_mandatory_fixed_expenses_and_the_essential_averages() -> None:
    assert base(D("950.00"), [D("300.00"), D("120.50")]) == D("1370.50")
    assert base(D("950.00"), []) == D("950.00")


amounts = st.decimals(min_value=D("-5000"), max_value=D("5000"), places=2)
series = st.lists(amounts, min_size=0, max_size=MAX_HISTORY)


# Invariant §8.53
@given(st.decimals(min_value=0, max_value=D("9999"), places=2), st.lists(series, max_size=6))
def test_the_base_is_never_negative_and_one_more_essential_never_lowers_it(
    fixed: Decimal, categories: list[list[Decimal]]
) -> None:
    averages = [a for a in map(variable_average, categories) if a is not None]
    whole = base(fixed, averages)
    assert whole >= 0
    for k in range(len(averages)):
        assert base(fixed, averages[:k]) <= base(fixed, averages[: k + 1]) <= whole
    assert base(fixed, averages) <= base(fixed + D("10"), averages)
