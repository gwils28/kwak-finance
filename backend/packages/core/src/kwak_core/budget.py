"""Monthly budget: targets per category and the budget matrix (F-BUD-1, 2, 4, 6).

Spending is a positive number: the outflows of a category minus its refunds. Savings
categories (F-BUD-9) have their own section: what they received, against a minimum objective.
"""

import enum
from collections.abc import Container, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from uuid import UUID

DEFAULT_BAND = Decimal("0.05")
BAND_FLOOR = Decimal(5)
"""Euros a month added to the band around a budget target (F-BUD-6)."""
FAR_SHARE, FAR_FLOOR, SAVING_FLOOR = Decimal("0.5"), Decimal(10), Decimal(100)
"""A gap beyond this share of the target plus FAR_FLOOR euros a month is far from it (F-BUD-6):
a few euros on a small target never are. Spending under its target takes SAVING_FLOOR instead,
which no target of 200 euros or less can reach."""


@dataclass(frozen=True, order=True)
class Month:
    year: int
    month: int

    @classmethod
    def of(cls, day: date) -> "Month":
        return cls(day.year, day.month)

    @classmethod
    def parse(cls, text: str) -> "Month":
        """ "2026-03" -> Month(2026, 3)."""
        year, _, month = text.partition("-")
        value = cls(int(year), int(month))
        if not 1 <= value.month <= 12:
            raise ValueError(f"invalid month {text!r}, expected YYYY-MM")
        return value

    def first_day(self) -> date:
        return date(self.year, self.month, 1)

    def next(self) -> "Month":
        return Month(self.year + self.month // 12, self.month % 12 + 1)

    def previous(self) -> "Month":
        return Month(self.year - 1, 12) if self.month == 1 else Month(self.year, self.month - 1)

    def __str__(self) -> str:
        return f"{self.year:04d}-{self.month:02d}"


def month_range(start: Month, end: Month) -> list[Month]:
    """Every month from start to end, both included."""
    months = []
    current = start
    while current <= end:
        months.append(current)
        current = current.next()
    return months


def target_for(history: Sequence[tuple[Month, Decimal | None]], month: Month) -> Decimal | None:
    """The target in force in `month`: the latest one set on or before it (None = removed)."""
    in_force = [(start, amount) for start, amount in history if start <= month]
    return max(in_force, key=lambda item: item[0])[1] if in_force else None


class BudgetStatus(enum.StrEnum):
    UNDER = "under"
    FAR_UNDER = "far_under"
    ON = "on"
    OVER = "over"
    FAR_OVER = "far_over"
    AHEAD = "ahead"
    """Saved or received more than the minimum, beyond the band (F-BUD-9, 11)."""
    FAR_AHEAD = "far_ahead"
    BEHIND = "behind"
    """Saved or received less than the minimum, beyond the band."""
    FAR_BEHIND = "far_behind"
    NONE = "none"
    """No target to compare with."""


def budget_status(
    spent: Decimal,
    target: Decimal | None,
    band: Decimal = DEFAULT_BAND,
    *,
    minimum: bool = False,
    months: int = 0,
    settled: bool = True,
) -> BudgetStatus:
    """Under or over when the gap exceeds `band` (a share of the target) either way, plus
    BAND_FLOOR for each of the `months` a budget target adds up.

    A `minimum` target is a savings objective or an income target: above it is ahead, below
    it behind. With `months`, a large gap either way is far from the target; with 0 (a goal's
    status, F-GOAL-4) the band is the share alone and nothing is far. Spending is far under its
    target only once `settled`: a month still running, or without data, has saved nothing yet.
    """
    if target is None:
        return BudgetStatus.NONE
    below, above = (
        (BudgetStatus.BEHIND, BudgetStatus.AHEAD)
        if minimum
        else (BudgetStatus.UNDER, BudgetStatus.OVER)
    )
    if target == 0 and spent < 0 and not minimum:
        return BudgetStatus.ON
    gap = spent - target
    if months:
        far = FAR_SHARE * target + FAR_FLOOR * months
        if gap > far:
            return BudgetStatus.FAR_AHEAD if minimum else BudgetStatus.FAR_OVER
        if minimum and -gap > far:
            return BudgetStatus.FAR_BEHIND
        if not minimum and settled and -gap > FAR_SHARE * target + SAVING_FLOOR * months:
            return BudgetStatus.FAR_UNDER
    margin = band * target + BAND_FLOOR * months
    if gap < -margin:
        return below
    if gap > margin:
        return above
    return BudgetStatus.ON


@dataclass(frozen=True)
class Cell:
    month: Month
    spent: Decimal
    target: Decimal | None
    gap: Decimal | None
    """spent - target."""
    gap_ratio: Decimal | None
    """gap / target, e.g. 0.1 for 10 % over; None without a (non-zero) target."""
    status: BudgetStatus


def _cell(
    month: Month,
    spent: Decimal,
    target: Decimal | None,
    band: Decimal,
    minimum: bool = False,
    settled: bool = True,
) -> Cell:
    gap = None if target is None else spent - target
    ratio = None if gap is None or not target else gap / target
    status = budget_status(spent, target, band, minimum=minimum, months=1, settled=settled)
    return Cell(month, spent, target, gap, ratio, status)


@dataclass(frozen=True)
class Row:
    category_id: UUID | None
    name: str
    parent_id: UUID | None
    level: int
    """0 for a top-level category, 1 for a subcategory."""
    target: Decimal | None
    """The target in force in the last month shown."""
    cells: list[Cell] = field(default_factory=list)
    target_from_children: bool = False
    """The target is the sum of the subcategories' targets, not one set on this category."""


@dataclass(frozen=True)
class Matrix:
    months: list[Month]
    rows: list[Row]
    uncategorised: Row
    total: Row
    savings: list[Row]
    """Savings categories (F-BUD-9): what they received, against their objective."""
    savings_total: Row


Categories = Sequence[tuple[UUID, UUID | None, str]]
"""(id, parent_id, name) of one kind of category, two levels deep."""


def _total_row(
    name: str,
    rows: list[Row],
    months: Sequence[Month],
    band: Decimal,
    *,
    extra: Row | None = None,
    minimum: bool = False,
    unsettled: Container[Month] = (),
) -> Row:
    """Every top-level row (plus `extra`, the uncategorised row) month by month."""
    zero = Decimal(0)
    top = [r for r in rows if r.level == 0]

    def total_target(i: int) -> Decimal | None:
        set_targets = [t for r in top if (t := r.cells[i].target) is not None]
        return sum(set_targets, zero) if set_targets else None

    cells = [
        _cell(
            m,
            sum((r.cells[i].spent for r in top), zero) + (extra.cells[i].spent if extra else zero),
            total_target(i),
            band,
            minimum,
            m not in unsettled,
        )
        for i, m in enumerate(months)
    ]
    return Row(None, name, None, 0, cells[-1].target if cells else None, cells)


def build_matrix(
    categories: Categories,
    targets: Mapping[UUID, Sequence[tuple[Month, Decimal | None]]],
    spending: Mapping[tuple[UUID | None, Month], Decimal],
    months: Sequence[Month],
    band: Decimal = DEFAULT_BAND,
    *,
    savings: Categories = (),
    unsettled: Container[Month] = (),
) -> Matrix:
    """`categories` are the expense categories, `savings` the savings ones; `spending` holds
    what each one spent or received, by month (None: to categorise). In the
    `unsettled` months, running or without data, no spending is far under its target."""
    zero = Decimal(0)

    def spent(cid: UUID | None, month: Month) -> Decimal:
        return spending.get((cid, month), zero)

    def own_target(cid: UUID, month: Month) -> Decimal | None:
        return target_for(targets.get(cid, ()), month)

    def section(categories: Categories, minimum: bool) -> list[Row]:
        children: dict[UUID, list[tuple[UUID, str]]] = {}
        for cid, parent, name in categories:
            if parent is not None:
                children.setdefault(parent, []).append((cid, name))

        def row(cid: UUID, parent: UUID | None, name: str, level: int, kids: list[UUID]) -> Row:
            cells = []
            targets_by_month = []
            from_children = False
            for month in months:
                total = spent(cid, month) + sum((spent(k, month) for k in kids), zero)
                target = own_target(cid, month)
                from_children = target is None and bool(kids)
                if target is None and kids:
                    child_targets = [t for k in kids if (t := own_target(k, month)) is not None]
                    target = sum(child_targets, zero) if child_targets else None
                targets_by_month.append(target)
                cells.append(_cell(month, total, target, band, minimum, month not in unsettled))
            last_target = targets_by_month[-1] if months else None
            return Row(
                cid,
                name,
                parent,
                level,
                last_target,
                cells,
                from_children and last_target is not None,
            )

        rows = []
        for cid, _parent, name in sorted(
            (c for c in categories if c[1] is None), key=lambda c: c[2].lower()
        ):
            kids = sorted(children.get(cid, []), key=lambda k: k[1].lower())
            rows.append(row(cid, None, name, 0, [k for k, _ in kids]))
            rows.extend(row(k, cid, kname, 1, []) for k, kname in kids)
        return rows

    rows = section(categories, minimum=False)
    uncategorised = Row(
        None,
        "To categorise",
        None,
        0,
        None,
        [_cell(m, spent(None, m), None, band) for m in months],
    )
    saving_rows = section(savings, minimum=True)
    return Matrix(
        list(months),
        rows,
        uncategorised,
        _total_row("Total", rows, months, band, extra=uncategorised, unsettled=unsettled),
        saving_rows,
        _total_row("Total saved", saving_rows, months, band, minimum=True),
    )
