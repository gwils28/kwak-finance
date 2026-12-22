/** The money flows' graph (F-DSH-2): what comes in on the left, what goes out on the right. */

export type FlowRole = "income" | "spent" | "overspent" | "saved" | "deficit" | "other";

export type FlowEntry = {
  key: string;
  label: string;
  side: "in" | "out";
  role: FlowRole;
  amount: number;
  over: boolean;
};

export type FlowNode = { key: string; label: string; role: FlowRole | "hub"; amount: number };
export type FlowLink = { source: number; target: number; value: number; role: FlowRole };

/** From this share of the money in, one source would draw a near plain band into the hub. */
const DOMINANT = 0.9;

/**
 * The sources flow into a hub, which flows out to the uses. A single source is the hub itself:
 * a band from it to a hub of the same size would only draw a plain rectangle. When one source
 * brings 90 % or more, the hub stands alone for the same reason (the totals list the sources),
 * but only among incomes: a carried rest or a deficit explains the month, so it stays drawn.
 */
export function flowGraph(
  left: FlowEntry[],
  right: FlowEntry[],
  hubLabel: string,
): { nodes: FlowNode[]; links: FlowLink[]; hub: number } {
  const [only] = left;
  if (left.length === 1 && only) {
    return {
      nodes: [only, ...right],
      links: right.map((e, i) => ({ source: 0, target: 1 + i, value: e.amount, role: e.role })),
      hub: 0,
    };
  }
  const total = left.reduce((sum, e) => sum + e.amount, 0);
  const onlyIncome = left.every((e) => e.role === "income");
  if (onlyIncome && total > 0 && left.some((e) => e.amount >= DOMINANT * total)) {
    return {
      nodes: [{ key: "hub", label: hubLabel, role: "hub", amount: total }, ...right],
      links: right.map((e, i) => ({ source: 0, target: 1 + i, value: e.amount, role: e.role })),
      hub: 0,
    };
  }
  const hub = left.length;
  return {
    nodes: [...left, { key: "hub", label: hubLabel, role: "hub", amount: total }, ...right],
    links: [
      ...left.map((e, i) => ({ source: i, target: hub, value: e.amount, role: e.role })),
      ...right.map((e, i) => ({ source: hub, target: hub + 1 + i, value: e.amount, role: e.role })),
    ],
    hub,
  };
}

/** Beyond, the smallest categories are one flow: the table lists each. */
const MAX_CATEGORIES = 7;

/** The flows out, with the smallest categories as one, named by `name`. A category over its
 * targets always keeps its own flow and its colour. */
export function grouped(right: FlowEntry[], name: (count: number) => string): FlowEntry[] {
  const spending = right.filter((e) => e.role === "spent" || e.role === "overspent");
  const small = spending.slice(MAX_CATEGORIES).filter((e) => e.role === "spent");
  if (small.length < 2) return right;
  const others: FlowEntry = {
    key: "out:others",
    label: name(small.length),
    side: "out",
    role: "spent",
    amount: small.reduce((sum, e) => sum + e.amount, 0),
    over: false,
  };
  return [
    ...spending.filter((e) => !small.includes(e)),
    others,
    ...right.filter((e) => !spending.includes(e)),
  ];
}
