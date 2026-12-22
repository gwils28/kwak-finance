import type { SpendingInsightsOut } from "../api/generated";
import { Fold } from "../components/analysis";
import { useI18n } from "../i18n";
import { formatEur, formatEurSigned, formatEurWhole, formatPercent } from "../lib/money";

/** Which categories make the months swing: shares of the variance (F-DSH-7, invariant 56). */
export function SwingFold({ insights }: { insights: SpendingInsightsOut }) {
  const { t } = useI18n();
  const w = t.reportInsights.swing;
  const shares = insights.swing;
  return (
    <Fold title={w.title} hint={w.hint}>
      {shares === null ? (
        <p className="text-sm text-muted">{w.few}</p>
      ) : (
        <>
          <p className="text-sm text-muted">
            {w.help(insights.swing_months)} {insights.swing_from_lines && w.fromLines}
          </p>
          <ul className="flex flex-col gap-2 text-sm">
            {shares.map((s) => (
              <li
                key={s.category_id}
                className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-3"
              >
                <span className="truncate">{s.name}</span>
                <span className="h-4">
                  <span
                    aria-hidden="true"
                    className="block h-full rounded-r bg-chart-context"
                    style={{ width: `${Math.min(100, Math.max(0, Number(s.share) * 100))}%` }}
                  />
                </span>
                <span className="text-right tabular-nums">{formatPercent(s.share)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Fold>
  );
}

type Side = { count: number; average: number };

/** One worked example of a change split in two, its figures computed as the page's are. */
function Example({
  title,
  before,
  after,
  reading,
}: {
  title: string;
  before: Side;
  after: Side;
  reading: string;
}) {
  const { t, language } = useI18n();
  const w = t.reportInsights.method;
  const moreOften = after.count - before.count;
  const dearerBy = after.average - before.average;
  const average = (before.average + after.average) / 2;
  const count = (before.count + after.count) / 2;
  const often = formatEurSigned(moreOften * average);
  const dearer = formatEurSigned(dearerBy * count);
  const total = after.count * after.average - before.count * before.average;
  const number = new Intl.NumberFormat(language, { signDisplay: "exceptZero" });
  const rows: [string, string, string][] = [
    [w.outings, String(before.count), String(after.count)],
    [w.average, formatEurWhole(before.average), formatEurWhole(after.average)],
    [
      w.total,
      formatEurWhole(before.count * before.average),
      formatEurWhole(after.count * after.average),
    ],
  ];
  return (
    <section aria-label={title} className="flex flex-col gap-2 rounded-lg border border-border p-3">
      <h4 className="font-semibold">{title}</h4>
      <table className="w-full">
        <thead className="text-muted">
          <tr>
            <td />
            <th className="py-1 text-right font-medium">{w.lastMonth}</th>
            <th className="py-1 text-right font-medium">{w.month}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([name, a, b]) => (
            <tr key={name} className="border-t border-border last:font-semibold">
              <th scope="row" className="py-1 text-left font-[inherit]">
                {name}
              </th>
              <td className="py-1 text-right tabular-nums">{a}</td>
              <td className="py-1 text-right tabular-nums">{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="list-disc pl-5">
        <li>
          {w.often(
            number.format(moreOften),
            average % 1 ? formatEur(average.toFixed(2)) : formatEurWhole(average),
            often,
          )}
        </li>
        <li>{w.dearer(formatEurSigned(dearerBy), String(count), dearer)}</li>
      </ul>
      <p>{w.sum(often, dearer, formatEurSigned(total))}</p>
      <p className="font-medium">{reading}</p>
    </section>
  );
}

/** How each statistic is computed and read, the split of a change with two worked examples. */
export function MethodFold() {
  const { t } = useI18n();
  const w = t.reportInsights.method;
  return (
    <Fold title={w.title} hint={w.hint}>
      <div className="flex flex-col gap-4 text-sm">
        <h3 className="text-base font-bold">{w.changesTitle}</h3>
        <p>{w.changesIntro}</p>
        <div className="grid gap-4 lg:grid-cols-2">
          <Example
            title={w.example1}
            before={{ count: 4, average: 30 }}
            after={{ count: 6, average: 35 }}
            reading={w.read1}
          />
          <Example
            title={w.example2}
            before={{ count: 6, average: 30 }}
            after={{ count: 4, average: 60 }}
            reading={w.read2}
          />
        </div>
        <p>{w.why}</p>
        <ul className="flex list-disc flex-col gap-2 pl-5 text-muted">
          {w.points.map((point) => (
            <li key={point}>{point}</li>
          ))}
        </ul>
      </div>
    </Fold>
  );
}
