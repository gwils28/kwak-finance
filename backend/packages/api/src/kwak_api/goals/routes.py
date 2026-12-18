import re
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, status
from kwak_core import goals as core
from kwak_core.audit import AuditAction
from kwak_core.budget import DEFAULT_BAND, Month
from kwak_core.fixed import FixedFrequency
from kwak_core.money import quantize, require_cents
from kwak_core.visibility import Scope, Visibility
from pydantic import AfterValidator, BaseModel, Field, StringConstraints

from kwak_api.auth.routes import CurrentSession, Db, Now
from kwak_api.models import ClosedAs, Goal, GoalAdjustment, GoalAid, GoalFunding, NextCycle
from kwak_api.services import audit
from kwak_api.services import goals as service

router = APIRouter(prefix="/api/goals", tags=["goals"])

MONTH = re.compile(r"[0-9]{4}-[0-9]{2}")
RATIO = Decimal("0.0001")
NOT_FOUND = HTTPException(status.HTTP_404_NOT_FOUND, "no such goal")

GoalName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
MonthText = Annotated[str, StringConstraints(max_length=7)]
# What NUMERIC(14, 2) holds, whole cents only.
Target = Annotated[Decimal, Field(gt=0, lt=Decimal("1e12")), AfterValidator(require_cents)]
Opening = Annotated[Decimal, Field(ge=0, lt=Decimal("1e12")), AfterValidator(require_cents)]


def _unprocessable(message: str) -> HTTPException:
    return HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, message)


def _month(text: str) -> Month:
    try:
        month = Month.parse(text) if MONTH.fullmatch(text) else None
    except ValueError:
        month = None
    if month is None or not 1900 <= month.year <= 2200:
        raise _unprocessable(f"invalid month {text!r}, expected YYYY-MM")
    return month


def _text(month: Month | None) -> str | None:
    return None if month is None else str(month)


def _ratio(value: Decimal | None) -> Decimal | None:
    return None if value is None else value.quantize(RATIO, rounding=ROUND_HALF_UP)


def _money(value: Decimal | None) -> Decimal | None:
    return None if value is None else quantize(value)


class GoalFundingIn(BaseModel):
    line_id: UUID
    share: int = Field(default=100, ge=1, le=100)
    """Of the line's rises, in %."""
    opening: Opening = Decimal(0)
    """Taken from the line's free part in the goal's start month (at most what is free)."""


class GoalAdjustmentOut(BaseModel):
    month: str
    """YYYY-MM: the envelope holds `amount` from this month."""
    amount: Decimal


class GoalFundingOut(BaseModel):
    line_id: UUID
    line_name: str
    share: int
    opening: Decimal
    held: Decimal
    """What the goal holds on the line in the last month it is tracked."""
    adjustments: list[GoalAdjustmentOut]


class GoalAidIn(BaseModel):
    """An amount of a professional goal's cost paid by others (F-GOAL-11)."""

    source: core.AidSource
    amount: Target
    received: bool = False
    """Paid to the household before the expense, rather than directly to the seller or the
    training body."""


class GoalAidOut(BaseModel):
    source: core.AidSource
    amount: Decimal
    received: bool


class GoalAdjustmentIn(BaseModel):
    amount: Opening


class GoalLineOut(BaseModel):
    """A visible asset line this month, and what the viewer's goals set aside on it."""

    line_id: UUID
    line_name: str
    worth: Decimal
    set_aside: Decimal
    free: Decimal


class GoalIn(BaseModel):
    name: GoalName
    precaution: bool = False
    """In the foundation, always permanent (F-GOAL-1)."""
    fill_first: bool = True
    """A precaution goal filled before the others; ignored for another goal."""
    permanent: bool = False
    """Kept in view once reached, its deadline optional; any other goal archives itself."""
    pleasure: bool = False
    """In the capstone: no deadline, unlocked by the rest of the pyramid."""
    pro_type: core.ProType | None = None
    """Set for a professional goal, in its tier (F-GOAL-11)."""
    target: Target | None = None
    """Required but for a professional goal, whose target is its cost less what others pay."""
    cost: Target | None = None
    """A professional goal's cost, required for one."""
    aids: list[GoalAidIn] = Field(default=[], max_length=10)
    renew_years: int | None = Field(default=None, ge=1, le=10)
    """Equipment only: renewed every so many years."""
    deadline: MonthText | None = None
    """YYYY-MM; required but for the precaution."""
    start: MonthText | None = None
    """YYYY-MM, the first month tracked; default: this month."""
    visibility: Visibility = Visibility.SHARED
    fundings: list[GoalFundingIn] = Field(default=[], max_length=50)


class GoalPatch(BaseModel):
    """Only the fields present change."""

    name: GoalName | None = None
    precaution: bool | None = None
    fill_first: bool | None = None
    permanent: bool | None = None
    pleasure: bool | None = None
    pro_type: core.ProType | None = None
    """null makes it a goal of another kind, its cost and aids dropped."""
    target: Target | None = None
    """Ignored for a professional goal: its cost less what others pay."""
    cost: Target | None = None
    aids: list[GoalAidIn] | None = Field(default=None, max_length=10)
    """The whole list: it replaces the goal's."""
    renew_years: int | None = Field(default=None, ge=1, le=10)
    """null: not renewed."""
    next_cycle: bool = True
    """Archiving by hand a goal to renew starts its next cycle unless false."""
    deadline: MonthText | None = None
    start: MonthText | None = None
    visibility: Visibility | None = None
    fundings: list[GoalFundingIn] | None = Field(default=None, max_length=50)
    """The whole list: it replaces the goal's."""
    closed_from: MonthText | None = None
    """YYYY-MM, the first month it is closed; null to reopen it."""
    closed_as: ClosedAs | None = None
    """Required to close it."""


class GoalOut(BaseModel):
    id: UUID
    name: str
    tier: core.Tier
    """Given by the deadline (F-GOAL-1): it moves down as the deadline nears."""
    precaution: bool
    fill_first: bool
    """Always true but for a precaution goal left unticked."""
    permanent: bool
    pleasure: bool
    pro_type: core.ProType | None
    target: Decimal
    cost: Decimal | None
    aids: list[GoalAidOut]
    renew_years: int | None
    renewal_monthly: Decimal | None
    """What renewing costs a month over a full cycle."""
    start: str
    deadline: str | None
    owner_id: UUID
    owner_name: str
    visibility: Visibility
    closed_from: str | None
    closed_as: ClosedAs | None
    fundings: list[GoalFundingOut]
    value: Decimal
    progress: Decimal
    remaining: Decimal
    expected: Decimal | None
    """Where the goal should stand this month, on its line to the target; null without a
    deadline."""
    months_left: int | None
    required: Decimal | None
    """The monthly effort that reaches the target at the deadline."""
    actual: Decimal | None
    """The average monthly gain over the last 6 months; null with no complete month yet."""
    estimated: str | None
    """YYYY-MM the target is reached at the actual effort."""
    never: bool
    """The actual effort is nil or negative."""
    months_early: int | None
    """Against the deadline: positive early, negative late."""
    extra: Decimal | None
    """When late, the extra monthly effort that keeps the deadline."""
    status: core.GoalStatus
    effort: Decimal | None
    """This month's share of the effort plan (F-GOAL-6); null for a goal outside it."""


def _out(goal: Goal, t: core.Tracking, o: service.Overview, effort: Decimal | None) -> GoalOut:
    this_month = o.this_month
    held = service.held(goal, o.envelopes, this_month)
    return GoalOut(
        id=goal.id,
        name=goal.name,
        tier=service.tier(goal, this_month),
        precaution=goal.precaution,
        fill_first=goal.fill_first,
        permanent=goal.permanent,
        pleasure=goal.pleasure,
        pro_type=goal.pro_type,
        target=quantize(goal.target),
        cost=_money(goal.cost),
        aids=[
            GoalAidOut(source=a.source, amount=quantize(a.amount), received=a.received)
            for a in goal.aids
        ],
        renew_years=goal.renew_years,
        renewal_monthly=(
            core.renewal_monthly(goal.target, goal.renew_years) if goal.renew_years else None
        ),
        start=str(Month.of(goal.start)),
        deadline=_text(Month.of(goal.deadline) if goal.deadline else None),
        owner_id=goal.owner_id,
        owner_name=goal.owner.display_name,
        visibility=goal.visibility,
        closed_from=_text(Month.of(goal.closed_from) if goal.closed_from else None),
        closed_as=goal.closed_as,
        fundings=[
            GoalFundingOut(
                line_id=f.line_id,
                line_name=f.line.name,
                share=f.share,
                opening=quantize(f.opening),
                held=quantize(held[f.line_id]),
                adjustments=[
                    GoalAdjustmentOut(month=str(Month.of(a.month)), amount=quantize(a.amount))
                    for a in goal.adjustments
                    if a.line_id == f.line_id
                ],
            )
            for f in goal.fundings
        ],
        value=quantize(t.value),
        progress=_ratio(t.progress) or Decimal(0),
        remaining=quantize(t.remaining),
        expected=_money(t.months[-1].expected),
        months_left=t.months_left,
        required=_money(t.required),
        actual=_money(t.actual),
        estimated=_text(t.estimated),
        never=t.never,
        months_early=t.months_early,
        extra=_money(t.extra),
        status=t.status,
        effort=_money(effort),
    )


class GoalTierOut(BaseModel):
    tier: core.Tier
    value: Decimal
    target: Decimal
    progress: Decimal | None
    """Each goal counting up to its target; null for a tier without a goal."""
    professional: Decimal | None
    """The professional goals' part of the progress (F-GOAL-11); null without one."""


class GoalGateOut(BaseModel):
    """What unlocks the capstone this month, judged at the end of the month before
    (F-GOAL-10), on the viewer's own goals and the joint ones (the joint ones only in the joint
    scope)."""

    month: str
    """YYYY-MM, the month judged."""
    precaution: Decimal | None
    """The progress of the precaution goals to fill first; null without one."""
    ahead: int
    """Of the open goals with a deadline, those ahead or reached."""
    counted: int
    needed: int
    unlocked: bool


class GoalPlanOut(BaseModel):
    capacity: Decimal
    capacity_set: bool
    """Set by hand in the household settings; else the average net cash flow."""
    precaution_share: Decimal
    unallocated: Decimal
    months_to_fill: int | None
    """At this pace, how many months fill the precaution; null without a gap."""
    shortfall: Decimal
    """What the other goals miss of their required effort this month."""


class GoalsOut(BaseModel):
    month: str
    pyramid: list[GoalTierOut]
    capstone: GoalGateOut
    plan: GoalPlanOut
    goals: list[GoalOut]
    """Open goals, from the base of the pyramid up."""
    closed: list[GoalOut]


class GoalMonthOut(BaseModel):
    month: str
    value: Decimal
    gained: Decimal | None
    expected: Decimal | None
    gap: Decimal | None


class GoalDetailOut(BaseModel):
    goal: GoalOut
    months: list[GoalMonthOut]
    """From the start, the latest last."""


def _overview(db: Db, user_session: CurrentSession, now: Now, scope: Scope) -> service.Overview:
    return service.overview(db, user_session.user, scope, now, DEFAULT_BAND)


@router.get("")
def list_goals(
    user_session: CurrentSession, db: Db, now: Now, scope: Scope = Scope.HOUSEHOLD
) -> GoalsOut:
    """The pyramid, the month's effort plan and the goals in scope (F-GOAL-6, 7)."""
    o = _overview(db, user_session, now, scope)
    tiers = list(core.Tier)
    efforts = o.plan.allocations
    return GoalsOut(
        month=str(o.this_month),
        pyramid=[
            GoalTierOut(
                tier=tier,
                value=quantize(p.value),
                target=quantize(p.target),
                progress=_ratio(p.progress),
                professional=_ratio(p.professional),
            )
            for tier, p in o.pyramid.items()
        ],
        capstone=GoalGateOut(
            month=str(o.this_month.previous()),
            precaution=_ratio(o.capstone.precaution),
            ahead=o.capstone.ahead,
            counted=o.capstone.counted,
            needed=o.capstone.needed,
            unlocked=o.capstone.unlocked,
        ),
        plan=GoalPlanOut(
            capacity=quantize(o.capacity),
            capacity_set=o.capacity_set,
            precaution_share=o.precaution_share,
            unallocated=quantize(o.plan.unallocated),
            months_to_fill=o.plan.months_to_fill,
            shortfall=quantize(o.plan.shortfall),
        ),
        goals=[
            _out(g, t, o, efforts.get(g.id))
            for g, t in sorted(
                o.open, key=lambda pair: tiers.index(service.tier(pair[0], o.this_month))
            )
        ],
        closed=[_out(g, t, o, None) for g, t in o.closed],
    )


class GoalFixedItemOut(BaseModel):
    label: str
    frequency: FixedFrequency
    amount: Decimal
    """The expected outflow, positive."""
    monthly: Decimal


class GoalEssentialCategoryOut(BaseModel):
    name: str
    monthly: Decimal
    """Its average month of variable spending."""


class PrecautionProposalOut(BaseModel):
    months: int
    monthly_base: Decimal
    """The essential monthly base (F-GOAL-2): the two parts below."""
    monthly_fixed: Decimal
    """The monthly equivalent of the mandatory fixed expenses."""
    monthly_variable: Decimal
    """The essential categories' average variable spending; zero while the history is short."""
    history_months: int
    """The complete months the averages are taken on: below 3, the variable part is left out."""
    amount: Decimal
    items: list[GoalFixedItemOut]
    categories: list[GoalEssentialCategoryOut]


@router.get("/lines")
def goal_lines(user_session: CurrentSession, db: Db, now: Now) -> list[GoalLineOut]:
    """Each visible asset line this month: its worth, the part the viewer's goals set aside on
    it and the rest, free (F-GOAL-3)."""
    return [
        GoalLineOut(
            line_id=x.line.id,
            line_name=x.line.name,
            worth=quantize(x.worth),
            set_aside=quantize(x.set_aside),
            free=quantize(x.worth - x.set_aside),
        )
        for x in service.lines_free(db, user_session.user, now.date())
    ]


@router.get("/precaution-proposal")
def precaution_proposal(
    user_session: CurrentSession,
    db: Db,
    now: Now,
    months: Annotated[int, Query(description="1 to 12")] = core.DEFAULT_PROPOSAL_MONTHS,
    scope: Annotated[Scope, Query(description="Ignored: the spending is the household's")] = (
        Scope.HOUSEHOLD
    ),
) -> PrecautionProposalOut:
    """A target for the precaution: months of the essential monthly base (F-GOAL-2)."""
    base = service.essential_base(db, user_session.user, now.date())
    try:
        amount = core.precaution_proposal(base.monthly, months)
    except core.GoalError as exc:
        raise _unprocessable(str(exc)) from None
    return PrecautionProposalOut(
        months=months,
        monthly_base=base.monthly,
        monthly_fixed=base.monthly_fixed,
        monthly_variable=base.monthly_variable,
        history_months=base.history_months,
        amount=amount,
        categories=[GoalEssentialCategoryOut(name=n, monthly=m) for n, m in base.categories],
        items=[
            GoalFixedItemOut(
                label=i.label, frequency=i.frequency, amount=quantize(i.amount), monthly=i.monthly
            )
            for i in base.items
        ],
    )


@router.get("/{goal_id}")
def get_goal(goal_id: UUID, user_session: CurrentSession, db: Db, now: Now) -> GoalDetailOut:
    """A goal with its months (F-GOAL-7)."""
    o = _overview(db, user_session, now, Scope.HOUSEHOLD)
    found = next(((g, t) for g, t in [*o.open, *o.closed] if g.id == goal_id), None)
    if found is None:
        raise NOT_FOUND
    goal, t = found
    return GoalDetailOut(
        goal=_out(goal, t, o, o.plan.allocations.get(goal.id)),
        months=[
            GoalMonthOut(
                month=str(m.month),
                value=quantize(m.value),
                gained=_money(m.gained),
                expected=_money(m.expected),
                gap=_money(m.gap),
            )
            for m in t.months
        ],
    )


def _fundings(
    db: Db, user_session: CurrentSession, goal: Goal, given: list[GoalFundingIn]
) -> list[GoalFunding]:
    ids = [f.line_id for f in given]
    if len(set(ids)) != len(ids):
        raise _unprocessable("a line funds a goal once")
    lines = service.lines_by_id(db, user_session.user, ids)
    # A line kept keeps its row: a new one would clash with it before the old one is deleted.
    kept = {f.line_id: f for f in goal.fundings}
    out = []
    for f in given:
        line = lines.get(f.line_id)
        if line is None:
            raise _unprocessable("unknown wealth line")
        try:
            service.check_funding(goal, line)
        except core.GoalError as exc:
            raise _unprocessable(str(exc)) from None
        funding = kept.get(line.id) or GoalFunding(line_id=line.id, line=line)
        funding.share, funding.opening = f.share, f.opening
        out.append(funding)
    return out


def _professional(goal: Goal, cost: Decimal | None, aids: list[GoalAidIn] | None) -> None:
    """A professional goal's target is its cost less what others pay (F-GOAL-11); another
    goal keeps no cost, aid nor renewal."""
    if goal.pro_type is None:
        if cost is not None or aids or goal.renew_years is not None:
            raise _unprocessable("only a professional goal has a cost, aids or a renewal")
        goal.cost, goal.aids = None, []
        return
    if cost is not None:
        goal.cost = cost
    if aids is not None:
        goal.aids = [GoalAid(source=a.source, amount=a.amount, received=a.received) for a in aids]
    if goal.cost is None:
        raise _unprocessable("a professional goal needs its cost")
    try:
        goal.target = core.professional_target(
            goal.cost,
            [core.Aid(a.source, a.amount, a.received) for a in goal.aids],
            goal.pro_type,
        )
    except core.GoalError as exc:
        raise _unprocessable(str(exc)) from None


def _check(goal: Goal, this_month: Month) -> None:
    deadline = Month.of(goal.deadline) if goal.deadline else None
    try:
        core.check_goal(
            goal.target,
            precaution=goal.precaution,
            permanent=goal.permanent,
            pleasure=goal.pleasure,
            pro_type=goal.pro_type,
            renew_years=goal.renew_years,
            deadline=deadline,
            start=Month.of(goal.start),
            this_month=this_month,
        )
    except core.GoalError as exc:
        raise _unprocessable(str(exc)) from None


def _check_open(db: Db, goal: Goal) -> None:
    db.flush()
    try:
        service.check_open(db, goal)
    except service.SharesExceededError as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"{exc.line} would fund open goals beyond 100 %: {exc.left} % of its rises left",
        ) from None


def _detail(db: Db, user_session: CurrentSession, now: Now, goal: Goal) -> GoalOut:
    db.flush()
    db.refresh(goal)
    return get_goal(goal.id, user_session, db, now).goal


@router.post("", status_code=status.HTTP_201_CREATED)
def create_goal(body: GoalIn, user_session: CurrentSession, db: Db, now: Now) -> GoalOut:
    """The user owns the goals they create."""
    user = user_session.user
    this_month = Month.of(now.date())
    goal = Goal(
        household_id=user.household_id,
        name=body.name,
        precaution=body.precaution,
        fill_first=body.fill_first or not body.precaution,
        permanent=body.permanent or body.precaution,
        pleasure=body.pleasure,
        pro_type=body.pro_type,
        renew_years=body.renew_years,
        target=body.target or Decimal(0),
        start=(_month(body.start) if body.start else this_month).first_day(),
        deadline=_month(body.deadline).first_day() if body.deadline else None,
        owner_id=user.id,
        visibility=body.visibility,
    )
    _professional(goal, body.cost, body.aids)
    if goal.pro_type is None and body.target is None:
        raise _unprocessable("a goal needs a target")
    _check(goal, this_month)
    goal.fundings = _fundings(db, user_session, goal, body.fundings)
    db.add(goal)
    _check_open(db, goal)
    return _detail(db, user_session, now, goal)


def _goal(db: Db, user_session: CurrentSession, goal_id: UUID) -> Goal:
    goal = service.find(db, user_session.user, goal_id)
    if goal is None:
        raise NOT_FOUND
    return goal


@router.patch("/{goal_id}")
def update_goal(
    goal_id: UUID, body: GoalPatch, user_session: CurrentSession, db: Db, now: Now
) -> GoalOut:
    """Anyone who sees a goal edits it; only its owner changes who sees it (F-GOAL-8)."""
    goal = _goal(db, user_session, goal_id)
    given = body.model_fields_set
    this_month = Month.of(now.date())
    if body.visibility is not None and body.visibility != goal.visibility:
        if goal.owner_id != user_session.user.id:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "only its owner changes who sees it")
        goal.visibility = body.visibility
    if body.name is not None:
        goal.name = body.name
    if body.precaution is not None:
        goal.precaution = body.precaution
        goal.permanent = goal.permanent or body.precaution
    if body.fill_first is not None:
        goal.fill_first = body.fill_first
    # only a precaution goal is left unticked (ck_goal_fill_first_precaution)
    goal.fill_first = goal.fill_first or not goal.precaution
    if body.permanent is not None:
        goal.permanent = body.permanent
    if body.pleasure is not None:
        goal.pleasure = body.pleasure
    if body.target is not None:
        goal.target = body.target
    if "pro_type" in given:
        goal.pro_type = body.pro_type
        if body.pro_type is None and "renew_years" not in given:
            goal.renew_years = None  # another kind keeps no renewal
    if "renew_years" in given:
        goal.renew_years = body.renew_years
    if goal.pro_type is not None or {"pro_type", "cost", "aids", "renew_years"} & given:
        # A professional goal's target always follows its cost and aids, whatever is sent.
        _professional(goal, body.cost, body.aids)
    if "deadline" in given:
        goal.deadline = _month(body.deadline).first_day() if body.deadline else None
    if body.start is not None:
        goal.start = _month(body.start).first_day()
    if {
        "deadline",
        "start",
        "precaution",
        "fill_first",
        "permanent",
        "pleasure",
        "target",
        "pro_type",
        "cost",
        "aids",
        "renew_years",
    } & given:
        # An overdue goal stays editable: its deadline is only checked when it changes.
        kept = goal.deadline if "deadline" not in given else None
        _check(goal, min(this_month, Month.of(kept)) if kept else this_month)
    if "closed_from" in given:
        if body.closed_from is None:
            if goal.next_cycle is NextCycle.STARTED:
                raise _unprocessable("its next cycle has started: reopen that one instead")
            goal.closed_from, goal.closed_as, goal.next_cycle = None, None, None
        else:
            closed = _month(body.closed_from)
            if body.closed_as is None:
                raise _unprocessable("say whether the goal is archived or cancelled")
            # Next month at most: archived after this month, which still counts.
            if not Month.of(goal.start) <= closed <= this_month.next():
                raise _unprocessable("a goal closes from a month between its start and the next")
            goal.closed_from, goal.closed_as = closed.first_day(), body.closed_as
            if body.closed_as is ClosedAs.ARCHIVED and not body.next_cycle:
                goal.next_cycle = NextCycle.DECLINED  # no next cycle asked for (F-GOAL-11)
    if body.fundings is not None:
        goal.fundings = _fundings(db, user_session, goal, body.fundings)
    elif "visibility" in given:
        for f in goal.fundings:
            try:
                service.check_funding(goal, f.line)
            except core.GoalError as exc:
                raise _unprocessable(str(exc)) from None
    if goal.closed_from is None:
        _check_open(db, goal)
        if "closed_from" in given and service.reached(db, goal, now.date(), DEFAULT_BAND):
            raise _unprocessable(
                "this goal is reached: raise its cost to reopen it"
                if goal.pro_type is not None
                else "this goal is reached: raise its target or make it permanent to reopen it"
            )
    return _detail(db, user_session, now, goal)


def _adjustment(
    db: Db, user_session: CurrentSession, now: Now, goal_id: UUID, line_id: UUID, month: str
) -> tuple[Goal, GoalAdjustment | None, Month]:
    """The goal's adjustment of its envelope on the line in that month, if any."""
    goal = _goal(db, user_session, goal_id)
    if line_id not in {f.line_id for f in goal.fundings}:
        raise NOT_FOUND
    at = _month(month)
    if not Month.of(goal.start) <= at <= Month.of(now.date()):
        raise _unprocessable(
            "an envelope is adjusted in a month between its goal's start and this one"
        )
    found = next(
        (a for a in goal.adjustments if a.line_id == line_id and Month.of(a.month) == at), None
    )
    return goal, found, at


@router.put("/{goal_id}/envelopes/{line_id}/{month}")
def adjust_envelope(
    goal_id: UUID,
    line_id: UUID,
    month: str,
    body: GoalAdjustmentIn,
    user_session: CurrentSession,
    db: Db,
    now: Now,
) -> GoalDetailOut:
    """Set what the goal's envelope on the line holds from that month (F-GOAL-3): for a rise the
    app credited to it that was not for it. It never holds more than the line or the target
    allow. Anyone who sees the goal adjusts it."""
    goal, found, at = _adjustment(db, user_session, now, goal_id, line_id, month)
    if found is None:
        goal.adjustments.append(
            GoalAdjustment(line_id=line_id, month=at.first_day(), amount=body.amount)
        )
    else:
        found.amount = body.amount
    db.flush()
    db.refresh(goal)
    return get_goal(goal.id, user_session, db, now)


@router.delete("/{goal_id}/envelopes/{line_id}/{month}", status_code=status.HTTP_204_NO_CONTENT)
def remove_adjustment(
    goal_id: UUID, line_id: UUID, month: str, user_session: CurrentSession, db: Db, now: Now
) -> None:
    """The envelope goes back to what its rises and falls give."""
    goal, found, _ = _adjustment(db, user_session, now, goal_id, line_id, month)
    if found is None:
        raise NOT_FOUND
    goal.adjustments.remove(found)


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(goal_id: UUID, user_session: CurrentSession, db: Db, now: Now) -> None:
    """With its funding, never a line. Only its owner can; closing it keeps it instead."""
    goal = _goal(db, user_session, goal_id)
    if goal.owner_id != user_session.user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "only its owner deletes it")
    audit.record(
        db,
        user_session.user,
        AuditAction.GOAL_DELETED,
        now,
        private_to=goal.owner_id if goal.visibility is Visibility.PRIVATE else None,
        name=goal.name,
        tier=service.tier(goal, Month.of(now.date())).value,
    )
    db.delete(goal)
