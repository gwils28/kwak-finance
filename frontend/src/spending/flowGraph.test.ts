import { expect, test } from "vitest";
import { type FlowEntry, flowGraph, grouped } from "./flowGraph";

const entry = (key: string, side: "in" | "out", amount: number): FlowEntry => ({
  key,
  label: key,
  side,
  role: side === "in" ? "income" : "spent",
  amount,
  over: false,
});

test("several sources flow into a hub, then out", () => {
  const g = flowGraph(
    [entry("Salaries", "in", 2000), entry("Aids", "in", 500)],
    [entry("Housing", "out", 2500)],
    "Money in",
  );
  expect(g.nodes.map((n) => n.label)).toEqual(["Salaries", "Aids", "Money in", "Housing"]);
  expect(g.hub).toBe(2);
  expect(g.links.map((l) => [l.source, l.target, l.value])).toEqual([
    [0, 2, 2000],
    [1, 2, 500],
    [2, 3, 2500],
  ]);
});

test("a single source is the hub itself, not a band as wide as the chart", () => {
  const g = flowGraph(
    [entry("Salaries", "in", 2500)],
    [entry("Housing", "out", 1500), entry("Groceries", "out", 1000)],
    "Money in",
  );
  expect(g.nodes.map((n) => n.label)).toEqual(["Salaries", "Housing", "Groceries"]);
  expect(g.hub).toBe(0);
  expect(g.nodes[0]?.role).toBe("income");
  expect(g.links.map((l) => [l.source, l.target, l.value])).toEqual([
    [0, 1, 1500],
    [0, 2, 1000],
  ]);
});

test("a source of 90 % or more leaves the hub alone, without a plain band into it", () => {
  const g = flowGraph(
    [entry("Salaries", "in", 6000), entry("Aids", "in", 25)],
    [entry("Housing", "out", 6025)],
    "Money in",
  );
  expect(g.nodes.map((n) => n.label)).toEqual(["Money in", "Housing"]);
  expect(g.hub).toBe(0);
  expect(g.nodes[0]?.role).toBe("hub");
  expect(g.nodes[0]?.amount).toBe(6025);
  expect(g.links.map((l) => [l.source, l.target, l.value])).toEqual([[0, 1, 6025]]);
});

test("a small carried rest stays drawn beside a dominant income", () => {
  const g = flowGraph(
    [entry("Salaries", "in", 6000), { ...entry("Carried", "in", 126), role: "other" }],
    [entry("Housing", "out", 6126)],
    "Money in",
  );
  expect(g.nodes.map((n) => n.label)).toEqual(["Salaries", "Carried", "Money in", "Housing"]);
});

test("the smallest categories are one flow, never one over its targets", () => {
  const flow = (i: number, over = false): FlowEntry => ({
    key: `c${i}`,
    label: `c${i}`,
    side: "out",
    role: over ? "overspent" : "spent",
    amount: 100 - i,
    over,
  });
  const right = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => flow(i, i === 8));
  const drawn = grouped(right, (n) => `Others (${n})`);
  expect(drawn.map((e) => e.label).slice(7)).toEqual(["c8", "Others (2)"]);
  expect(drawn.find((e) => e.key === "c8")?.role).toBe("overspent");
  const sum = (all: FlowEntry[]) => all.reduce((s, e) => s + e.amount, 0);
  expect(sum(drawn)).toBe(sum(right));
});
