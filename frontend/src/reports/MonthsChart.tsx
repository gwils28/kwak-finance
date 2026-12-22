import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SpendingReportMonthOut, SpendingReportOut } from "../api/generated";
import { ACCENT, AXIS, axisTicks, Card, DataTable, GRID } from "../dashboard/charts";
import { useI18n } from "../i18n";
import {
  formatEurCompact,
  formatEurSigned,
  formatEurWhole,
  formatPercent,
  fromCents,
  toCents,
} from "../lib/money";
import { monthLabel, thisMonth } from "../lib/months";
import { ChartTip, Swatch, type TipRow } from "./ChartTip";
import { type Colours, OTHER } from "./colours";

const INCOME = "var(--color-flow-in)";
const BAR = 56;
/** The plot's height in pixels, about: the chart's less its margin and its axis. */
const PLOT = 238;
/** Beyond, a total above every bar would only be read as noise: the highest and the last. */
const LABELLED = 12;

type Spot = { cx?: number; cy?: number; index?: number };

/**
 * F-DSH-5: each month's total spending as one bar, its largest categories in colour from the
 * bottom, its income a mark across it: the gap is what was not spent. With a category in
 * focus, it alone keeps a colour.
 */
export function MonthsChart({
  report,
  colours,
  focus,
  onFocus,
}: {
  report: SpendingReportOut;
  colours: Colours;
  focus: { category_id: string; name: string } | null;
  onFocus: (id: string) => void;
}) {
  const { t } = useI18n();
  const w = t.reportInsights.months;
  const months = report.monthly;
  const drawn = focus ? [{ id: focus.category_id, name: focus.name, colour: ACCENT }] : colours;
  const cents = (m: SpendingReportMonthOut, id: string) =>
    toCents(m.by_category.find((c) => c.category_id === id)?.spent ?? "0");
  // In whole cents, so an empty remainder is 0, never -0.
  const otherOf = (m: SpendingReportMonthOut) =>
    drawn.reduce((rest, c) => rest - cents(m, c.id), toCents(m.spent));
  const spending = report.rows.filter((r) => r.section === "spending" && toCents(r.amount) > 0);
  const others = spending.length - drawn.length;
  const hasOther = months.some((m) => otherOf(m) !== 0);
  const otherName = focus ? w.everythingElse : w.others(others);
  const data = months.map((m) => ({
    month: m.month,
    income: Number(m.income),
    spent: Number(m.spent),
    other: otherOf(m) / 100,
    ...Object.fromEntries(drawn.map((c) => [c.id, cents(m, c.id) / 100])),
  }));
  const highest = Math.max(...data.map((d) => d.spent));
  const running = (i: number) => months[i]?.month === thisMonth();
  const labelled = (i: number) =>
    months.length <= LABELLED || i === months.length - 1 || data[i]?.spent === highest;

  const tooltip = ({ active, label }: { active?: boolean; label?: string | number }) => {
    const i = active ? months.findIndex((m) => m.month === label) : -1;
    const m = months[i];
    if (!m) return null;
    const before = months[i - 1];
    const total = toCents(m.spent);
    const share = (c: number) => (total > 0 ? formatPercent(c / total) : "");
    const parts: TipRow[] = drawn.map((c) => ({
      name: c.name,
      colour: c.colour,
      value: formatEurWhole(fromCents(cents(m, c.id))),
      share: share(cents(m, c.id)),
    }));
    if (hasOther)
      parts.push({
        name: otherName,
        colour: OTHER,
        value: formatEurWhole(fromCents(otherOf(m))),
        share: share(otherOf(m)),
      });
    const carry = (name: string, amount: string): TipRow[] =>
      toCents(amount) === 0 ? [] : [{ name, value: formatEurSigned(amount) }];
    return (
      <ChartTip
        title={monthLabel(m.month)}
        main={{ name: t.reports.totalSpent, value: formatEurWhole(m.spent) }}
        note={
          running(i)
            ? w.running
            : before &&
              w.versus(
                formatEurSigned(fromCents(total - toCents(before.spent))),
                monthLabel(before.month),
              )
        }
        groups={[
          parts.filter((_, n) => (n < drawn.length ? cents(m, drawn[n]?.id ?? "") : otherOf(m))),
          [
            { name: t.reports.income, colour: INCOME, value: formatEurWhole(m.income) },
            { name: t.reports.saved, value: formatEurWhole(m.saved) },
            ...carry(w.carriedIn, m.carried_in),
            ...carry(w.carriedOut, m.carried_out),
            { name: t.reports.rest, value: formatEurSigned(m.rest) },
          ],
        ]}
      />
    );
  };

  /** The income across its bar, wider than it. */
  const incomeMark = ({ cx, cy, index = 0 }: Spot) => {
    const half = Math.max(5, Math.min(BAR / 2 + 7, 380 / months.length));
    return (
      <line
        key={index}
        x1={(cx ?? 0) - half}
        x2={(cx ?? 0) + half}
        y1={cy}
        y2={cy}
        stroke={INCOME}
        strokeWidth={3}
        strokeLinecap="round"
      />
    );
  };
  const scale = axisTicks(data.flatMap((d) => [d.spent, d.income]));
  /** How far above its bar a total goes: past the income mark when they would overlap. */
  const lift = (i: number) => {
    const d = data[i];
    const above = d ? ((d.income - d.spent) / scale.domain[1]) * PLOT : 0;
    return above > -4 && above < 24 ? above + 9 : 9;
  };
  const total = ({ cx, cy, index = 0 }: Spot) =>
    labelled(index) ? (
      <text
        key={index}
        x={cx}
        y={(cy ?? 0) - lift(index)}
        textAnchor="middle"
        fontSize={12}
        fontWeight={700}
        fill="var(--color-fg)"
        stroke="var(--color-surface)"
        strokeWidth={3}
        paintOrder="stroke"
      >
        {months.length > 6
          ? formatEurCompact(data[index]?.spent ?? 0)
          : formatEurWhole(data[index]?.spent ?? 0)}
      </text>
    ) : (
      <g key={index} />
    );

  const series = [...drawn, ...(hasOther ? [{ id: "other", name: otherName, colour: OTHER }] : [])];
  return (
    <Card title={t.reports.overMonths} subtitle={focus ? w.focusHelp(focus.name) : w.help}>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {series.map((c) => (
          <li key={c.id}>
            {c.id === "other" ? (
              <span className="flex items-center gap-1.5">
                <Swatch colour={c.colour} /> {c.name}
              </span>
            ) : (
              <button
                type="button"
                aria-pressed={focus?.category_id === c.id}
                className="flex items-center gap-1.5 hover:underline"
                onClick={() => onFocus(c.id)}
              >
                <Swatch colour={c.colour} /> {c.name}
              </button>
            )}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <Swatch colour={INCOME} line /> {t.reports.income}
        </li>
      </ul>
      <div className="h-72" role="img" aria-label={t.reports.overMonths}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 20, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis
              dataKey="month"
              {...AXIS}
              interval="equidistantPreserveStart"
              tickFormatter={(m: string) => monthLabel(m)}
            />
            <YAxis
              {...AXIS}
              axisLine={false}
              width={64}
              {...scale}
              tickFormatter={(v: number) => formatEurCompact(v)}
            />
            <Tooltip
              content={tooltip}
              cursor={{ fill: GRID, opacity: 0.5 }}
              offset={BAR / 2 + 12}
              // From the plot's top, so it covers neither its bar nor the legend.
              position={{ y: 0 }}
              wrapperStyle={{ zIndex: 10 }}
            />
            {series.map((c, n) => (
              <Bar
                key={c.id}
                dataKey={c.id}
                name={c.name}
                stackId="spent"
                fill={c.colour}
                // A thin surface gap between stacked segments.
                stroke="var(--color-surface)"
                strokeWidth={1}
                maxBarSize={BAR}
                radius={n === series.length - 1 ? [5, 5, 0, 0] : 0}
                isAnimationActive={false}
              >
                {months.map((m, i) => (
                  <Cell
                    key={m.month}
                    fillOpacity={(focus && c.id === "other" ? 0.5 : 1) * (running(i) ? 0.75 : 1)}
                  />
                ))}
              </Bar>
            ))}
            <Line
              dataKey="income"
              stroke="none"
              dot={incomeMark}
              activeDot={false}
              isAnimationActive={false}
            />
            <Line
              dataKey="spent"
              stroke="none"
              dot={total}
              activeDot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <DataTable
        label={t.reports.overMonthsTable}
        head={[
          t.reports.month,
          t.reports.totalSpent,
          ...series.map((c) => c.name),
          t.reports.income,
          t.reports.saved,
          t.reports.rest,
        ]}
        rows={months.map((m) => [
          monthLabel(m.month),
          formatEurWhole(m.spent),
          ...drawn.map((c) => formatEurWhole(fromCents(cents(m, c.id)))),
          ...(hasOther ? [formatEurWhole(fromCents(otherOf(m)))] : []),
          formatEurWhole(m.income),
          formatEurWhole(m.saved),
          formatEurSigned(m.rest),
        ])}
      />
    </Card>
  );
}
