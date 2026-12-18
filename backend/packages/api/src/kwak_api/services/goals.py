"""Financial goals funded by wealth lines (F-GOAL): who sees them, their funding, the pyramid
and the month's effort plan."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from kwak_core import essentials
from kwak_core import goals as core
from kwak_core.audit import AuditAction
from kwak_core.budget import Month, month_range
from kwak_core.categories import CategoryKind
from kwak_core.fixed import FixedFrequency
from kwak_core.forecast import build_series
from kwak_core.money import quantize
from kwak_core.visibility import Scope, Visibility, can_view, in_scope
from kwak_core.wealth import WealthKind
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload, selectinload

from kwak_api.models import (
    ClosedAs,
    Goal,
    GoalFunding,
    Household,
    NextCycle,
    User,
    WealthLine,
    WealthValue,
)
from kwak_api.services import audit, spending, spending_budget, wealth


class SharesExceededError(Exception):
    """A line's shares in open goals would sum to more than 100 %."""

    def __init__(self, line: str, left: int) -> None:
        super().__init__(line)
        self.line, self.left = line, left


def _loaded() -> list[object]:
    return [
        joinedload(Goal.owner),
        selectinload(Goal.aids),
        selectinload(Goal.fundings).joinedload(GoalFunding.line).joinedload(WealthLine.category),
    ]


def visible_goals(db: Session, viewer: User) -> list[Goal]:
    goals = db.scalars(
        select(Goal)
        .where(Goal.household_id == viewer.household_id)
        .options(*_loaded())  # type: ignore[arg-type]
        .order_by(Goal.deadline.nulls_first(), Goal.name)
    )
    return [
        g
        for g in goals
        if can_view(owner_id=g.owner_id, visibility=g.visibility, viewer_id=viewer.id)
    ]


def find(db: Session, viewer: User, goal_id: UUID) -> Goal | None:
    return next((g for g in visible_goals(db, viewer) if g.id == goal_id), None)


def check_funding(goal: Goal, line: WealthLine, visibility: Visibility | None = None) -> None:
    """`visibility`: the line's, once changed."""
    core.check_funding_line(
        goal_owner_id=goal.owner_id,
        goal_visibility=goal.visibility,
        line_owner_id=line.owner_id,
        line_visibility=visibility or line.visibility,
        line_kind=line.category.kind,
    )


def _open_shares(db: Session, line_id: UUID, but: UUID | None) -> list[int]:
    query = (
        select(GoalFunding.share)
        .join(Goal)
        .where(GoalFunding.line_id == line_id, Goal.closed_from.is_(None))
    )
    if but is not None:
        query = query.where(Goal.id != but)
    return list(db.scalars(query))


def check_open(db: Session, goal: Goal) -> None:
    """What an open goal must respect against the household's other open goals."""
    for funding in goal.fundings:
        taken = _open_shares(db, funding.line_id, goal.id)
        try:
            core.check_line_shares([*taken, funding.share])
        except core.GoalError:
            raise SharesExceededError(funding.line.name, max(0, 100 - sum(taken))) from None


def check_line_visibility(db: Session, line: WealthLine, visibility: Visibility) -> None:
    """A line keeps funding its goals under its new visibility (F-GOAL-3)."""
    for funding in db.scalars(
        select(GoalFunding)
        .where(GoalFunding.line_id == line.id)
        .options(joinedload(GoalFunding.goal))
    ):
        check_funding(funding.goal, line, visibility)


def line_values(db: Session, line_ids: set[UUID]) -> dict[UUID, dict[Month, Decimal]]:
    out: dict[UUID, dict[Month, Decimal]] = defaultdict(dict)
    if line_ids:
        for line_id, month, amount in db.execute(
            select(WealthValue.line_id, WealthValue.month, WealthValue.amount).where(
                WealthValue.line_id.in_(line_ids)
            )
        ):
            out[line_id][Month.of(month)] = amount
    return out


def last_month(goal: Goal, this_month: Month) -> Month:
    """The month a goal is tracked to: this month, or the one before it closed."""
    if goal.closed_from is None:
        return this_month
    closed = Month.of(goal.closed_from).previous()
    return max(min(closed, this_month), Month.of(goal.start))


def tier(goal: Goal, this_month: Month) -> core.Tier:
    """The tier its deadline gives it in the last month it is tracked."""
    return core.tier_of(
        Month.of(goal.deadline) if goal.deadline else None,
        this_month=last_month(goal, this_month),
        precaution=goal.precaution,
        pleasure=goal.pleasure,
    )


def _funded(goal: Goal) -> core.FundedGoal:
    return core.FundedGoal(
        goal.id,
        goal.target,
        Month.of(goal.start),
        [core.Envelope(f.line_id, f.share, f.opening) for f in goal.fundings],
        Month.of(goal.deadline) if goal.deadline else None,
        goal.precaution,
        Month.of(goal.closed_from) if goal.closed_from else None,
        {(a.line_id, Month.of(a.month)): a.amount for a in goal.adjustments},
        goal.pleasure,
        goal.owner_id,
        goal.visibility,
        goal.fill_first,
    )


def _household_goals(db: Session, household_id: UUID) -> list[Goal]:
    return list(
        db.scalars(
            select(Goal)
            .where(Goal.household_id == household_id)
            .options(
                selectinload(Goal.fundings)
                .joinedload(GoalFunding.line)
                .joinedload(WealthLine.category),
                selectinload(Goal.adjustments),
            )
        )
    )


def envelopes(db: Session, household_id: UUID, this_month: Month) -> core.Envelopes:
    """Every goal's envelopes in the household up to this month (F-GOAL-3).

    All the household's goals count, whoever sees them: a line's rises and falls are shared
    out the same way for every viewer; so do the pleasure goals' gates (F-GOAL-10).
    """
    goals = _household_goals(db, household_id)
    line_rows = {f.line_id: f.line for g in goals for f in g.fundings}
    values = line_values(db, set(line_rows))
    lines = {
        line_id: core.Line(
            values.get(line_id, {}),
            Month.of(line.closed_from) if line.closed_from else None,
        )
        for line_id, line in line_rows.items()
    }
    first = min((Month.of(g.start) for g in goals), default=this_month)
    return core.envelopes(
        lines, [_funded(g) for g in goals], month_range(min(first, this_month), this_month)
    )


def _at(env: core.Envelopes, month: Month) -> int:
    return list(env.months).index(month)


def held(goal: Goal, env: core.Envelopes, this_month: Month) -> dict[UUID, Decimal]:
    """What the goal holds on each of its lines in the last month it is tracked."""
    k = _at(env, last_month(goal, this_month))
    return {f.line_id: env.held(goal.id, f.line_id)[k] for f in goal.fundings}


def track(goal: Goal, env: core.Envelopes, this_month: Month, band: Decimal) -> core.Tracking:
    last = last_month(goal, this_month)
    values = env.value(goal.id)[_at(env, Month.of(goal.start)) : _at(env, last) + 1]
    return core.track(
        goal.target,
        Month.of(goal.start),
        Month.of(goal.deadline) if goal.deadline else None,
        values,
        this_month=last,
        first=goal.precaution and goal.fill_first,
        locked=goal.pleasure and not env.gates(goal.id)[_at(env, last)].unlocked,
        band=band,
    )


def capstone(
    db: Session,
    viewer: User,
    scope: Scope,
    env: core.Envelopes,
    this_month: Month,
    band: Decimal,
) -> core.Gate:
    """This month's gate for a pleasure goal of the viewer's, or a joint one in the joint
    scope, judged at the end of last month (F-GOAL-10): it only looks at the viewer's own
    goals and the joint ones."""
    month = this_month.previous()
    if month < env.months[0]:
        return core.LOCKED

    def values(goal: core.FundedGoal) -> list[Decimal]:
        return env.value(goal.id)[_at(env, goal.start) : _at(env, month) + 1]

    return core.gate_at(
        [_funded(g) for g in _household_goals(db, viewer.household_id)],
        month,
        values,
        owner=viewer.id,
        joint=scope is Scope.JOINT,
        band=band,
    )


def archives_itself(goal: Goal, t: core.Tracking) -> bool:
    """A goal reached archives itself, but for a permanent one, and one to renew before its
    deadline (F-GOAL-8, F-GOAL-11)."""
    return core.archives_itself(
        t,
        permanent=goal.permanent,
        renew=goal.renew_years is not None,
        deadline=Month.of(goal.deadline) if goal.deadline else None,
    )


def reached(db: Session, goal: Goal, today: date, band: Decimal) -> bool:
    """Whether an open goal that is not permanent would archive itself at once."""
    this_month = Month.of(today)
    t = track(goal, envelopes(db, goal.household_id, this_month), this_month, band)
    return archives_itself(goal, t)


def start_cycles(db: Session, viewer: User, now: datetime) -> None:
    """Start the next cycle of each goal to renew archived from this month or before
    (F-GOAL-11): the same goal at its cost, without what others paid, its opening amounts 0,
    due N years after the previous deadline. A goal starts one next cycle over its life
    (§8.52), even once that cycle is deleted; a line's shares stay within 100 %, so a share
    taken since by another goal is not copied. Logged as the goal's owner, whoever reads."""
    this_month = Month.of(now.date())
    for g in _household_goals(db, viewer.household_id):
        if (
            g.renew_years is None
            or g.next_cycle is not None
            or g.closed_as is not ClosedAs.ARCHIVED
            or g.closed_from is None
            or Month.of(g.closed_from) > this_month
            or g.deadline is None
            or g.cost is None
        ):
            continue
        start = Month.of(g.closed_from)
        due = core.next_deadline(Month.of(g.deadline), g.renew_years, start=start)
        fundings = []
        for f in g.fundings:
            # A line closed or no longer fit to fund it since (a debt now) is left out.
            if f.line.closed_from is not None and Month.of(f.line.closed_from) <= start:
                continue
            try:
                check_funding(g, f.line)
            except core.GoalError:
                continue
            share = min(f.share, 100 - sum(_open_shares(db, f.line_id, None)))
            if share > 0:
                fundings.append(GoalFunding(line_id=f.line_id, share=share))
        try:
            # Two reads at once may both start it: the second one finds it started.
            with db.begin_nested():
                g.next_cycle = NextCycle.STARTED
                db.add(
                    Goal(
                        household_id=g.household_id,
                        name=g.name,
                        target=g.cost,
                        cost=g.cost,
                        pro_type=g.pro_type,
                        renew_years=g.renew_years,
                        renewed_from=g.id,
                        start=start.first_day(),
                        deadline=due.first_day(),
                        owner_id=g.owner_id,
                        visibility=g.visibility,
                        fundings=fundings,
                    )
                )
                db.flush()
        except IntegrityError:
            db.refresh(g)
            continue
        audit.record(
            db,
            db.get_one(User, g.owner_id),
            AuditAction.GOAL_RENEWED,
            now,
            private_to=g.owner_id if g.visibility is Visibility.PRIVATE else None,
            name=g.name,
            deadline=str(due),
        )
    db.flush()


@dataclass
class LineFree:
    line: WealthLine
    worth: Decimal
    set_aside: Decimal
    """By the goals the viewer sees."""


def lines_free(db: Session, viewer: User, today: date) -> list[LineFree]:
    """This month, each visible asset line's worth and the part the viewer's goals set aside."""
    this_month = Month.of(today)
    env = envelopes(db, viewer.household_id, this_month)
    k = _at(env, this_month)
    goals = [g for g in visible_goals(db, viewer) if g.closed_from is None]
    lines = [
        line for line in wealth.visible_lines(db, viewer) if line.category.kind is WealthKind.ASSET
    ]
    values = line_values(db, {line.id for line in lines})
    out = []
    for line in lines:
        worth = core.line_worth(
            core.Line(
                values.get(line.id, {}),
                Month.of(line.closed_from) if line.closed_from else None,
            ),
            this_month,
        )
        set_aside = sum((env.held(g.id, line.id)[k] for g in goals), Decimal(0))
        out.append(LineFree(line, worth, set_aside))
    return out


def capacity_months(db: Session, household_id: UUID, this_month: Month) -> list[Month]:
    """The last complete months the capacity is measured on, from the first one with a line."""
    return spending_budget.counted(
        month_range(core.add_months(this_month, -core.EFFORT_MONTHS), this_month.previous()),
        spending_budget.first_month(db, household_id),
    )


def capacity(db: Session, viewer: User, this_month: Month) -> Decimal:
    """The household's average monthly income minus spending over the last complete months,
    from the first one with a line: the same in every scope (F-GOAL-6). Savings
    lines stay in, since they are what goals are funded from."""
    household_id = viewer.household_id
    months = capacity_months(db, household_id, this_month)
    figures = spending_budget.figures_by_month(
        db, household_id, months, spending_budget.kinds(db, household_id)
    )
    return core.capacity([f.income - f.spent for f in figures.values()])


@dataclass
class Overview:
    this_month: Month
    open: list[tuple[Goal, core.Tracking]]
    closed: list[tuple[Goal, core.Tracking]]
    pyramid: dict[core.Tier, core.TierProgress]
    capstone: core.Gate
    capacity: Decimal
    capacity_set: bool
    precaution_share: Decimal
    plan: core.EffortPlan
    envelopes: core.Envelopes


def overview(db: Session, viewer: User, scope: Scope, now: datetime, band: Decimal) -> Overview:
    this_month = Month.of(now.date())
    start_cycles(db, viewer, now)
    goals = [
        g
        for g in visible_goals(db, viewer)
        if in_scope(scope, owner_id=g.owner_id, visibility=g.visibility, viewer_id=viewer.id)
    ]
    env = envelopes(db, viewer.household_id, this_month)
    tracked = [(g, track(g, env, this_month, band)) for g in goals]
    for g, t in tracked:
        if g.closed_from is None and archives_itself(g, t):
            # From next month: this month, when it got there, still counts.
            g.closed_from, g.closed_as = this_month.next().first_day(), ClosedAs.ARCHIVED
    open_ = [(g, t) for g, t in tracked if g.closed_from is None]
    closed = [(g, t) for g, t in tracked if g.closed_from is not None]

    household = db.get_one(Household, viewer.household_id)
    cap = (
        household.goal_capacity
        if household.goal_capacity is not None
        else capacity(db, viewer, this_month)
    )
    plan = core.effort_plan(
        cap,
        household.precaution_share,
        precaution={g.id: t.remaining for g, t in open_ if g.precaution and g.fill_first},
        others={
            g.id: t.required
            for g, t in open_
            if not (g.precaution and g.fill_first) and t.required is not None and t.remaining
        },
        pleasure={
            g.id: t.remaining
            for g, t in open_
            if g.pleasure and t.status is core.GoalStatus.OPEN and t.remaining
        },
    )
    return Overview(
        this_month,
        open_,
        closed,
        core.pyramid(
            core.PyramidGoal(tier(g, this_month), t.value, g.target, g.pro_type is not None)
            for g, t in open_
        ),
        capstone(db, viewer, scope, env, this_month, band),
        cap,
        household.goal_capacity is not None,
        household.precaution_share,
        plan,
        env,
    )


@dataclass
class FixedItem:
    label: str
    frequency: FixedFrequency
    amount: Decimal
    """The outflow each time, positive."""
    monthly: Decimal
    category: str = ""
    """Its category's name: the audit document shows it instead of the label (F-AUD-4)."""


def fixed_items(
    db: Session, viewer: User, today: date, *, mandatory: bool = False
) -> list[FixedItem]:
    """The household's fixed expenses in an expense category, neither paused nor ended: the
    same in every scope, the spending being the household's. With `mandatory`, those the
    essential monthly base counts (F-GOAL-2): the mandatory ones (F-FIX-5)."""
    this_month = Month.of(today)
    out = []
    for item in spending.fixed_expenses(db, viewer.household_id):
        if (
            item.paused
            or item.amount >= 0
            or item.category.kind is not CategoryKind.EXPENSE
            or (mandatory and not item.is_mandatory)
            or (item.last_month is not None and Month.of(item.last_month) < this_month)
        ):
            continue
        out.append(
            FixedItem(
                item.label,
                item.frequency,
                -item.amount,
                core.fixed_expenses([(item.frequency, item.amount)]),
                item.category.name,
            )
        )
    return sorted(out, key=lambda i: i.label.lower())


@dataclass
class EssentialBase:
    """The essential monthly base and its detail (F-GOAL-2)."""

    items: list[FixedItem]
    """The mandatory fixed expenses."""
    monthly_fixed: Decimal
    categories: list[tuple[str, Decimal]]
    """Each essential category's average month of variable spending, largest first; empty
    below `essentials.MIN_HISTORY` months."""
    monthly_variable: Decimal
    history_months: int
    """The complete months the averages are taken on."""
    monthly: Decimal


def essential_base(db: Session, viewer: User, today: date) -> EssentialBase:
    """The same in every scope, the spending being the household's."""
    household_id = viewer.household_id
    items = fixed_items(db, viewer, today, mandatory=True)
    monthly_fixed = core.fixed_expenses((i.frequency, -i.amount) for i in items)
    months = essentials.history(spending_budget.first_month(db, household_id), Month.of(today))
    averages: list[tuple[str, Decimal]] = []
    if len(months) >= essentials.MIN_HISTORY:
        rows = spending.categories(db, household_id)
        series = build_series(
            spending_budget.pieces(db, household_id, months[0], months[-1]),
            {c.id: c.kind for c in rows},
            [spending.core_item(i) for i in spending.fixed_expenses(db, household_id)],
            months,
        )
        for c in rows:
            if c.kind is not CategoryKind.EXPENSE or not c.essential:
                continue
            average = essentials.variable_average(series[c.id].variable)
            if average:
                averages.append((c.name, average))
        averages.sort(key=lambda a: (-a[1], a[0].lower()))
    monthly_variable = quantize(sum((a for _, a in averages), Decimal(0)))
    return EssentialBase(
        items,
        monthly_fixed,
        averages,
        monthly_variable,
        len(months),
        essentials.base(monthly_fixed, (a for _, a in averages)),
    )


def lines_by_id(db: Session, viewer: User, ids: list[UUID]) -> dict[UUID, WealthLine]:
    """The lines among `ids` the viewer can see."""
    wanted = set(ids)
    return {line.id: line for line in wealth.visible_lines(db, viewer) if line.id in wanted}
