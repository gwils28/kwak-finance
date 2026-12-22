import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import { type SpendingReportOut, spendingReport, spendingReportInsights } from "../api/generated";
import { Callout } from "../components/analysis";
import { HelpLink } from "../components/HelpLink";
import { ErrorAlert } from "../components/ui";
import { useI18n } from "../i18n";
import { isMonth, monthLabel, shiftMonth, thisMonth } from "../lib/months";
import { FlowsChart } from "../spending/FlowsChart";
import { SPENDING } from "../spending/queries";
import { CategoryTable, WhereItGoes } from "./CategoryCards";
import { ChangesCard } from "./ChangesCard";
import { type Colours, categoryColours } from "./colours";
import { KeyFigures } from "./KeyFigures";
import { MethodFold, SwingFold } from "./MethodFold";
import { MonthsChart } from "./MonthsChart";
import { PaceCard } from "./PaceCard";
import { RoomCard } from "./RoomCard";
import { UnusualCard } from "./UnusualCard";

const fieldClass = "rounded-md border border-border bg-surface px-3 py-2";
const labelClass = "flex flex-col gap-1 text-sm font-medium";
/** As the API: a report covers 10 years at most. */
const MAX_MONTHS = 120;

const PRESETS = [
  "thisMonth",
  "lastMonth",
  "thisQuarter",
  "thisYear",
  "lastYear",
  "last12",
] as const;
type Preset = (typeof PRESETS)[number] | "custom";
type Period = { start: string; end: string };

/** The months of a preset, around the current month. */
export function presetPeriod(preset: (typeof PRESETS)[number], today: string): Period {
  const year = today.slice(0, 4);
  const month = Number(today.slice(5, 7));
  const quarterStart = `${year}-${String(month - ((month - 1) % 3)).padStart(2, "0")}`;
  switch (preset) {
    case "thisMonth":
      return { start: today, end: today };
    case "lastMonth":
      return { start: shiftMonth(today, -1), end: shiftMonth(today, -1) };
    case "thisQuarter":
      return { start: quarterStart, end: shiftMonth(quarterStart, 2) };
    case "thisYear":
      return { start: `${year}-01`, end: `${year}-12` };
    case "lastYear":
      return { start: `${Number(year) - 1}-01`, end: `${Number(year) - 1}-12` };
    case "last12":
      return { start: shiftMonth(today, -11), end: today };
  }
}

function monthCount({ start, end }: Period): number {
  const index = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  return index(end) - index(start) + 1;
}

/** `initial`: the months to open on (a link from the overview), else this year. */
export function ReportsPage({ initial }: { initial?: Period }) {
  const { t } = useI18n();
  const ids = { preset: useId(), from: useId(), to: useId() };
  const [preset, setPreset] = useState<Preset>(initial ? "custom" : "thisYear");
  const [custom, setCustom] = useState<Period>(
    () => initial ?? presetPeriod("thisYear", thisMonth()),
  );
  const period = preset === "custom" ? custom : presetPeriod(preset, thisMonth());
  const started = !isMonth(period.start) || period.start <= thisMonth();
  const valid =
    started &&
    isMonth(period.start) &&
    isMonth(period.end) &&
    monthCount(period) >= 1 &&
    monthCount(period) <= MAX_MONTHS;

  const report = useQuery({
    queryKey: [SPENDING, "report", period],
    // With the period asked for: while the next one loads, the page still shows this one.
    queryFn: async () => ({
      asked: period,
      report: (await spendingReport({ query: period, throwOnError: true })).data,
    }),
    enabled: valid,
    placeholderData: keepPreviousData,
  });

  const choose = (next: Preset) => {
    // A custom period starts from the one on screen.
    if (next === "custom") setCustom(period);
    setPreset(next);
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1">
            <h1 className="text-3xl font-black tracking-tight">{t.reports.title}</h1>
            <HelpLink section="reports" />
          </div>
          <p className="text-sm text-muted">{t.reports.intro}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <label htmlFor={ids.preset} className={labelClass}>
            {t.reports.period}
            <select
              id={ids.preset}
              className={fieldClass}
              value={preset}
              onChange={(e) => choose(e.target.value as Preset)}
            >
              {[...PRESETS, "custom" as const].map((p) => (
                <option key={p} value={p}>
                  {t.reports.presets[p]}
                </option>
              ))}
            </select>
          </label>
          {preset === "custom" && (
            <>
              <label htmlFor={ids.from} className={labelClass}>
                {t.reports.from}
                <input
                  id={ids.from}
                  type="month"
                  className={fieldClass}
                  value={custom.start}
                  onChange={(e) => setCustom({ ...custom, start: e.target.value })}
                />
              </label>
              <label htmlFor={ids.to} className={labelClass}>
                {t.reports.to}
                <input
                  id={ids.to}
                  type="month"
                  className={fieldClass}
                  value={custom.end}
                  onChange={(e) => setCustom({ ...custom, end: e.target.value })}
                />
              </label>
            </>
          )}
        </div>
      </div>
      {!valid && <ErrorAlert message={started ? t.reports.badPeriod : t.reports.future} />}
      {valid && report.isError && <ErrorAlert message={t.reports.loadFailed} />}
      {valid && report.isPending && <p className="text-sm text-muted">{t.common.loading}</p>}
      {valid && report.data && <Report {...report.data} />}
    </div>
  );
}

function Report({ asked, report }: { asked: Period; report: SpendingReportOut }) {
  const { t } = useI18n();
  const w = t.reportInsights;
  const [chosen, setChosen] = useState<string | null>(null);
  const range = (start: string, end: string) => t.reports.range(monthLabel(start), monthLabel(end));
  // The months asked for, not those covered: cut to the current month, a running period would be
  // compared with other months than the report. No figures of another period while it loads.
  const statistics = useQuery({
    queryKey: [SPENDING, "report", "insights", asked],
    queryFn: async () => (await spendingReportInsights({ query: asked, throwOnError: true })).data,
    // The charts wait for it: on a failure, show them without the statistics at once.
    retry: false,
  });
  const insights = statistics.data;
  const spending = report.rows.filter((r) => r.section === "spending");
  // A category gone from the period cannot stay the focus.
  const focus = spending.find((r) => r.category_id === chosen) ?? null;
  const toggle = (id: string) => setChosen(id === focus?.category_id ? null : id);
  const colours: Colours = categoryColours(
    insights?.ranking ?? spending.map((r) => r.category_id),
    spending,
  );
  return (
    <>
      <p className="text-sm text-muted">
        {report.to_date
          ? t.reports.soFar(range(report.start, report.end))
          : range(report.start, report.end)}{" "}
        ·{" "}
        {report.compared
          ? t.reports.comparedWith(range(report.previous_start, report.previous_end))
          : report.first_month === report.start
            ? t.reports.firstMonth(monthLabel(report.start))
            : t.reports.notCompared(monthLabel(report.first_month ?? report.start))}
      </p>
      {report.rows.length === 0 ? (
        <p className="text-sm">{t.reports.nothing}</p>
      ) : (
        <>
          {focus && (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <button
                type="button"
                aria-label={w.clearFocus}
                className="rounded-full border-2 border-accent bg-surface px-3 py-1 font-medium"
                onClick={() => setChosen(null)}
              >
                {w.focus(focus.name)} <span aria-hidden="true">✕</span>
              </button>
              <span className="text-muted">{w.focusHelp}</span>
            </div>
          )}
          <KeyFigures report={report} insights={insights} />
          {insights && insights.below_zero >= 2 && (
            <Callout info>{w.tiles.belowZero(insights.below_zero)}</Callout>
          )}
          {statistics.isError && <ErrorAlert message={w.loadFailed} />}
          {/* The colours come with the statistics: wait for them rather than repaint. */}
          {statistics.isPending ? (
            <p className="text-sm text-muted">{t.common.loading}</p>
          ) : (
            spending.length > 0 && (
              <>
                {report.months > 1 && (
                  <MonthsChart report={report} colours={colours} focus={focus} onFocus={toggle} />
                )}
                <WhereItGoes
                  report={report}
                  comparison={insights?.comparison ?? null}
                  focus={focus?.category_id ?? null}
                  onFocus={toggle}
                />
              </>
            )
          )}
          {insights && spending.length > 0 && (
            <>
              <div className="grid gap-6 lg:grid-cols-2">
                <ChangesCard comparison={insights.comparison} focus={focus?.category_id ?? null} />
                <PaceCard month={report.end} focus={focus} />
              </div>
              <RoomCard report={report} room={insights.room} />
              <UnusualCard insights={insights} focus={focus?.category_id ?? null} />
            </>
          )}
          <FlowsChart flows={report.flows} focus={focus?.category_id ?? null} />
          {insights && <SwingFold insights={insights} />}
          <CategoryTable report={report} />
          <MethodFold />
        </>
      )}
    </>
  );
}
