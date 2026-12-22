import {
  CartesianGrid,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { SpendingDotOut, SpendingInsightsOut } from "../api/generated";
import { AXIS, Card, CONTEXT, DataTable, GRID } from "../dashboard/charts";
import { useI18n } from "../i18n";

import { formatDate } from "../lib/dates";
import { currentLanguage } from "../lib/locale";
import { formatEurWhole, formatTenthIn } from "../lib/money";
import { monthLabel } from "../lib/months";
import { ChartTip } from "./ChartTip";

const SHOWN = 8;
const ROW = 40;
const UNUSUAL = "var(--color-secondary-600)";
/** Round steps of a logarithmic scale, in euros. */
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000];

type Point = SpendingDotOut & { x: number; y: number; row: number };
type Shape = { cx?: number; cy?: number; payload?: Point };

export function logTicks(amounts: number[]): number[] {
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const from = STEPS.findLastIndex((s) => s <= low);
  const to = STEPS.findIndex((s) => s >= high);
  return STEPS.slice(Math.max(0, from), to < 0 ? undefined : Math.max(to, from + 1) + 1);
}

/** Every variable purchase on a log scale, by category, the unusual ones named (F-DSH-7). */
export function UnusualCard({
  insights,
  focus,
}: {
  insights: SpendingInsightsOut;
  focus: string | null;
}) {
  const { t } = useI18n();
  const w = t.reportInsights.unusual;
  const { dots } = insights;
  if (dots.length === 0)
    return (
      <Card title={w.title}>
        <p className="text-sm text-muted">{w.empty}</p>
      </Card>
    );
  const present = insights.ranking.filter((id) => dots.some((d) => d.category_id === id));
  const shown = present.filter((id, i) => i < SHOWN || id === focus);
  const usual = new Map(insights.usual.map((u) => [u.category_id, u]));
  const points: Point[] = dots.flatMap((d, i) => {
    const row = shown.indexOf(d.category_id);
    // Spread over the row's height, so equal amounts do not hide one another.
    return row < 0 ? [] : [{ ...d, row, x: Number(d.amount), y: row + (((i * 7) % 5) - 2) * 0.09 }];
  });
  const medians = shown.flatMap((id, row) => {
    const u = usual.get(id);
    return u ? [{ x: Number(u.median), y: row, category_id: id }] : [];
  });
  const ticks = logTicks([...points.map((p) => Math.max(1, p.x)), ...medians.map((m) => m.x)]);
  const unusual = dots.filter((d) => d.unusual).sort((a, b) => Number(b.ratio) - Number(a.ratio));
  const times = (d: SpendingDotOut) =>
    w.times(
      formatTenthIn(d.ratio, currentLanguage()),
      formatEurWhole(usual.get(d.category_id)?.median ?? 0),
    );
  const faded = (id: string) => (focus && focus !== id ? 0.2 : 1);

  const dot = ({ cx, cy, payload }: Shape) => {
    if (!payload) return <g />;
    const odd = payload.unusual;
    return (
      <g opacity={faded(payload.category_id)}>
        {/* A target larger than the dot. */}
        <circle cx={cx} cy={cy} r={11} fill="transparent" />
        <circle
          cx={cx}
          cy={cy}
          r={odd ? 6 : 4}
          fill={odd ? UNUSUAL : CONTEXT}
          fillOpacity={odd ? 1 : 0.6}
          stroke={odd ? "var(--color-fg)" : "none"}
          strokeWidth={1.5}
        />
      </g>
    );
  };
  const medianMark = ({ cx = 0, cy = 0, payload }: Shape) => (
    <line
      x1={cx}
      x2={cx}
      y1={cy - 13}
      y2={cy + 13}
      stroke="var(--color-fg)"
      strokeWidth={2.5}
      opacity={faded(payload?.category_id ?? "")}
      pointerEvents="none"
    />
  );
  return (
    <Card title={w.title} subtitle={`${w.help} ${w.since(monthLabel(insights.dots_from))}`}>
      <div style={{ height: shown.length * ROW + 40 }} role="img" aria-label={w.title}>
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 4, right: 20, bottom: 0, left: 0 }}>
            <CartesianGrid horizontal={false} stroke={GRID} />
            <XAxis
              type="number"
              dataKey="x"
              scale="log"
              domain={[ticks[0] ?? 1, ticks.at(-1) ?? 100]}
              ticks={ticks}
              allowDataOverflow
              {...AXIS}
              tickFormatter={(v: number) => formatEurWhole(v)}
            />
            <YAxis
              type="number"
              dataKey="y"
              reversed
              domain={[-0.5, shown.length - 0.5]}
              ticks={shown.map((_, i) => i)}
              interval={0}
              width={104}
              {...AXIS}
              axisLine={false}
              tickFormatter={(i: number) => usual.get(shown[i] ?? "")?.name ?? ""}
            />
            <Tooltip
              cursor={false}
              content={({ active, payload }) => {
                const d = payload?.[0]?.payload as Point | undefined;
                if (!active || !d?.day) return null;
                return (
                  <ChartTip
                    title={`${formatDate(d.day)} · ${usual.get(d.category_id)?.name ?? ""}`}
                    main={{ name: d.label, value: formatEurWhole(d.amount) }}
                    note={times(d)}
                  />
                );
              }}
            />
            <Scatter data={points} shape={dot} isAnimationActive={false} />
            <Scatter
              data={medians}
              shape={medianMark}
              isAnimationActive={false}
              tooltipType="none"
            />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      {unusual.length === 0 ? (
        <p className="text-sm text-muted">
          {w.none} {w.few(insights.min_lines)}
        </p>
      ) : (
        <ul aria-label={w.list} className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          {unusual.slice(0, SHOWN).map((d) => (
            <li
              key={`${d.day}-${d.label}-${d.amount}`}
              style={{ opacity: focus && focus !== d.category_id ? 0.4 : 1 }}
            >
              <strong>
                {d.label} {formatEurWhole(d.amount)}
              </strong>{" "}
              <span className="text-muted">
                · {formatDate(d.day)} · {usual.get(d.category_id)?.name} · {times(d)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <DataTable
        label={w.table}
        head={[t.reports.category, w.lines, w.median, w.flagged]}
        rows={present.map((id) => {
          const mine = dots.filter((d) => d.category_id === id);
          return [
            usual.get(id)?.name ?? "",
            String(mine.length),
            formatEurWhole(usual.get(id)?.median ?? 0),
            String(mine.filter((d) => d.unusual).length),
          ];
        })}
      />
    </Card>
  );
}
