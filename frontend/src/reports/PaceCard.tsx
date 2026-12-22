import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { type SpendingPaceOut, spendingReportPace } from "../api/generated";
import { ErrorAlert } from "../components/ui";
import { ACCENT, AXIS, axisTicks, Card, CONTEXT, DataTable, GRID } from "../dashboard/charts";
import { useI18n } from "../i18n";
import { formatEurCompact, formatEurWhole, fromCents, toCents } from "../lib/money";
import { monthLabel } from "../lib/months";
import { SPENDING } from "../spending/queries";
import { ChartTip, Swatch } from "./ChartTip";

const MEDIAN = "var(--color-muted)";
const BAND = "var(--color-projection-band-outer)";

/** The last month's variable spending day by day against the months before it (F-DSH-7). */
export function PaceCard({
  month,
  focus,
}: {
  month: string;
  focus: { category_id: string; name: string } | null;
}) {
  const { t } = useI18n();
  const w = t.reportInsights.pace;
  const query = { month, category_id: focus?.category_id };
  const pace = useQuery({
    queryKey: [SPENDING, "report", "pace", query],
    queryFn: async () => (await spendingReportPace({ query, throwOnError: true })).data,
    placeholderData: keepPreviousData,
  });
  return (
    <Card title={focus ? `${w.title} · ${focus.name}` : w.title} subtitle={w.help}>
      {pace.isError && <ErrorAlert message={t.reportInsights.loadFailed} />}
      {pace.isPending && <p className="text-sm text-muted">{t.common.loading}</p>}
      {pace.data &&
        (pace.data.current.length === 0 ? (
          <p className="text-sm text-muted">{w.none}</p>
        ) : (
          <PaceChart pace={pace.data} />
        ))}
    </Card>
  );
}

function PaceChart({ pace }: { pace: SpendingPaceOut }) {
  const { t } = useI18n();
  const w = t.reportInsights.pace;
  const band = pace.low.length > 0;
  const days = Array.from({ length: 31 }, (_, i) => i);
  const amount = (values: string[], i: number) => {
    const value = values[i];
    return value === undefined ? null : Number(value);
  };
  const data = days.map((i) => ({
    day: i + 1,
    now: amount(pace.current, i),
    middle: amount(pace.middle, i),
    band: band ? [amount(pace.low, i), amount(pace.high, i)] : null,
    ...Object.fromEntries(pace.past.map((p) => [p.month, amount(p.spent, i)])),
  }));
  const last = pace.current.length - 1;
  const spent = pace.current[last] ?? "0";
  const usual = pace.middle[last];
  const gap = usual === undefined ? null : toCents(spent) - toCents(usual);
  const name = monthLabel(pace.month);
  const values = [
    ...pace.current,
    ...(band ? [...pace.high, ...pace.middle] : pace.past.flatMap((p) => p.spent)),
  ].map(Number);
  return (
    <>
      <p className="text-sm">
        <strong>
          {pace.day === null
            ? w.whole(formatEurWhole(spent), name)
            : w.soFar(formatEurWhole(spent), pace.day, name)}
        </strong>
        {" · "}
        {gap === null
          ? w.first
          : (gap >= 0 ? w.more : w.less)(
              formatEurWhole(fromCents(Math.abs(gap))),
              pace.past.length,
            )}
      </p>
      <div className="h-72 lg:h-96" role="img" aria-label={w.title}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke={GRID} />
            <XAxis dataKey="day" {...AXIS} interval={6} />
            <YAxis
              {...AXIS}
              axisLine={false}
              width={64}
              {...axisTicks(values)}
              tickFormatter={(v: number) => formatEurCompact(v)}
            />
            <Tooltip
              cursor={{ stroke: GRID }}
              content={({ active, label }) => {
                const i = Number(label) - 1;
                if (!active || !data[i]) return null;
                const now = pace.current[i];
                const middle = pace.middle[i];
                return (
                  <ChartTip
                    title={`${w.day} ${label}`}
                    main={now === undefined ? undefined : { name, value: formatEurWhole(now) }}
                    groups={[
                      [
                        ...(band || pace.past.length > 2
                          ? []
                          : pace.past.map((p) => ({
                              name: monthLabel(p.month),
                              colour: CONTEXT,
                              value: formatEurWhole(p.spent[i] ?? 0),
                            }))),
                        ...(middle !== undefined && pace.past.length > 2
                          ? [{ name: w.median, colour: MEDIAN, value: formatEurWhole(middle) }]
                          : []),
                      ],
                    ]}
                  />
                );
              }}
            />
            {band && (
              <Area
                dataKey="band"
                stroke="none"
                fill={BAND}
                fillOpacity={0.6}
                activeDot={false}
                isAnimationActive={false}
              />
            )}
            {band ? (
              <Line
                dataKey="middle"
                stroke={MEDIAN}
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
                isAnimationActive={false}
              />
            ) : (
              pace.past.map((p) => (
                <Line
                  key={p.month}
                  dataKey={p.month}
                  stroke={CONTEXT}
                  strokeWidth={1.5}
                  dot={false}
                  activeDot={false}
                  isAnimationActive={false}
                />
              ))
            )}
            <Line
              dataKey="now"
              stroke={ACCENT}
              strokeWidth={3}
              dot={false}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <li className="flex items-center gap-1.5">
          <Swatch colour={ACCENT} line /> {name}
        </li>
        {band && (
          <>
            <li className="flex items-center gap-1.5">
              <Swatch colour={MEDIAN} line /> {w.median}
            </li>
            <li className="flex items-center gap-1.5">
              <Swatch colour={BAND} /> {w.band}
            </li>
          </>
        )}
        {!band && pace.past.length > 0 && (
          <li className="flex items-center gap-1.5">
            <Swatch colour={CONTEXT} line />{" "}
            {pace.past.length <= 2
              ? pace.past.map((p) => monthLabel(p.month)).join(", ")
              : w.pastMonths}
          </li>
        )}
      </ul>
      <DataTable
        label={w.title}
        head={[
          w.day,
          name,
          ...(pace.middle.length ? [w.median] : []),
          ...pace.past.map((p) => monthLabel(p.month)),
        ]}
        rows={days.map((i) => [
          String(i + 1),
          pace.current[i] === undefined ? "" : formatEurWhole(pace.current[i]),
          ...(pace.middle.length ? [formatEurWhole(pace.middle[i] ?? 0)] : []),
          ...pace.past.map((p) => formatEurWhole(p.spent[i] ?? 0)),
        ])}
      />
    </>
  );
}
