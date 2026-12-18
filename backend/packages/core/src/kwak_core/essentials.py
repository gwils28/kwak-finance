"""The essential monthly base (F-CAT-7, F-FIX-5, F-GOAL-2, invariant §8.53): what a household
would still have to pay each month if its income stopped, the mandatory fixed expenses plus the
average variable spending of the essential categories. The precaution is counted in months of it.

Which lines are variable is the forecast's business (`kwak_core.forecast.build_series`,
F-FCT-2): a line that belongs to a fixed expense never enters the variable part.
"""

from collections.abc import Iterable, Sequence
from decimal import Decimal

from kwak_core.budget import Month, month_range
from kwak_core.goals import add_months
from kwak_core.money import quantize

MIN_HISTORY = 3
"""Complete months below which the variable part is left out."""
MAX_HISTORY = 12
"""A year of months: every season and the yearly bills once."""
ZERO = Decimal(0)


def is_mandatory(choice: bool | None, category_essential: bool) -> bool:
    """F-FIX-5: a fixed expense follows its category unless its form said otherwise."""
    return category_essential if choice is None else choice


def kept_choice(mandatory: bool | None, *, category_essential: bool) -> bool | None:
    """What to keep of a form's answer: nothing when it is the category's, so the fixed expense
    follows its category again if the category changes."""
    return None if mandatory is None or mandatory == category_essential else mandatory


def history(first: Month | None, this_month: Month) -> list[Month]:
    """The complete months the variable part is averaged on: from the first month holding a
    line to the month before this one, the last MAX_HISTORY at most."""
    last = this_month.previous()
    if first is None or first > last:
        return []
    return month_range(max(first, add_months(last, 1 - MAX_HISTORY)), last)


def variable_average(months: Sequence[Decimal]) -> Decimal | None:
    """An essential category's average month of variable spending (each month spent as a
    positive amount; refunds are income lines, never deducted), never below zero; None below
    MIN_HISTORY months."""
    if len(months) < MIN_HISTORY:
        return None
    return quantize(max(sum(months, ZERO) / len(months), ZERO))


def base(mandatory_fixed: Decimal, averages: Iterable[Decimal]) -> Decimal:
    """The essential monthly base: the mandatory fixed expenses' monthly equivalent plus each
    essential category's variable average."""
    return quantize(mandatory_fixed + sum(averages, ZERO))
