"""The statistics of a spending report (F-DSH-7), from the same lines as its figures."""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from uuid import UUID

from kwak_core import spending_insights as core
from kwak_core.budget import Month, month_range
from kwak_core.categories import CategoryKind
from kwak_core.goals import add_months
from kwak_core.reports import ReportPeriod
from sqlalchemy.orm import Session

from kwak_api.services import spending
from kwak_api.services import spending_budget as budget

ZERO = Decimal(0)
YEAR = 12
USUAL_MONTHS = 24
"""Months a category's usual amounts are read from, to the end of the period."""


@dataclass
class Comparison:
    start: Month
    end: Month
    before_start: Month
    before_end: Month
    day: int | None
    """The running month is compared up to its last day entered, and so is the month it is
    compared with; None when the period is over."""
    whole: bool
    """The period against the one before; else its last month against the month before."""
    changes: list[core.Change]


@dataclass
class Dot:
    purchase: core.Purchase
    ratio: Decimal
    """Times its category's median."""
    unusual: bool


@dataclass
class Insights:
    names: dict[UUID, str]
    ranking: list[UUID]
    """The expense categories by all they ever spent: a category keeps its colour."""
    usual_month: Decimal | None
    """The median spending of the complete months before the period's last one, 12 at most."""
    usual_months: int
    below_zero: int
    """The last complete months in a row whose income did not cover spending and savings."""
    comparison: Comparison | None
    room: core.Room
    dots: list[Dot]
    dots_from: Month
    usual: dict[UUID, core.Usual]
    swing: core.Swing | None
    swing_months: int


@dataclass
class _Lines:
    all: list[core.Purchase]
    first: Month | None
    today: date

    def between(self, start: Month, end: Month) -> list[core.Purchase]:
        return [p for p in self.all if start <= p.month <= end]

    def complete(self, end: Month, limit: int) -> list[Month]:
        """The complete months up to `end`, `limit` at most, from the first with a line."""
        last = min(end, Month.of(self.today).previous())
        if self.first is None or self.first > last:
            return []
        return month_range(max(self.first, add_months(last, 1 - limit)), last)


def _lines(db: Session, household_id: UUID, today: date, end: Month) -> _Lines:
    first = budget.first_month(db, household_id)
    if first is None or first > end:
        return _Lines([], first, today)
    expenses = {
        c.id for c in spending.categories(db, household_id) if c.kind is CategoryKind.EXPENSE
    }
    items = [spending.core_item(i) for i in spending.fixed_expenses(db, household_id)]
    pieces = budget.pieces(db, household_id, first, end)
    return _Lines(core.purchases(pieces, expenses, items), first, today)


def _compare(lines: _Lines, period: ReportPeriod) -> Comparison | None:
    if period.compared and lines.first is not None and period.previous_start >= lines.first:
        spans = (period.start, period.end, period.previous_start, period.previous_end)
        whole = True
    elif lines.first is not None and period.end.previous() >= lines.first:
        spans = (period.end, period.end, period.end.previous(), period.end.previous())
        whole = False
    else:
        return None
    start, end, before_start, before_end = spans
    day = None
    if end == Month.of(lines.today):
        day = core.last_day(lines.all, lines.today)
        if day is None:
            return None  # nothing entered yet this month: nothing to compare
    changes = core.changes(
        core.up_to(lines.between(before_start, before_end), before_end, day),
        core.up_to(lines.between(start, end), end, day),
    )
    return Comparison(start, end, before_start, before_end, day, whole, changes)


def insights(db: Session, household_id: UUID, period: ReportPeriod, today: date) -> Insights:
    # The categories' colours follow all the lines, whatever the period.
    everything = _lines(db, household_id, today, max(Month.of(today), period.end))
    categories = {c.id: c for c in spending.categories(db, household_id)}
    lines = _Lines([p for p in everything.all if p.month <= period.end], everything.first, today)
    totals: dict[UUID, Decimal] = {}
    for p in everything.all:
        totals[p.category_id] = totals.get(p.category_id, ZERO) + p.amount

    def spent(month: Month) -> Decimal:
        return core.total(lines.between(month, month))

    before = lines.complete(period.end.previous(), YEAR)
    complete = lines.complete(period.end, USUAL_MONTHS)
    kinds = {cid: c.kind for cid, c in categories.items()}
    figures = budget.figures_by_month(db, household_id, complete, kinds)
    items = spending.fixed_expenses(db, household_id)
    essential = {cid for cid, c in categories.items() if c.essential}
    inside = lines.between(period.start, period.end)

    recent = lines.between(add_months(period.end, 1 - USUAL_MONTHS), period.end)
    usual: dict[UUID, core.Usual] = {}
    for cid in categories:
        found = core.usual([p.amount for p in recent if p.category_id == cid and not p.fixed])
        if found is not None:
            usual[cid] = found
    monthly = sum((spent(m) for m in complete), ZERO) / len(complete) if complete else ZERO
    dots_from = max(period.start, add_months(period.end, 1 - YEAR))
    dots = [
        Dot(
            p,
            p.amount / usual[p.category_id].median,
            core.is_unusual(p.amount, usual[p.category_id], monthly_spending=monthly),
        )
        for p in lines.between(dots_from, period.end)
        if not p.fixed
    ]
    return Insights(
        names={cid: c.name for cid, c in categories.items()},
        ranking=sorted(totals, key=lambda c: (-totals[c], str(c))),
        usual_month=core.median([spent(m) for m in before]) if before else None,
        usual_months=len(before),
        below_zero=core.below_zero(
            [figures[m].income - figures[m].spent - figures[m].saved for m in complete]
        ),
        comparison=_compare(lines, period),
        room=core.room(
            inside, essential=essential, mandatory={i.id: i.is_mandatory for i in items}
        ),
        dots=dots,
        dots_from=dots_from,
        usual=usual,
        swing=core.swing(lines.all, complete),
        swing_months=len(complete),
    )


def pace(
    db: Session, household_id: UUID, month: Month, today: date, category_id: UUID | None
) -> tuple[int | None, core.Pace] | None:
    """The day the month is entered up to (None once over) and its pace against the 12 months
    before; None for a running month without a line."""
    lines = _lines(db, household_id, today, month)
    day, days = None, core.DAYS
    if month == Month.of(today):
        day = core.last_day(lines.all, today)
        if day is None:
            return None
        days = day
    else:
        days = (month.next().first_day() - month.first_day()).days
    chosen = [p for p in lines.all if category_id is None or p.category_id == category_id]
    return day, core.pace(chosen, month, lines.complete(month.previous(), YEAR), days=days)
