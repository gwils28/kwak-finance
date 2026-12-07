import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { type FormEvent, useId, useState } from "react";
import {
  type BudgetStatus,
  removeTarget,
  type SpendingAverageOut,
  type SpendingCategoryOut,
  type SpendingCellOut,
  type SpendingMatrixRowOut,
  setTarget,
} from "../api/generated";
import { detailSentence } from "../auth/errors";
import { HelpLink } from "../components/HelpLink";
import { InView } from "../components/InView";
import { useScrollToCurrent } from "../components/scrollToCurrent";
import { SCROLL_FRAME, STICKY_CORNER, STICKY_LEFT, STICKY_TOP } from "../components/stickyTable";
import { Button, ErrorAlert } from "../components/ui";
import { useI18n } from "../i18n";
import {
  amountInputShort,
  formatEurSigned,
  formatEurWhole,
  formatPercentSigned,
  isZero,
  parseEurInput,
} from "../lib/money";
import { monthLabel, shiftMonth, thisMonth } from "../lib/months";
import { matrixQuery, refreshSpending, spendingCategoriesQuery, targetsQuery } from "./queries";
import { YearView } from "./YearView";

export type BudgetSearch = { view?: "year"; months?: number; year?: number };

const PERIODS = [1, 3, 6, 12, 24];
const DEFAULT_PERIOD = 3;

/** Search params of /budget, validated: anything malformed is dropped. */
export function parseBudgetSearch(search: Record<string, unknown>): BudgetSearch {
  const months = Number(search.months);
  const year = Number(search.year);
  return {
    view: search.view === "year" ? "year" : undefined,
    months: PERIODS.includes(months) ? months : undefined,
    year: Number.isInteger(year) && year >= 1900 && year <= 2200 ? year : undefined,
  };
}

const route = getRouteApi("/app/budget");
// The target column stays in view next to the categories' (10rem wide).
const TARGET_COL = "sticky left-40 z-10 bg-surface";
const TARGET_HEAD =
  "sticky top-0 left-40 z-30 bg-surface shadow-[inset_0_-1px_0_var(--color-border)]";
// The target column is 6rem wide, so the year's average can follow it; on a phone the average
// scrolls away with the months, or no room would be left for them.
const TARGET_WIDTH = "w-24 max-w-24 min-w-24";
const AVERAGE_COL = "md:sticky md:left-64 md:z-10 shadow-[inset_-1px_0_0_var(--color-border)]";
const AVERAGE_HEAD =
  "sticky top-0 z-20 bg-surface md:left-64 md:z-30 shadow-[inset_-1px_-1px_0_var(--color-border)]";
const field = "rounded-md border border-border bg-surface px-3 py-2";

/** A cell's colour; the status is also said in words. */
export const LOOK: Record<BudgetStatus, string> = {
  under: "bg-budget-under-bg text-budget-under-fg",
  ahead: "bg-budget-under-bg text-budget-under-fg",
  on: "bg-budget-on-bg text-budget-on-fg",
  over: "bg-budget-over-bg text-budget-over-fg",
  behind: "bg-budget-over-bg text-budget-over-fg",
  far_under: "bg-budget-best-bg text-budget-best-fg",
  far_ahead: "bg-budget-best-bg text-budget-best-fg",
  far_over: "bg-budget-critical-bg text-budget-critical-fg",
  far_behind: "bg-budget-critical-bg text-budget-critical-fg",
  none: "",
};

/** The budget (F-BUD-1, 6, 9 to 12): the matrix by month, or the year. */
export function BudgetPage() {
  const { t } = useI18n();
  const b = t.spendingBudget;
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const ids = { period: useId(), year: useId() };
  const current = thisMonth();
  const thisYear = Number(current.slice(0, 4));
  const tab = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm font-medium ${active ? "bg-accent text-bg" : "text-muted hover:text-fg"}`;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1">
            <h1 className="text-3xl font-black tracking-tight">{b.title}</h1>
            <HelpLink section="budget" />
          </div>
          <p className="text-sm text-muted">{b.intro}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <nav aria-label={b.views} className="flex gap-1 rounded-full border border-border p-0.5">
            <Link
              to="/budget"
              search={{ months: search.months }}
              aria-current={search.view ? undefined : "page"}
              className={tab(!search.view)}
            >
              {b.byMonth}
            </Link>
            <Link
              to="/budget"
              search={{ view: "year", year: search.year }}
              aria-current={search.view ? "page" : undefined}
              className={tab(Boolean(search.view))}
            >
              {b.year}
            </Link>
          </nav>
          {search.view === "year" ? (
            <label htmlFor={ids.year} className="flex flex-col gap-1 text-sm font-medium">
              {b.yearChoice}
              <select
                id={ids.year}
                className={field}
                value={search.year ?? thisYear}
                onChange={(e) =>
                  void navigate({ search: (prev) => ({ ...prev, year: Number(e.target.value) }) })
                }
              >
                {[
                  ...new Set([
                    ...Array.from({ length: 6 }, (_, i) => thisYear - i),
                    search.year ?? thisYear,
                  ]),
                ]
                  .sort((a, b) => b - a)
                  .map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
              </select>
            </label>
          ) : (
            <label htmlFor={ids.period} className="flex flex-col gap-1 text-sm font-medium">
              {b.period}
              <select
                id={ids.period}
                className={field}
                value={search.months ?? DEFAULT_PERIOD}
                onChange={(e) =>
                  void navigate({
                    search: (prev) => ({ ...prev, months: Number(e.target.value) }),
                  })
                }
              >
                {PERIODS.map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? b.lastMonth : b.lastMonths(n)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>
      {search.view === "year" ? (
        <YearView year={search.year ?? thisYear} />
      ) : (
        <Matrix
          first={shiftMonth(current, -((search.months ?? DEFAULT_PERIOD) - 1))}
          last={current}
        />
      )}
    </div>
  );
}

function Matrix({ first, last }: { first: string; last: string }) {
  const { t } = useI18n();
  const b = t.spendingBudget;
  const matrix = useQuery(matrixQuery(first, last));
  const categories = useQuery(spendingCategoriesQuery);
  const [editing, setEditing] = useState<{
    category: SpendingCategoryOut;
    target: string | null;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const current = thisMonth();
  const frame = useScrollToCurrent<HTMLDivElement>(
    matrix.data && categories.data ? `${first}:${last}` : null,
  );

  if (matrix.isError) return <ErrorAlert message={t.errors.generic} />;
  if (!matrix.data || !categories.data) return <p>{t.common.loading}</p>;
  const data = matrix.data;
  const byId = new Map(categories.data.map((c) => [c.id, c]));
  const average = data.figures_average;
  const [firstAveraged, lastAveraged] = [data.average_months[0], data.average_months.at(-1)];
  const averageNote =
    firstAveraged && lastAveraged
      ? b.averageOf(monthLabel(firstAveraged), monthLabel(lastAveraged))
      : b.noAverage;
  const width = data.months.length + 3;

  const row = (r: SpendingMatrixRowOut, total = false) => {
    const category = r.category_id ? byId.get(r.category_id) : undefined;
    return (
      <tr
        key={r.category_id ?? r.name}
        className={`border-t border-border ${total ? "font-semibold" : ""}`}
      >
        <th
          scope="row"
          className={`${STICKY_LEFT} w-40 max-w-40 min-w-40 px-3 break-words py-2 text-left font-medium`}
        >
          {r.name}
        </th>
        <td className={`${TARGET_COL} ${TARGET_WIDTH} px-1 py-2 text-right`}>
          {category ? (
            <button
              type="button"
              aria-label={b.setTarget(r.name)}
              onClick={() => {
                setNotice("");
                setEditing({ category, target: r.target });
              }}
              className="tabular rounded px-2 py-1 hover:bg-accent/10 hover:text-accent"
            >
              {r.target === null ? b.noTarget : formatEurWhole(r.target)}
            </button>
          ) : (
            <span className="tabular px-2">
              {r.target === null ? "" : formatEurWhole(r.target)}
            </span>
          )}
        </td>
        <AverageCell average={r.average} />
        {r.cells.map((cell) => (
          <MatrixCell
            key={cell.month}
            cell={cell}
            name={r.name}
            categoryId={r.category_id}
            rowTarget={r.target}
          />
        ))}
      </tr>
    );
  };

  const section = (title: string) => (
    <tr>
      <th
        colSpan={width}
        scope="colgroup"
        className="px-3 pt-4 pb-1 text-left text-xs font-semibold text-muted uppercase"
      >
        {/* The cell spans the table: its title sticks, not the cell. */}
        <span className="sticky left-3">{title}</span>
      </th>
    </tr>
  );

  const figure = (label: string, key: "income" | "spent" | "saved" | "rest") => (
    <tr key={key} className="border-t border-border">
      <th scope="row" className={`${STICKY_LEFT} px-3 py-2 text-left font-medium`}>
        {label}
      </th>
      <td className={`${TARGET_COL}`} />
      <td
        className={`${AVERAGE_COL} tabular bg-surface px-2 py-2 text-right ${key === "rest" && average?.rest.startsWith("-") ? "text-negative" : ""}`}
      >
        {average && (key === "rest" ? formatEurSigned(average.rest) : formatEurWhole(average[key]))}
      </td>
      {data.figures.map((f, i) => (
        <td
          key={data.months[i]}
          className={`tabular px-2 py-2 text-right ${key === "rest" && f.rest.startsWith("-") ? "text-negative" : ""}`}
        >
          {key === "rest" ? formatEurSigned(f.rest) : formatEurWhole(f[key])}
        </td>
      ))}
    </tr>
  );

  return (
    <div className="flex flex-col gap-4">
      {editing && (
        <InView key={editing.category.id}>
          <TargetEditor
            category={editing.category}
            target={editing.target}
            onDone={(message) => {
              setEditing(null);
              setNotice(message);
            }}
          />
        </InView>
      )}
      {notice && (
        <p className="rounded-md border border-accent px-3 py-2 text-sm" aria-live="polite">
          {notice}
        </p>
      )}
      <div ref={frame} className={SCROLL_FRAME}>
        <table className="w-full text-sm" aria-label={b.caption}>
          <thead>
            <tr>
              <th className={`${STICKY_CORNER} w-40 max-w-40 min-w-40 px-3 py-2 text-left`}>
                {b.category}
              </th>
              <th className={`${TARGET_HEAD} ${TARGET_WIDTH} px-2 py-2 text-right`}>{b.target}</th>
              <th
                scope="col"
                title={averageNote}
                className={`${AVERAGE_HEAD} px-2 py-2 text-right whitespace-nowrap`}
              >
                {b.average(current.slice(0, 4))}
              </th>
              {data.months.map((m) => (
                <th
                  key={m}
                  scope="col"
                  aria-current={m === current ? "date" : undefined}
                  className={`${STICKY_TOP} px-2 py-2 text-right whitespace-nowrap capitalize`}
                >
                  {monthLabel(m)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.income.length > 0 && (
              <>
                {section(b.income)}
                {data.income.map((r) => row(r))}
                {row({ ...data.income_total, name: b.incomeTotal }, true)}
              </>
            )}
            {section(b.expenses)}
            {data.rows.map((r) => row(r))}
            {row({ ...data.total, name: b.spendingTotal }, true)}
            {section(b.savings)}
            {data.savings.map((r) => row(r))}
            {row({ ...data.savings_total, name: b.savingsTotal }, true)}
            {section(b.figures)}
            {figure(b.income, "income")}
            {figure(b.spent, "spent")}
            {figure(b.saved, "saved")}
            {figure(b.rest, "rest")}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">{b.legend}</p>
      <p className="text-xs text-muted">
        {averageNote}. {b.averageRule}
      </p>
    </div>
  );
}

/** The year's monthly average against the target next to it (F-BUD-12). */
function AverageCell({ average }: { average: SpendingAverageOut | null }) {
  const { t } = useI18n();
  const b = t.spendingBudget;
  if (!average) return <td className={`${AVERAGE_COL} bg-surface`} />;
  const judged = average.status !== "none";
  return (
    <td
      title={judged ? b.status[average.status] : undefined}
      className={`${AVERAGE_COL} tabular px-2 py-2 text-right whitespace-nowrap ${judged ? LOOK[average.status] : "bg-surface"}`}
    >
      <span className="block font-semibold">{formatEurWhole(average.amount)}</span>
      {average.gap !== null && (
        <span className="block text-xs">
          {formatEurSigned(average.gap)}
          {average.gap_ratio !== null && ` · ${formatPercentSigned(average.gap_ratio)}`}
        </span>
      )}
      {judged && <span className="sr-only">{b.status[average.status]}</span>}
    </td>
  );
}

function MatrixCell({
  cell,
  name,
  categoryId,
  rowTarget,
}: {
  cell: SpendingCellOut;
  name: string;
  categoryId: string | null;
  /** The target shown in the row's target column (today's). */
  rowTarget: string | null;
}) {
  const { t } = useI18n();
  const b = t.spendingBudget;
  // The gap is measured against that month's target: say it when it is not the column's,
  // or "103 € · -7 €" next to a 95 € target would read as a sign error.
  const otherTarget =
    cell.target !== null && (rowTarget === null || Number(cell.target) !== Number(rowTarget))
      ? b.monthTarget(formatEurWhole(cell.target))
      : null;
  const content = (
    <>
      <span className="block font-semibold">{formatEurWhole(cell.spent)}</span>
      {cell.gap !== null && (
        <span className="block text-xs">
          {formatEurSigned(cell.gap)}
          {cell.gap_ratio !== null && ` · ${formatPercentSigned(cell.gap_ratio)}`}
        </span>
      )}
      {otherTarget && <span className="block text-xs opacity-80">{otherTarget}</span>}
      {cell.status !== "none" && <span className="sr-only">{b.status[cell.status]}</span>}
    </>
  );
  return (
    <td className={`tabular px-1 py-1 text-right ${LOOK[cell.status]}`}>
      {categoryId ? (
        <Link
          to="/spending"
          search={{ month: cell.month, category: categoryId }}
          aria-label={`${b.openCell(name, monthLabel(cell.month))} · ${formatEurWhole(cell.spent)}${
            cell.status === "none" ? "" : ` · ${b.status[cell.status]}`
          }${otherTarget ? ` · ${otherTarget}` : ""}`}
          title={cell.status === "none" ? undefined : b.status[cell.status]}
          className="block rounded px-1 py-1 hover:underline"
        >
          {content}
        </Link>
      ) : (
        <span className="block px-1 py-1">{content}</span>
      )}
    </td>
  );
}

/** A category's monthly target (a minimum for savings and income), from a month on (F-BUD-1, 9, 11). */
function TargetEditor({
  category,
  target,
  onDone,
}: {
  category: SpendingCategoryOut;
  /** The target in force this month. */
  target: string | null;
  onDone: (message: string) => void;
}) {
  const { t } = useI18n();
  const e = t.spendingBudget.editor;
  const queryClient = useQueryClient();
  const id = useId();
  const title = { expense: e.title, savings: e.objectiveTitle, income: e.incomeTitle }[
    category.kind
  ](category.name);
  const current = thisMonth();
  const targets = useQuery(targetsQuery);
  const history = (targets.data ?? [])
    .filter((x) => x.category_id === category.id)
    .sort((a, b) => a.from_month.localeCompare(b.from_month));
  const [amount, setAmount] = useState(target ? amountInputShort(target) : "");
  const [from, setFrom] = useState(current);
  const [error, setError] = useState<string | null>(null);

  const write = async (value: string | null) => {
    setError(null);
    try {
      await setTarget({
        path: { category_id: category.id, month: from },
        body: { amount: value },
        throwOnError: true,
      });
      await refreshSpending(queryClient);
      onDone(e.saved);
    } catch (exc) {
      setError(detailSentence(exc) ?? t.errors.generic);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = parseEurInput(amount);
    if (value === null || value.startsWith("-") || isZero(value)) {
      setError(e.invalid);
      return;
    }
    void write(value);
  };

  const remove = async (month: string) => {
    setError(null);
    try {
      await removeTarget({ path: { category_id: category.id, month }, throwOnError: true });
      await refreshSpending(queryClient);
      // The amount shown may be the one just removed: close rather than offer it again.
      onDone(e.removed);
    } catch (exc) {
      setError(detailSentence(exc) ?? t.errors.generic);
    }
  };

  return (
    <form
      onSubmit={submit}
      aria-label={title}
      className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-4"
    >
      <h2 className="font-semibold">{title}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-amount`} className="text-sm font-medium">
            {e.amount}
          </label>
          <input
            id={`${id}-amount`}
            inputMode="decimal"
            value={amount}
            onChange={(ev) => setAmount(ev.target.value)}
            className={`${field} w-32 text-right font-mono`}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-from`} className="text-sm font-medium">
            {e.from}
          </label>
          <input
            id={`${id}-from`}
            type="month"
            required
            value={from}
            aria-describedby={`${id}-from-hint`}
            onChange={(ev) => ev.target.value && setFrom(ev.target.value)}
            className={field}
          />
        </div>
        <Button type="submit">{e.save}</Button>
        <Button variant="ghost" onClick={() => void write(null)}>
          {e.none}
        </Button>
        <Button variant="ghost" onClick={() => onDone("")}>
          {t.common.cancel}
        </Button>
      </div>
      <p id={`${id}-from-hint`} className="text-xs text-muted">
        {from < current ? e.pastNote(monthLabel(from)) : e.fromHint}
      </p>
      <ErrorAlert message={error} />
      {history.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <h3 className="font-medium">{e.history}</h3>
          <ul className="flex flex-col gap-1">
            {history.map((x) => (
              <li key={x.from_month} className="flex items-center gap-3">
                <span>
                  {x.amount === null
                    ? e.noneFrom(monthLabel(x.from_month))
                    : e.fromMonth(monthLabel(x.from_month), formatEurWhole(x.amount))}
                </span>
                <Button
                  variant="ghost"
                  className="px-2 py-0.5 text-xs"
                  aria-label={e.remove(monthLabel(x.from_month))}
                  onClick={() => void remove(x.from_month)}
                >
                  {t.common.delete}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
