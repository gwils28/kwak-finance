import type { SpendingChangeOut, SpendingComparisonOut } from "../api/generated";
import { Card, DataTable } from "../dashboard/charts";
import { useI18n } from "../i18n";
import { formatEurSigned, formatEurWhole, fromCents, isZero, toCents } from "../lib/money";
import { monthLabel } from "../lib/months";
import { Swatch } from "./ChartTip";

const SHOWN = 7;
const PARTS = [
  { key: "often", colour: "var(--color-change-often)" },
  { key: "dearer", colour: "var(--color-change-dearer)" },
  { key: "fixed", colour: "var(--color-change-fixed)" },
] as const;

type Segment = { key: string; colour: string; from: number; to: number };

/** The three effects end to end from zero, the falls to the left and the rises to the right. */
export function segments(change: Pick<SpendingChangeOut, "often" | "dearer" | "fixed">): Segment[] {
  let left = 0;
  let right = 0;
  return PARTS.flatMap(({ key, colour }) => {
    const value = Number(change[key]);
    if (value === 0) return [];
    const from = value < 0 ? left + value : right;
    const to = value < 0 ? left : right + value;
    if (value < 0) left = from;
    else right = to;
    return [{ key, colour, from, to }];
  });
}

/** The verdict judges the purchases: a change that comes mostly from fixed expenses is not
 * put down to chance. */
export function verdict(c: SpendingChangeOut): SpendingChangeOut["verdict"] | "fixed" {
  const fixed = Math.abs(toCents(c.fixed));
  return fixed > 0 && fixed >= Math.abs(toCents(c.often) + toCents(c.dearer)) ? "fixed" : c.verdict;
}

/** What changed in each category and why, in euros (F-DSH-7, invariant 54). */
export function ChangesCard({
  comparison,
  focus,
}: {
  comparison: SpendingComparisonOut | null;
  focus: string | null;
}) {
  const { t } = useI18n();
  const w = t.reportInsights.changes;
  if (!comparison)
    return (
      <Card title={w.title}>
        <p className="text-sm text-muted">{w.none}</p>
      </Card>
    );
  const moved = comparison.changes.filter((c) => !isZero(c.change) || segments(c).length > 0);
  const shown = moved.filter((c, i) => i < SHOWN || c.category_id === focus);
  const spans = shown.map((c) => segments(c));
  const low = Math.min(0, ...spans.flat().map((s) => s.from));
  const high = Math.max(0, ...spans.flat().map((s) => s.to));
  const at = (v: number) => ((v - low) / (high - low || 1)) * 100;
  const total = moved.reduce((sum, c) => sum + toCents(c.change), 0);
  const range = t.reports.range(
    monthLabel(comparison.before_start),
    monthLabel(comparison.before_end),
  );
  const detail = (c: SpendingChangeOut) =>
    [
      !isZero(c.often) && w.counts(c.count_before, c.count_after, formatEurSigned(c.often)),
      !isZero(c.dearer) &&
        w.averages(
          formatEurWhole(c.average_before ?? 0),
          formatEurWhole(c.average_after ?? 0),
          formatEurSigned(c.dearer),
        ),
      !isZero(c.fixed) && w.fixedPart(formatEurSigned(c.fixed)),
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <Card title={w.title} subtitle={w.help}>
      <p className="text-sm">
        <strong>{w.total(formatEurSigned(fromCents(total)), range)}</strong>
        {comparison.day !== null && w.toDay(comparison.day)}
      </p>
      {shown.length === 0 ? (
        <p className="text-sm text-muted">{w.same}</p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {PARTS.map((p) => (
              <li key={p.key} className="flex items-center gap-1.5">
                <Swatch colour={p.colour} /> {w[p.key]}
              </li>
            ))}
          </ul>
          <ul className="flex flex-col gap-3">
            {shown.map((c, i) => (
              <li
                key={c.category_id}
                className={`flex flex-col gap-1 text-sm ${
                  focus && focus !== c.category_id ? "opacity-40" : ""
                }`}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span>
                    <strong>{c.name}</strong>{" "}
                    <span className="text-xs text-muted">
                      {verdict(c) === "clear" && <span aria-hidden="true">▲ </span>}
                      {w.verdicts[verdict(c)]}
                    </span>
                  </span>
                  <strong className="whitespace-nowrap tabular-nums">
                    {formatEurSigned(c.change)}
                  </strong>
                </div>
                <div className="relative h-4" aria-hidden="true">
                  <span
                    className="absolute -inset-y-1 w-px bg-muted"
                    style={{ left: `${at(0)}%` }}
                  />
                  {spans[i]?.map((s) => (
                    <span
                      key={s.key}
                      className="absolute inset-y-0 rounded-sm border-x border-surface"
                      style={{
                        left: `${at(s.from)}%`,
                        width: `${at(s.to) - at(s.from)}%`,
                        background: s.colour,
                      }}
                    />
                  ))}
                </div>
                <span className="text-xs text-muted">{detail(c)}</span>
              </li>
            ))}
          </ul>
          <DataTable
            label={w.title}
            head={[
              t.reports.category,
              w.before,
              w.after,
              t.reports.change,
              w.often,
              w.dearer,
              w.fixed,
              w.verdict,
            ]}
            rows={moved.map((c) => [
              c.name,
              formatEurWhole(c.before),
              formatEurWhole(c.after),
              formatEurSigned(c.change),
              formatEurSigned(c.often),
              formatEurSigned(c.dearer),
              formatEurSigned(c.fixed),
              w.verdicts[verdict(c)],
            ])}
          />
        </>
      )}
    </Card>
  );
}
