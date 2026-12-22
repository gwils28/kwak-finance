"""The statistics of a spending report (F-DSH-7, invariants §8.54 to 56): what changed and why,
the pace of a month, the room left to choose, the unusual lines and what makes months swing.

A line is fixed or variable as in the forecast (F-FCT-2, `forecast.typed_occurrences`), so the
two pages never disagree. Everything is `Decimal` and pure; spending is positive here.
"""

import enum
from collections import defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID

from kwak_core.budget import Month
from kwak_core.fixed import FixedExpense
from kwak_core.forecast import Piece, typed_occurrences
from kwak_core.money import quantize

ZERO = Decimal(0)
DAYS = 31

MIN_LINES = 10
"""Variable lines on each side for a change to be judged, or in a category for a line to be."""
CLEAR = Decimal("2.5")
"""Standard errors from which a change is not put down to chance."""
UNUSUAL = Decimal("3.5")
"""Robust deviations above its category's median from which a line is unusual."""
MAD_SCALE = Decimal("1.4826")
MIN_SPREAD = Decimal("0.22")
"""The smallest spread of the logarithms, about 25 % either way: equal amounts have none."""
UNUSUAL_FLOOR = Decimal(20)
UNUSUAL_SHARE = Decimal("0.01")
"""And an unusual line is at least this share of a month's spending."""
MIN_BAND = 6
"""Months for a band around the median month, and for the months' own variance."""
MIN_SWING = 3
"""Complete months below which nothing is said of what makes them swing."""


@dataclass(frozen=True)
class Purchase:
    """An expense line, or what a split line gave one category."""

    category_id: UUID
    day: date
    amount: Decimal
    """Positive: spent."""
    label: str
    fixed: bool
    fixed_expense_id: UUID | None = None

    @property
    def month(self) -> Month:
        return Month.of(self.day)


def purchases(
    pieces: Sequence[Piece], expenses: Collection[UUID], items: Sequence[FixedExpense]
) -> list[Purchase]:
    """The expense categories' lines, each fixed or variable; the parts of one line in the same
    category count as one purchase."""
    typed = typed_occurrences(pieces, items)
    merged: dict[object, Purchase] = {}
    for i, p in enumerate(pieces):
        if p.category_id not in expenses or p.amount == 0:
            continue
        item = p.fixed_expense_id or (typed[i].id if i in typed else None)
        key: object = i if p.line_id is None else (p.line_id, p.category_id)
        before = merged[key].amount if key in merged else ZERO
        merged[key] = Purchase(
            p.category_id, p.day, before - p.amount, p.label, item is not None, item
        )
    return list(merged.values())


def total(lines: Iterable[Purchase]) -> Decimal:
    return sum((p.amount for p in lines), ZERO)


def median(values: Sequence[Decimal]) -> Decimal:
    return quantile(values, Decimal("0.5"))


def quantile(values: Sequence[Decimal], share: Decimal) -> Decimal:
    """Between the two nearest ranks, linearly."""
    ranked = sorted(values)
    at = (len(ranked) - 1) * share
    low = int(at)
    high = min(low + 1, len(ranked) - 1)
    return ranked[low] + (ranked[high] - ranked[low]) * (at - low)


# What changed, and why


class Verdict(enum.StrEnum):
    CLEAR = "clear"
    CHANCE = "chance"
    """Within what the purchases' own variability gives."""
    FEW = "few"
    """Too few lines on one side to judge."""


@dataclass(frozen=True)
class Change:
    """A category's change between two periods: the three effects add up to it exactly."""

    category_id: UUID
    before: Decimal
    after: Decimal
    count_before: int
    """Variable purchases."""
    count_after: int
    average_before: Decimal | None
    average_after: Decimal | None
    often: Decimal
    """Bought more or less often, in euros."""
    dearer: Decimal
    """Dearer or cheaper purchases, in euros."""
    fixed: Decimal
    verdict: Verdict
    score: Decimal | None
    """The variable change in standard errors."""

    @property
    def change(self) -> Decimal:
        return self.after - self.before


def change(category: UUID, before: Sequence[Purchase], after: Sequence[Purchase]) -> Change:
    """Each effect is measured at the other's average over the two periods, which shares what
    both did together equally (Shapley). A category bought on one side only changed by its
    number of purchases alone."""
    old = [p.amount for p in before if not p.fixed]
    new = [p.amount for p in after if not p.fixed]
    v0, v1 = sum(old, ZERO), sum(new, ZERO)
    n0, n1 = len(old), len(new)
    often = v1 - v0
    if n0 and n1:
        often = quantize((n1 - n0) * (v0 / n0 + v1 / n1) / 2)
    verdict, score = Verdict.FEW, None
    if n0 >= MIN_LINES and n1 >= MIN_LINES:
        # The variance of a sum of independent purchases in a random number (compound Poisson).
        score = (v1 - v0) / sum((a * a for a in (*old, *new)), ZERO).sqrt()
        verdict = Verdict.CLEAR if abs(score) >= CLEAR else Verdict.CHANCE
    total0, total1 = total(before), total(after)
    return Change(
        category,
        total0,
        total1,
        n0,
        n1,
        quantize(v0 / n0) if n0 else None,
        quantize(v1 / n1) if n1 else None,
        often,
        v1 - v0 - often,
        (total1 - v1) - (total0 - v0),
        verdict,
        score,
    )


def changes(before: Sequence[Purchase], after: Sequence[Purchase]) -> list[Change]:
    """Every category bought on either side, the largest change first."""
    sides: dict[UUID, tuple[list[Purchase], list[Purchase]]] = defaultdict(lambda: ([], []))
    for side, lines in enumerate((before, after)):
        for p in lines:
            sides[p.category_id][side].append(p)
    found = [change(c, old, new) for c, (old, new) in sides.items()]
    return sorted(found, key=lambda c: (-abs(c.change), str(c.category_id)))


def last_day(lines: Iterable[Purchase], today: date) -> int | None:
    """The day the running month is entered up to: its last line's, today at the latest."""
    month = Month.of(today)
    return max((p.day.day for p in lines if p.month == month and p.day <= today), default=None)


def up_to(lines: Iterable[Purchase], month: Month, day: int | None) -> list[Purchase]:
    """The lines without those of `month` after `day`; all of them without a day."""
    return [p for p in lines if day is None or p.month != month or p.day.day <= day]


# The pace of a month


@dataclass(frozen=True)
class Pace:
    current: list[Decimal]
    """The variable spending from the first to each day, up to the last day entered."""
    past: list[tuple[Month, list[Decimal]]]
    middle: list[Decimal]
    """The past months' median each day; empty without one."""
    low: list[Decimal]
    """A quarter of the past months were below; empty under MIN_BAND months."""
    high: list[Decimal]


def _cumulative(lines: Iterable[Purchase], days: int) -> list[Decimal]:
    by_day: dict[int, Decimal] = defaultdict(Decimal)
    for p in lines:
        by_day[p.day.day] += p.amount
    out, so_far = [], ZERO
    for day in range(1, days + 1):
        so_far += by_day[day]
        out.append(so_far)
    return out


def pace(lines: Iterable[Purchase], month: Month, past: Sequence[Month], *, days: int) -> Pace:
    """`month` up to `days` against each of the past months, over 31 days (a shorter month
    keeps its total); fixed expenses left out, since they only draw steps."""
    by_month: dict[Month, list[Purchase]] = defaultdict(list)
    for p in lines:
        if not p.fixed:
            by_month[p.month].append(p)
    curves = [(m, _cumulative(by_month[m], DAYS)) for m in past]

    def across(share: str) -> list[Decimal]:
        columns = ([c[d] for _, c in curves] for d in range(DAYS))
        return [quantize(quantile(column, Decimal(share))) for column in columns]

    band = len(curves) >= MIN_BAND
    return Pace(
        _cumulative(by_month[month], days),
        curves,
        across("0.5") if curves else [],
        across("0.25") if band else [],
        across("0.75") if band else [],
    )


# Room to choose


@dataclass(frozen=True)
class Room:
    """Where the money available went, by how much of a choice it is."""

    fixed_mandatory: Decimal = ZERO
    fixed_optional: Decimal = ZERO
    variable_essential: Decimal = ZERO
    variable_chosen: Decimal = ZERO

    @property
    def spent(self) -> Decimal:
        return (
            self.fixed_mandatory
            + self.fixed_optional
            + self.variable_essential
            + self.variable_chosen
        )


def room(
    lines: Iterable[Purchase], *, essential: Collection[UUID], mandatory: Mapping[UUID, bool]
) -> Room:
    """`mandatory` by fixed expense (F-FIX-5); one deleted since follows its category."""
    sums = {(f, k): ZERO for f in (True, False) for k in (True, False)}
    for p in lines:
        kept = p.category_id in essential
        if p.fixed_expense_id is not None:
            kept = mandatory.get(p.fixed_expense_id, kept)
        sums[p.fixed, kept] += p.amount
    return Room(sums[True, True], sums[True, False], sums[False, True], sums[False, False])


# Unusual lines


@dataclass(frozen=True)
class Usual:
    """What a variable purchase of a category usually costs."""

    lines: int
    median: Decimal
    spread: Decimal
    """Of the logarithms: the median absolute deviation, scaled to a standard deviation."""

    def score(self, amount: Decimal) -> Decimal:
        return (amount.ln() - self.median.ln()) / self.spread


def usual(amounts: Sequence[Decimal]) -> Usual | None:
    """From the category's amounts, on a log scale since they are never negative and a few are
    far larger; None without any."""
    if not amounts:
        return None
    logs = [a.ln() for a in amounts]
    middle = median(logs)
    deviation = median([abs(v - middle) for v in logs])
    return Usual(len(amounts), middle.exp(), max(MAD_SCALE * deviation, MIN_SPREAD))


def is_unusual(amount: Decimal, usual: Usual, *, monthly_spending: Decimal) -> bool:
    """Far above its category's median, and enough money to matter."""
    return (
        usual.lines >= MIN_LINES
        and amount >= max(UNUSUAL_FLOOR, UNUSUAL_SHARE * monthly_spending)
        and usual.score(amount) >= UNUSUAL
    )


# What makes months swing


@dataclass(frozen=True)
class Swing:
    shares: list[tuple[UUID, Decimal]]
    """Of the variance of the months' variable spending, the largest first; they sum to 1. A
    negative one offsets the others."""
    from_lines: bool
    """Estimated from the lines, below MIN_BAND months."""


def swing(lines: Iterable[Purchase], months: Sequence[Month]) -> Swing | None:
    """None below MIN_SWING months, or when they never vary."""
    if len(months) < MIN_SWING:
        return None
    inside = set(months)
    variable = [p for p in lines if not p.fixed and p.month in inside]
    weight: dict[UUID, Decimal] = defaultdict(Decimal)
    from_lines = len(months) < MIN_BAND
    if from_lines:
        for p in variable:
            weight[p.category_id] += p.amount * p.amount
    else:
        sums: dict[UUID, dict[Month, Decimal]] = defaultdict(lambda: defaultdict(Decimal))
        totals: dict[Month, Decimal] = defaultdict(Decimal)
        for p in variable:
            sums[p.category_id][p.month] += p.amount
            totals[p.month] += p.amount
        n = len(months)
        average = sum(totals.values(), ZERO) / n
        for c, by_month in sums.items():
            own = sum(by_month.values(), ZERO) / n
            weight[c] = sum(
                ((by_month.get(m, ZERO) - own) * (totals.get(m, ZERO) - average) for m in months),
                ZERO,
            )
    whole = sum(weight.values(), ZERO)
    if whole <= 0:
        return None
    shares = [(c, w / whole) for c, w in weight.items()]
    return Swing(sorted(shares, key=lambda s: (-s[1], str(s[0]))), from_lines)


def below_zero(results: Sequence[Decimal]) -> int:
    """How many of the last months in a row ended below zero before any carry."""
    count = 0
    for value in reversed(results):
        if value >= 0:
            break
        count += 1
    return count
