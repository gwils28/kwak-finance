import type { SpendingInsightsOut, SpendingReportOut } from "../api/generated";
import { Tile, Tiles } from "../components/analysis";
import { useI18n } from "../i18n";
import { formatEurSigned, formatEurWhole, formatPercent, fromCents, toCents } from "../lib/money";

/** The period in four figures (F-DSH-7). The own result leaves the carries out, so a month
 * living on the rest it received shows it, with what covered it. */
export function KeyFigures({
  report,
  insights,
}: {
  report: SpendingReportOut;
  insights?: SpendingInsightsOut;
}) {
  const { t } = useI18n();
  const w = t.reportInsights.tiles;
  const now = report.totals;
  const own = toCents(now.income) - toCents(now.spent) - toCents(now.saved);
  // The carries between the period's own months cancel out.
  const carried = toCents(report.monthly[0]?.carried_in ?? "0");
  const carries = carried !== 0 || toCents(report.monthly.at(-1)?.carried_out ?? "0") !== 0;
  const euros = (cents: number) => formatEurWhole(fromCents(cents));
  const reading = () => {
    if (own >= 0) return w.ownHelp;
    if (carried > 0)
      return carried + own >= 0
        ? w.covered(euros(carried))
        : w.partly(euros(carried), euros(-carried - own));
    return toCents(now.income) < toCents(now.spent) ? w.overspent : w.oversaved;
  };
  const income = Number(now.income);
  return (
    <section aria-label={w.title}>
      <Tiles>
        <Tile
          label={report.months === 1 ? w.ownMonth : w.ownPeriod}
          value={formatEurSigned(fromCents(own))}
          note={
            <>
              {reading()}
              {carries && <> {w.rest(formatEurSigned(now.rest))}</>}
            </>
          }
        />
        <Tile
          label={w.spent}
          value={formatEurWhole(now.spent)}
          note={
            report.months > 1
              ? w.perMonth(formatEurWhole(Number(now.spent) / report.months))
              : insights?.usual_month
                ? w.usual(formatEurWhole(insights.usual_month), insights.usual_months)
                : undefined
          }
        />
        <Tile
          label={w.saved}
          value={formatEurWhole(now.saved)}
          note={income > 0 ? w.ofIncome(formatPercent(Number(now.saved) / income)) : undefined}
        />
        <Tile
          label={w.notSpent}
          value={now.savings_rate === null ? "-" : formatPercent(now.savings_rate)}
          note={w.notSpentHelp}
        />
      </Tiles>
    </section>
  );
}
