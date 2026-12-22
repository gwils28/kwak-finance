import {
  ResponsiveContainer,
  Sankey,
  type SankeyLinkProps,
  type SankeyNodeProps,
  Tooltip,
} from "recharts";
import type { SpendingFlowOut } from "../api/generated";
import { Card, DataTable, TOOLTIP } from "../dashboard/charts";
import { useI18n } from "../i18n";
import { formatEurWhole, formatPercent } from "../lib/money";
import { type FlowEntry as Entry, flowGraph, grouped, type FlowRole as Role } from "./flowGraph";

const FILL: Record<Role, string> = {
  income: "var(--color-flow-in)",
  spent: "var(--color-flow-spent)",
  overspent: "var(--color-flow-overspent)",
  saved: "var(--color-flow-saved)",
  deficit: "var(--color-flow-overspent)",
  other: "var(--color-flow-other)",
};
const ORDER: Role[] = ["income", "spent", "overspent", "saved", "deficit", "other"];

const isCarry = (f: SpendingFlowOut) => f.kind === "carried_in" || f.kind === "carried_out";
/** A carried rest comes in from the month before and goes out to the next; a carried deficit
 * the other way round. */
const isCarriedDeficit = (f: SpendingFlowOut) =>
  isCarry(f) && (f.kind === "carried_in") !== (f.side === "in");

function roleOf(f: SpendingFlowOut): Role {
  if (f.kind === "deficit" || isCarriedDeficit(f)) return "deficit";
  if (isCarry(f)) return "other";
  if (f.side === "in") return "income";
  if (f.kind === "spending") return f.over ? "overspent" : "spent";
  if (f.kind === "saved") return "saved";
  return "other";
}

/** The flows on a phone, where a Sankey has no room: a bar each, what came in then out. */
function FlowBars({ title, entries, total }: { title: string; entries: Entry[]; total: number }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <h3 className="font-semibold">{title}</h3>
      {entries.map((e) => (
        <div key={e.key}>
          <p className="flex justify-between gap-3">
            <span>{e.label}</span>
            <strong className="tabular-nums">{formatEurWhole(e.amount)}</strong>
          </p>
          <span
            aria-hidden="true"
            className="block h-2 rounded-r"
            style={{ width: `${(e.amount / total) * 100}%`, background: FILL[e.role] }}
          />
        </div>
      ))}
    </div>
  );
}

/**
 * Where a report's money came from and went (F-DSH-2): income by category and money taken
 * back from savings on the left, spending by category, savings and the rest on the right.
 * Every node is labelled, the colours have a legend, and the table says each flow's status in
 * words.
 */
export function FlowsChart({
  flows,
  focus = null,
}: {
  flows: SpendingFlowOut[];
  /** The one category to keep in full colour. */
  focus?: string | null;
}) {
  const { t } = useI18n();
  const w = t.reports.flows;
  const entries: Entry[] = flows.map((f, i) => ({
    key: `${f.side}:${f.kind}:${f.category_id ?? i}`,
    // Income and spending flows are categories: their name; the others are named here.
    label:
      f.kind === "spending" || f.category_id
        ? (f.name ?? "")
        : isCarriedDeficit(f)
          ? w.carriedDeficit[f.kind as "carried_in" | "carried_out"]
          : w[f.kind],
    side: f.side,
    role: roleOf(f),
    amount: Number(f.amount),
    over: f.over,
  }));
  const bySize = (side: "in" | "out") => {
    const all = entries.filter((e) => e.side === side);
    // The categories' flows, income or spending, the largest first; then the others.
    const byCategory = all.filter((e) => ["income", "spent", "overspent"].includes(e.role));
    return [
      ...byCategory.sort((a, b) => b.amount - a.amount),
      ...all.filter((e) => !byCategory.includes(e)),
    ];
  };
  const left = bySize("in");
  const right = bySize("out");
  const total = left.reduce((sum, e) => sum + e.amount, 0);
  const drawn = grouped(right, w.others);
  const { hub, ...data } = flowGraph(left, drawn, w.hub);
  const focused = focus === null ? null : `out:spending:${focus}`;
  // A category folded into the others is not on the chart: nothing to single out.
  const faded = (e: { key?: string }) =>
    focused !== null && drawn.some((d) => d.key === focused) && e.key !== focused;
  // A single source is the hub: it keeps its colour and its label on the left.
  const single = left.length === 1;
  const height = Math.max(240, Math.max(left.length, drawn.length) * 44 + 40);
  const shown = [...left, ...right];

  const Node = ({ x, y, width, height: h, payload, index }: SankeyNodeProps) => {
    const node = payload as unknown as Entry;
    const isLeft = index < hub || (single && index === hub);
    const isHub = index === hub && !single;
    return (
      <g>
        {/* The hub is neither a flow nor in the legend: a neutral fill. */}
        <rect
          x={x}
          y={y}
          width={width}
          height={Math.max(h, 2)}
          rx={2}
          fill={isHub ? "var(--color-muted)" : FILL[node.role]}
        />
        <text
          x={isHub ? x + width / 2 : isLeft ? x - 8 : x + width + 8}
          y={isHub ? y - 8 : y + h / 2}
          textAnchor={isHub ? "middle" : isLeft ? "end" : "start"}
          dominantBaseline={isHub ? "auto" : "middle"}
          fontSize={12}
          fill="var(--color-fg)"
        >
          {node.label}
          <tspan fill="var(--color-muted)"> {formatEurWhole(node.amount)}</tspan>
        </text>
      </g>
    );
  };

  const Link = (props: SankeyLinkProps) => {
    const {
      sourceX,
      targetX,
      sourceY,
      targetY,
      sourceControlX,
      targetControlX,
      linkWidth,
      payload,
    } = props;
    const { role, target } = payload as unknown as { role: Role; target: Entry };
    return (
      <path
        d={`M${sourceX},${sourceY} C${sourceControlX},${sourceY} ${targetControlX},${targetY} ${targetX},${targetY}`}
        fill="none"
        stroke={FILL[role]}
        strokeOpacity={target.key !== "hub" && faded(target) ? 0.12 : 0.35}
        strokeWidth={Math.max(linkWidth, 1)}
      />
    );
  };

  return (
    <Card title={w.title} subtitle={w.help}>
      {total === 0 ? (
        <p className="text-sm text-muted">{w.none}</p>
      ) : (
        <>
          <div className="flex flex-col gap-4 sm:hidden">
            <FlowBars title={w.in} entries={left} total={total} />
            <FlowBars title={w.out} entries={drawn} total={total} />
          </div>
          <div className="hidden sm:block">
            <div style={{ height }}>
              <ResponsiveContainer width="100%" height="100%">
                <Sankey
                  data={data}
                  nameKey="label"
                  node={Node}
                  link={Link}
                  nodeWidth={12}
                  nodePadding={16}
                  sort={false}
                  margin={{ top: 24, right: 200, bottom: 8, left: 200 }}
                >
                  <Tooltip {...TOOLTIP} />
                </Sankey>
              </ResponsiveContainer>
            </div>
          </div>
          <ul aria-label={w.legend} className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {ORDER.filter((role) => shown.some((e) => e.role === role)).map((role) => (
              <li key={role} className="flex items-center gap-1.5">
                <span
                  className="inline-block h-3 w-3 rounded-sm"
                  style={{ background: FILL[role] }}
                />
                {w.roles[role]}
              </li>
            ))}
          </ul>
        </>
      )}
      <DataTable
        label={w.title}
        head={[w.side, w.flow, w.amount, w.share, w.status]}
        rows={shown.map((e) => [
          e.side === "in" ? w.in : w.out,
          e.label,
          formatEurWhole(e.amount),
          formatPercent(total ? e.amount / total : 0),
          e.role === "spent" || e.role === "overspent"
            ? e.over
              ? w.overTarget
              : w.withinTarget
            : "",
        ])}
      />
    </Card>
  );
}
