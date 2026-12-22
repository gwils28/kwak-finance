import { useState } from "react";
import type {
  ReportSection,
  SpendingComparisonOut,
  SpendingReportOut,
  SpendingReportRowOut,
} from "../api/generated";
import { Fold } from "../components/analysis";
import { Card } from "../dashboard/charts";
import { useI18n } from "../i18n";
import { formatEurSigned, formatEurWhole, formatPercent, formatPercentSigned } from "../lib/money";

const SHOWN = 8;

/** The fewest categories, the largest first, that make most of the spending. */
export function mostOf(amounts: number[], share = 0.7): { count: number; share: number } {
  const total = amounts.reduce((a, b) => a + b, 0);
  let sum = 0;
  let count = 0;
  for (const amount of amounts) {
    if (total <= 0 || sum / total >= share) break;
    sum += amount;
    count += 1;
  }
  return { count, share: total > 0 ? sum / total : 0 };
}

function Trend({ values, label }: { values: number[]; label: string }) {
  const max = Math.max(...values, 1);
  const x = (i: number) => 4 + (i * 82) / Math.max(1, values.length - 1);
  const y = (v: number) => 20 - (v / max) * 16;
  return (
    <svg viewBox="0 0 90 24" className="h-6 w-full" role="img" aria-label={label}>
      <polyline
        points={values.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
        fill="none"
        stroke="var(--color-chart-context)"
        strokeWidth={1.5}
      />
      <circle
        cx={x(values.length - 1)}
        cy={y(values.at(-1) ?? 0)}
        r={3}
        fill="var(--color-chart-accent)"
      />
    </svg>
  );
}

/** Each expense category as a row to choose: its bar with the period before marked on it, its
 * share, its months and its change in euros (a percentage of a small amount is noise). */
export function WhereItGoes({
  report,
  comparison,
  focus,
  onFocus,
}: {
  report: SpendingReportOut;
  comparison: SpendingComparisonOut | null;
  focus: string | null;
  onFocus: (id: string) => void;
}) {
  const { t } = useI18n();
  const w = t.reportInsights.where;
  const [all, setAll] = useState(false);
  const rows = report.rows.filter((r) => r.section === "spending" && Number(r.amount) > 0);
  // The period before, stopped at the same day as a running month; nothing without one.
  const before = comparison?.whole
    ? new Map(comparison.changes.map((c) => [c.category_id, c]))
    : null;
  const mark = (id: string) => Number(before?.get(id)?.before ?? 0);
  const max = Math.max(1, ...rows.map((r) => Math.max(Number(r.amount), mark(r.category_id))));
  const most = mostOf(rows.map((r) => Number(r.amount)));
  const shown = all ? rows : rows.filter((r, i) => i < SHOWN || r.category_id === focus);
  const trends = report.months > 2 && report.months <= 24;
  return (
    <Card
      title={w.title}
      subtitle={[
        w.top(most.count, formatPercent(most.share)),
        before && (comparison?.day ? w.markToDay(comparison.day) : w.mark),
        w.click,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <ul className="flex flex-col">
        {shown.map((r) => {
          const c = before?.get(r.category_id);
          return (
            <li key={r.category_id}>
              <button
                type="button"
                aria-pressed={focus === r.category_id}
                onClick={() => onFocus(r.category_id)}
                className={`grid w-full grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-md border-l-4 px-2 py-2 text-left text-sm hover:bg-bg sm:grid-cols-[9rem_1fr_8rem_6rem_5rem] ${
                  focus === r.category_id ? "border-accent bg-bg" : "border-transparent"
                }`}
              >
                <span className="truncate font-medium">{r.name}</span>
                <span className="relative order-3 col-span-2 h-4 sm:order-none sm:col-span-1">
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-0 left-0 rounded-r"
                    style={{
                      width: `${(Number(r.amount) / max) * 100}%`,
                      background: "var(--color-flow-spent)",
                    }}
                  />
                  {before && (
                    <span
                      aria-hidden="true"
                      className="absolute -inset-y-0.5 w-0.5 bg-fg"
                      style={{ left: `${(mark(r.category_id) / max) * 100}%` }}
                    />
                  )}
                </span>
                <span className="whitespace-nowrap text-right tabular-nums">
                  <strong>{formatEurWhole(r.amount)}</strong>{" "}
                  <span className="text-muted">{r.share && formatPercent(r.share)}</span>
                </span>
                <span className="hidden sm:block">
                  {trends && (
                    <Trend
                      label={w.trend(r.name)}
                      values={report.monthly.map((m) =>
                        Number(
                          m.by_category.find((x) => x.category_id === r.category_id)?.spent ?? 0,
                        ),
                      )}
                    />
                  )}
                </span>
                <span className="order-4 col-span-2 whitespace-nowrap text-right tabular-nums sm:order-none sm:col-span-1">
                  {c ? formatEurSigned(c.change) : ""}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {rows.length > SHOWN && (
        <button
          type="button"
          className="self-start text-sm text-accent underline"
          onClick={() => setAll(!all)}
        >
          {all ? w.less : w.more(rows.length - SHOWN)}
        </button>
      )}
    </Card>
  );
}

const SECTIONS: ReportSection[] = ["income", "spending", "savings"];

export function CategoryTable({ report }: { report: SpendingReportOut }) {
  const { t } = useI18n();
  const cell = "whitespace-nowrap px-3 py-2 text-right tabular";
  const line = (r: SpendingReportRowOut) => (
    <tr key={`${r.section}-${r.category_id}`}>
      <th scope="row" className="whitespace-nowrap px-3 py-2 text-left font-semibold">
        {r.name}
      </th>
      <td className={cell}>{formatEurWhole(r.amount)}</td>
      <td className={cell}>{formatEurWhole(r.monthly_average)}</td>
      <td className={cell}>{r.share === null ? "" : formatPercent(r.share)}</td>
      <td className={cell}>{report.compared ? formatEurWhole(r.previous) : ""}</td>
      <td className={cell}>{r.change === null ? "" : formatPercentSigned(r.change)}</td>
    </tr>
  );
  const headers = [
    t.reports.category,
    t.reports.total,
    t.reports.monthlyAverage,
    t.reports.share,
    t.reports.previous,
    t.reports.change,
  ];
  return (
    <Fold title={t.reportInsights.table}>
      <div className="overflow-x-auto">
        <table aria-label={t.reports.byCategory} className="w-full text-sm">
          <thead className="text-left text-muted">
            <tr>
              {headers.map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  className={`whitespace-nowrap px-3 py-2 font-medium ${i > 0 ? "text-right" : ""}`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          {SECTIONS.map((section) => {
            const rows = report.rows.filter((r) => r.section === section);
            if (rows.length === 0) return null;
            const name = t.reports.sections[section];
            const total = report.sections.find((x) => x.section === section);
            if (!total) return null;
            return (
              <tbody key={section} aria-label={name} className="divide-y divide-border">
                <tr className="border-t-4 border-border">
                  <th
                    colSpan={headers.length}
                    scope="rowgroup"
                    className="px-3 pt-4 pb-2 text-left"
                  >
                    {name}
                  </th>
                </tr>
                {rows.map(line)}
                <tr className="border-t-2 border-border font-bold">
                  <th scope="row" className="whitespace-nowrap px-3 py-2 text-left">
                    {t.reports.sectionTotal(name)}
                  </th>
                  <td className={cell}>{formatEurWhole(total.amount)}</td>
                  <td className={cell}>{formatEurWhole(total.monthly_average)}</td>
                  <td className={cell}>{Number(total.amount) > 0 ? formatPercent(1) : ""}</td>
                  <td className={cell}>{report.compared ? formatEurWhole(total.previous) : ""}</td>
                  <td className={cell}>
                    {total.change === null ? "" : formatPercentSigned(total.change)}
                  </td>
                </tr>
              </tbody>
            );
          })}
        </table>
      </div>
    </Fold>
  );
}
