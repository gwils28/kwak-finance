"""The statistics of a spending report (F-DSH-7): what changed and why, the pace of its last
month, the room left to choose, the unusual lines and what makes the months swing.

Spent amounts are positive; ratios have four decimals (0.1 = 10 %).
"""

import datetime as dt
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status
from kwak_core.money import quantize
from kwak_core.spending_insights import MIN_LINES, Verdict
from pydantic import BaseModel

from kwak_api.auth.routes import CurrentSession, Db, Now
from kwak_api.services import spending
from kwak_api.services import spending_insights as service
from kwak_api.spending.report import covered
from kwak_api.spending.routes import MonthText, _month

router = APIRouter(prefix="/api/spending", tags=["spending"])

RATIO = Decimal("0.0001")
HUNDREDTH = Decimal("0.01")


class SpendingChangeOut(BaseModel):
    category_id: UUID
    name: str
    before: Decimal
    after: Decimal
    change: Decimal
    """often + dearer + fixed, exactly."""
    count_before: int
    """Variable purchases: fixed expenses are apart."""
    count_after: int
    average_before: Decimal | None
    average_after: Decimal | None
    often: Decimal
    """The part, in euros, from buying more or less often."""
    dearer: Decimal
    """The part, in euros, from dearer or cheaper purchases."""
    fixed: Decimal
    verdict: Verdict
    score: Decimal | None
    """The variable change in standard errors; None with too few lines."""


class SpendingComparisonOut(BaseModel):
    start: str
    end: str
    before_start: str
    before_end: str
    day: int | None
    """The day of the month both sides stop at, when the last month is running."""
    whole: bool
    """The period against the one before; else its last month against the month before."""
    changes: list[SpendingChangeOut]
    """The largest first."""


class SpendingRoomOut(BaseModel):
    fixed_mandatory: Decimal
    fixed_optional: Decimal
    variable_essential: Decimal
    variable_chosen: Decimal


class SpendingUsualOut(BaseModel):
    category_id: UUID
    name: str
    lines: int
    median: Decimal
    """Of its variable purchases, the last 24 months."""


class SpendingDotOut(BaseModel):
    category_id: UUID
    day: dt.date
    label: str
    amount: Decimal
    ratio: Decimal
    """Times its category's median."""
    unusual: bool


class SpendingSwingShareOut(BaseModel):
    category_id: UUID
    name: str
    share: Decimal
    """Of the variance of the months' variable spending; negative when it offsets the others."""


class SpendingInsightsOut(BaseModel):
    ranking: list[UUID]
    """The expense categories by all they ever spent: a category's colour never changes with
    the period."""
    usual_month: Decimal | None
    """The median spending of the complete months before the last one of the period."""
    usual_months: int
    below_zero: int
    """The last complete months in a row whose income did not cover spending and savings."""
    comparison: SpendingComparisonOut | None
    room: SpendingRoomOut
    dots_from: str
    """The first month whose purchases are listed: the period's last 12 months at most."""
    dots: list[SpendingDotOut]
    usual: list[SpendingUsualOut]
    min_lines: int
    """Purchases a category needs before one can be called unusual, or a change clear."""
    swing: list[SpendingSwingShareOut] | None
    """None below 3 complete months."""
    swing_months: int
    swing_from_lines: bool
    """Estimated from the purchases, below 6 complete months."""


class SpendingPaceMonthOut(BaseModel):
    month: str
    spent: list[Decimal]


class SpendingPaceOut(BaseModel):
    month: str
    day: int | None
    """The day a running month is entered up to; None once over."""
    current: list[Decimal]
    """Variable spending from the first to each day; empty when nothing is entered yet."""
    past: list[SpendingPaceMonthOut]
    """The complete months before it, 12 at most, over 31 days."""
    middle: list[Decimal]
    low: list[Decimal]
    """A quarter of the past months were below; empty below 6 months."""
    high: list[Decimal]


@router.get("/report/insights")
def spending_report_insights(
    user_session: CurrentSession,
    db: Db,
    now: Now,
    start: Annotated[MonthText, Query(description="First month, YYYY-MM")],
    end: Annotated[MonthText, Query(description="Last month, YYYY-MM, included")],
) -> SpendingInsightsOut:
    """The statistics of the same period as the report (F-DSH-7)."""
    household_id = user_session.user.household_id
    period, _ = covered(db, household_id, now.date(), start, end)
    r = service.insights(db, household_id, period, now.date())
    c = r.comparison
    return SpendingInsightsOut(
        ranking=r.ranking,
        usual_month=None if r.usual_month is None else quantize(r.usual_month),
        usual_months=r.usual_months,
        below_zero=r.below_zero,
        comparison=None
        if c is None
        else SpendingComparisonOut(
            start=str(c.start),
            end=str(c.end),
            before_start=str(c.before_start),
            before_end=str(c.before_end),
            day=c.day,
            whole=c.whole,
            changes=[
                SpendingChangeOut(
                    category_id=x.category_id,
                    name=r.names[x.category_id],
                    before=quantize(x.before),
                    after=quantize(x.after),
                    change=quantize(x.change),
                    count_before=x.count_before,
                    count_after=x.count_after,
                    average_before=x.average_before,
                    average_after=x.average_after,
                    often=quantize(x.often),
                    dearer=quantize(x.dearer),
                    fixed=quantize(x.fixed),
                    verdict=x.verdict,
                    score=None if x.score is None else x.score.quantize(HUNDREDTH),
                )
                for x in c.changes
            ],
        ),
        room=SpendingRoomOut(
            fixed_mandatory=quantize(r.room.fixed_mandatory),
            fixed_optional=quantize(r.room.fixed_optional),
            variable_essential=quantize(r.room.variable_essential),
            variable_chosen=quantize(r.room.variable_chosen),
        ),
        dots_from=str(r.dots_from),
        dots=[
            SpendingDotOut(
                category_id=d.purchase.category_id,
                day=d.purchase.day,
                label=d.purchase.label,
                amount=quantize(d.purchase.amount),
                ratio=d.ratio.quantize(HUNDREDTH),
                unusual=d.unusual,
            )
            for d in r.dots
        ],
        usual=[
            SpendingUsualOut(
                category_id=cid, name=r.names[cid], lines=u.lines, median=quantize(u.median)
            )
            for cid, u in r.usual.items()
        ],
        min_lines=MIN_LINES,
        swing=None
        if r.swing is None
        else [
            SpendingSwingShareOut(category_id=cid, name=r.names[cid], share=s.quantize(RATIO))
            for cid, s in r.swing.shares
        ],
        swing_months=r.swing_months,
        swing_from_lines=r.swing is not None and r.swing.from_lines,
    )


@router.get("/report/pace")
def spending_report_pace(
    user_session: CurrentSession,
    db: Db,
    now: Now,
    month: Annotated[MonthText, Query(description="YYYY-MM, this month at the latest")],
    category_id: Annotated[UUID | None, Query(description="One category only")] = None,
) -> SpendingPaceOut:
    """A month's variable spending day by day against the months before it (F-DSH-7)."""
    household_id = user_session.user.household_id
    if category_id is not None and spending.find_category(db, household_id, category_id) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "no such category")
    covered(db, household_id, now.date(), month, month)
    found = service.pace(db, household_id, _month(month), now.date(), category_id)
    if found is None:
        return SpendingPaceOut(
            month=month, day=None, current=[], past=[], middle=[], low=[], high=[]
        )
    day, p = found
    return SpendingPaceOut(
        month=month,
        day=day,
        current=p.current,
        past=[SpendingPaceMonthOut(month=str(m), spent=values) for m, values in p.past],
        middle=p.middle,
        low=p.low,
        high=p.high,
    )
