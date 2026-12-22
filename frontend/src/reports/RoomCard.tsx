import type { SpendingReportOut, SpendingRoomOut } from "../api/generated";
import { Card } from "../dashboard/charts";
import { useI18n } from "../i18n";
import { formatEurWhole, formatPercent, fromCents, toCents } from "../lib/money";
import { Swatch } from "./ChartTip";

/** Where the money available went, by how much of a choice it is (F-DSH-7, invariant 55):
 * what came in, the rest carried in included, against what each part took. */
export function RoomCard({ report, room }: { report: SpendingReportOut; room: SpendingRoomOut }) {
  const { t } = useI18n();
  const w = t.reportInsights.room;
  const now = report.totals;
  const carried = toCents(report.monthly[0]?.carried_in ?? "0");
  const carriedOut = toCents(report.monthly.at(-1)?.carried_out ?? "0");
  const saved = toCents(now.saved);
  const rest = toCents(now.rest);
  // Money taken back from savings, and a deficit passed on, are available too.
  const available = toCents(now.income) + carried + Math.max(0, -saved) + Math.max(0, -carriedOut);
  const parts = [
    { name: w.fixedMandatory, cents: toCents(room.fixed_mandatory), colour: "fixed-mandatory" },
    { name: w.fixedOptional, cents: toCents(room.fixed_optional), colour: "fixed-optional" },
    { name: w.variableEssential, cents: toCents(room.variable_essential), colour: "essential" },
    { name: w.variableChosen, cents: toCents(room.variable_chosen), colour: "chosen" },
  ].map((p) => ({ ...p, colour: `var(--color-room-${p.colour})` }));
  const chosen = toCents(room.fixed_optional) + toCents(room.variable_chosen);
  parts.push({ name: w.saved, cents: Math.max(0, saved), colour: "var(--color-flow-saved)" });
  if (carriedOut > 0)
    parts.push({
      name: w.carriedOut,
      cents: carriedOut,
      colour: "var(--color-flow-saved-behind)",
    });
  parts.push({ name: w.rest, cents: Math.max(0, rest), colour: "var(--color-flow-other)" });
  const euros = (cents: number) => formatEurWhole(fromCents(cents));
  const share = (cents: number) => (available > 0 ? formatPercent(cents / available) : "");
  return (
    <Card
      title={w.title}
      subtitle={available > 0 ? w.help(euros(available), euros(chosen), share(chosen)) : undefined}
    >
      {(carried > 0 || rest < 0) && (
        <p className="text-sm">
          {carried > 0 && w.carried(euros(carried))} {rest < 0 && w.short(euros(-rest))}
        </p>
      )}
      <div className="flex h-10 gap-0.5 overflow-hidden rounded-md" aria-hidden="true">
        {parts
          .filter((p) => p.cents > 0)
          .map((p) => (
            <span
              key={p.name}
              title={`${p.name} : ${euros(p.cents)}`}
              style={{ flex: p.cents, background: p.colour }}
            />
          ))}
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
        {parts.map((p) => (
          <div key={p.name} className="text-sm">
            <dt className="flex items-center gap-1.5">
              <Swatch colour={p.colour} /> {p.name}
            </dt>
            <dd className="tabular-nums">
              <strong className="text-base">{euros(p.cents)}</strong>{" "}
              <span className="text-muted">{share(p.cents)}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-xs text-muted">{w.note}</p>
    </Card>
  );
}
