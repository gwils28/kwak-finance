import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import type { SpendingChangeOut } from "../api/generated";
import { fakeApi, owner } from "../test/fakeApi";
import { TestApp } from "../test/TestApp";
import { mostOf } from "./CategoryCards";
import { segments, verdict } from "./ChangesCard";
import { logTicks } from "./UnusualCard";

beforeAll(() => {
  // Recharts measures its container; jsdom has no layout engine.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 14));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const plain = (text: string | null) => text?.replace(/[  ]/g, " ");

const figures = (income: string, spent: string, saved: string, rest: string) => ({
  income,
  spent,
  saved,
  rest,
  carried_in: "0.00",
  carried_out: "0.00",
  savings_rate: "0.3000",
});
const row = (section: string, id: string, name: string, extra: object) => ({
  section,
  category_id: id,
  name,
  monthly_average: "0.00",
  share: null,
  previous: "0.00",
  change: null,
  ...extra,
});
const report = {
  start: "2026-01",
  end: "2026-12",
  to_date: false,
  first_month: "2024-01",
  months: 12,
  previous_start: "2025-01",
  previous_end: "2025-12",
  compared: true,
  totals: figures("30000.00", "21000.00", "200.00", "8800.00"),
  previous: figures("29000.00", "20000.00", "200.00", "8800.00"),
  changes: { income: "0.0345", spent: "0.0500", saved: "0.0000", rest: null },
  sections: [
    {
      section: "income",
      amount: "30000.00",
      monthly_average: "2500.00",
      previous: "29000.00",
      change: "0.0345",
    },
    {
      section: "spending",
      amount: "21000.00",
      monthly_average: "1750.00",
      previous: "20000.00",
      change: "0.0500",
    },
    {
      section: "savings",
      amount: "200.00",
      monthly_average: "16.67",
      previous: "200.00",
      change: "0.0000",
    },
  ],
  rows: [
    row("income", "c-salaries", "Salaries", {
      amount: "30000.00",
      monthly_average: "2500.00",
      share: "1.0000",
      previous: "29000.00",
      change: "0.0345",
    }),
    row("spending", "c-housing", "Housing", {
      amount: "12000.00",
      monthly_average: "1000.00",
      share: "0.5714",
      previous: "10000.00",
      change: "0.2000",
    }),
    row("spending", "c-groceries", "Groceries", {
      amount: "9000.00",
      monthly_average: "750.00",
      share: "0.4286",
      previous: "10000.00",
      change: "-0.1000",
    }),
    row("savings", "c-savings", "Savings", {
      amount: "200.00",
      monthly_average: "16.67",
      share: "1.0000",
      previous: "200.00",
      change: "0.0000",
    }),
  ],
  monthly: Array.from({ length: 12 }, (_, i) => ({
    carried_in: "0.00",
    carried_out: "0.00",
    month: `2026-${String(i + 1).padStart(2, "0")}`,
    income: "2500.00",
    spent: "1750.00",
    saved: "16.67",
    rest: "733.33",
    by_category: [],
  })),
  flows: [
    {
      kind: "income",
      side: "in",
      amount: "30000.00",
      category_id: "c-salaries",
      name: "Salaries",
      over: false,
    },
    {
      kind: "spending",
      side: "out",
      amount: "12000.00",
      category_id: "c-housing",
      name: "Housing",
      over: true,
    },
    {
      kind: "spending",
      side: "out",
      amount: "9000.00",
      category_id: "c-groceries",
      name: "Groceries",
      over: false,
    },
    { kind: "saved", side: "out", amount: "200.00", category_id: null, name: null, over: false },
    {
      kind: "unallocated",
      side: "out",
      amount: "8800.00",
      category_id: null,
      name: null,
      over: false,
    },
  ],
};

const insights = {
  ranking: ["c-housing", "c-groceries"],
  usual_month: "1700.00",
  usual_months: 2,
  below_zero: 0,
  comparison: {
    start: "2026-10",
    end: "2026-10",
    before_start: "2026-09",
    before_end: "2026-09",
    day: 14,
    whole: true,
    changes: [
      {
        category_id: "c-groceries",
        name: "Groceries",
        before: "120.00",
        after: "210.00",
        change: "90.00",
        count_before: 4,
        count_after: 6,
        average_before: "30.00",
        average_after: "35.00",
        often: "65.00",
        dearer: "25.00",
        fixed: "0.00",
        verdict: "few",
        score: null,
      },
    ],
  },
  room: {
    fixed_mandatory: "12000.00",
    fixed_optional: "1000.00",
    variable_essential: "6000.00",
    variable_chosen: "2000.00",
  },
  dots_from: "2026-01",
  dots: [
    {
      category_id: "c-groceries",
      day: "2026-10-03",
      label: "Market",
      amount: "60.00",
      ratio: "1.00",
      unusual: false,
    },
    {
      category_id: "c-groceries",
      day: "2026-10-05",
      label: "Feast",
      amount: "265.00",
      ratio: "4.42",
      unusual: true,
    },
  ],
  usual: [{ category_id: "c-groceries", name: "Groceries", lines: 12, median: "60.00" }],
  min_lines: 10,
  swing: [{ category_id: "c-groceries", name: "Groceries", share: "1.0000" }],
  swing_months: 6,
  swing_from_lines: false,
};
const pace = {
  month: "2026-10",
  day: 3,
  current: ["10.00", "10.00", "40.00"],
  past: [{ month: "2026-09", spent: Array(31).fill("25.00") }],
  middle: Array(31).fill("25.00"),
  low: [],
  high: [],
};

function api(
  answer: (url: URL) => object = () => report,
  statistics: object = insights,
  askedInsights: URL[] = [],
) {
  const asked: URL[] = [];
  fakeApi({
    "GET /api/spending/report/insights": (_, url) => {
      askedInsights.push(url);
      return Response.json(statistics);
    },
    "GET /api/spending/report/pace": () => Response.json(pace),
    "GET /api/auth/me": () => Response.json(owner),
    "GET /api/spending/report": (_, url) => {
      asked.push(url);
      return Response.json(answer(url));
    },
  });
  return asked;
}

test("the reports tab shows this year's key figures", async () => {
  const asked = api();
  render(<TestApp path="/reports" />);

  const summary = await screen.findByRole("region", { name: "Key figures" });
  expect(plain(summary.textContent)).toContain("Spent€21,000€1,750 a month on average.");
  expect(plain(summary.textContent)).toContain("The period's own result+€8,800");
  expect(plain(summary.textContent)).toContain("Put aside€2001% of the income.");
  expect(plain(summary.textContent)).toContain("Not spent30%");
  expect(screen.getByText(/Compared with Jan 2025 – Dec 2025/)).toBeInTheDocument();
  expect(asked[0]?.searchParams.get("start")).toBe("2026-01");
  expect(asked[0]?.searchParams.get("end")).toBe("2026-12");
  expect(asked[0]?.searchParams.has("scope")).toBe(false);
});

test("a preset or a custom period changes the months asked for", async () => {
  const asked = api();
  render(<TestApp path="/reports" />);
  const user = userEvent.setup();
  await screen.findByRole("region", { name: "Key figures" });

  await user.selectOptions(screen.getByLabelText("Period"), "lastYear");
  await vi.waitFor(() => expect(asked.at(-1)?.searchParams.get("start")).toBe("2025-01"));
  await user.selectOptions(screen.getByLabelText("Period"), "thisQuarter");
  await vi.waitFor(() => expect(asked.at(-1)?.searchParams.get("end")).toBe("2026-12"));
  expect(asked.at(-1)?.searchParams.get("start")).toBe("2026-10");
  await user.selectOptions(screen.getByLabelText("Period"), "last12");
  await vi.waitFor(() => expect(asked.at(-1)?.searchParams.get("start")).toBe("2025-11"));

  await user.selectOptions(screen.getByLabelText("Period"), "custom");
  // jsdom cannot type into <input type="month">: set the value as the picker would.
  fireEvent.change(screen.getByLabelText("First month"), { target: { value: "2024-03" } });
  await vi.waitFor(() => expect(asked.at(-1)?.searchParams.get("start")).toBe("2024-03"));
  expect(asked.at(-1)?.searchParams.get("end")).toBe("2026-10");
});

test("a custom period ending before it starts is not asked for", async () => {
  const asked = api();
  render(<TestApp path="/reports" />);
  const user = userEvent.setup();
  await screen.findByRole("region", { name: "Key figures" });
  await user.selectOptions(screen.getByLabelText("Period"), "custom");
  const count = asked.length;
  fireEvent.change(screen.getByLabelText("Last month"), { target: { value: "2020-01" } });

  expect(screen.getByRole("alert")).toHaveTextContent(/must come before/);
  expect(asked.length).toBe(count);
});

test("the table lists the income, spending and savings categories with their totals", async () => {
  api();
  render(<TestApp path="/reports" />);
  const table = await screen.findByRole("table", { name: "By category" });

  const rows = within(table)
    .getAllByRole("row")
    .map((r) => plain(r.textContent));
  expect(rows).toContain("Salaries€30,000€2,500100%€29,000+3%");
  expect(rows).toContain("Total income€30,000€2,500100%€29,000+3%");
  expect(rows).toContain("Housing€12,000€1,00057%€10,000+20%");
  expect(rows).toContain("Groceries€9,000€75043%€10,000-10%");
  expect(rows).toContain("Total spending€21,000€1,750100%€20,000+5%");
  expect(rows).toContain("Savings€200€17100%€2000%");
});

test("the money flows mark the spending over its targets, in colour and in words", async () => {
  api();
  render(<TestApp path="/reports" />);
  const flows = await screen.findByRole("region", { name: "Money flows" });
  const legend = within(flows).getByRole("list", { name: "Colours" });
  expect(legend).toHaveTextContent("Spending over its targets");
  expect(legend).toHaveTextContent("Spending within its targets, or without one");
  const table = within(flows).getByRole("table", { name: "Money flows" });
  const rows = within(table)
    .getAllByRole("row")
    .map((r) => plain(r.textContent));
  expect(rows).toContain("OutHousing€12,00040%over its targets");
  expect(rows).toContain("OutGroceries€9,00030%within its targets, or without one");
  expect(rows).toContain("InSalaries€30,000100%");
  expect(rows).toContain("OutUnallocated€8,80029%");
});

test("a period without lines says so", async () => {
  api(() => ({ ...report, rows: [], flows: [] }));
  render(<TestApp path="/reports" />);
  expect(await screen.findByText("No lines in this period.")).toBeInTheDocument();
});

test("in French, the reports speak French", async () => {
  fakeApi({
    "GET /api/auth/me": () => Response.json({ ...owner, language: "fr" }),
    "GET /api/spending/report": () => Response.json(report),
    "GET /api/spending/report/insights": () => Response.json(insights),
    "GET /api/spending/report/pace": () => Response.json(pace),
  });
  render(<TestApp path="/reports" language="fr" />);
  expect(await screen.findByRole("heading", { name: "Rapports" })).toBeInTheDocument();
  expect(await screen.findByRole("region", { name: "Chiffres clés" })).toHaveTextContent(
    "Non dépensé",
  );
});

test("a running period says it is shown so far", async () => {
  api(() => ({ ...report, end: "2026-10", to_date: true, months: 10, previous_end: "2025-10" }));
  render(<TestApp path="/reports" />);
  expect(
    await screen.findByText(/Jan 2026 – Oct 2026 so far · Compared with Jan 2025 – Oct 2025/),
  ).toBeInTheDocument();
});

test("the statistics are asked for the same months as the report, running or not", async () => {
  // Cut to the current month, they would be compared with other months than the report.
  const running = { ...report, end: "2026-10", to_date: true, months: 10 };
  const askedInsights: URL[] = [];
  api(() => running, insights, askedInsights);
  render(<TestApp path="/reports" />);
  await screen.findByText(/so far/);
  await vi.waitFor(() => expect(askedInsights.length).toBe(1));
  expect(askedInsights[0]?.searchParams.get("start")).toBe("2026-01");
  expect(askedInsights[0]?.searchParams.get("end")).toBe("2026-12");
});

test("a link can open the report of given months", async () => {
  const asked = api();
  render(<TestApp path="/reports?start=2026-03&end=2026-03" />);
  await screen.findByRole("region", { name: "Key figures" });
  expect(asked[0]?.searchParams.get("start")).toBe("2026-03");
  expect(asked[0]?.searchParams.get("end")).toBe("2026-03");
  expect(screen.getByLabelText("Period")).toHaveValue("custom");
});

test("the reports tab goes back to this year after a link to one month", async () => {
  const asked = api();
  render(<TestApp path="/reports?start=2026-03&end=2026-03" />);
  await screen.findByRole("region", { name: "Key figures" });
  await userEvent.setup().click(screen.getByRole("link", { name: "Reports" }));

  await vi.waitFor(() => expect(screen.getByLabelText("Period")).toHaveValue("thisYear"));
  expect(asked.at(-1)?.searchParams.get("start")).toBe("2026-01");
});

test("a link with an impossible month opens this year instead", async () => {
  const asked = api();
  render(<TestApp path="/reports?start=2026-13&end=2026-13" />);
  await screen.findByRole("region", { name: "Key figures" });
  expect(screen.getByLabelText("Period")).toHaveValue("thisYear");
  expect(asked[0]?.searchParams.get("start")).toBe("2026-01");
});

test("a report starting at the first month says so, and compares nothing before it", async () => {
  api(() => ({
    ...report,
    start: "2026-10",
    first_month: "2026-10",
    compared: false,
    changes: { income: null, spent: null, saved: null, rest: null },
  }));
  render(<TestApp path="/reports" />);
  expect(
    await screen.findByText(/Oct 2026 is the first month with a line: earlier months are left out/),
  ).toBeInTheDocument();
  // Its last month is still compared with the one before: "nothing is compared" would be wrong.
  expect(screen.queryByText(/nothing is compared/)).not.toBeInTheDocument();
});

test("a shortfall comes in as a deficit, savings taken back as such, and the rest goes negative", async () => {
  api(() => ({
    ...report,
    totals: figures("1000.00", "1500.00", "-200.00", "-300.00"),
    flows: [
      {
        kind: "income",
        side: "in",
        amount: "1000.00",
        category_id: "c-salaries",
        name: "Salaries",
        over: false,
      },
      {
        kind: "from_savings",
        side: "in",
        amount: "200.00",
        category_id: null,
        name: null,
        over: false,
      },
      {
        kind: "spending",
        side: "out",
        amount: "1500.00",
        category_id: "c-housing",
        name: "Housing",
        over: false,
      },
      { kind: "deficit", side: "in", amount: "300.00", category_id: null, name: null, over: false },
    ],
  }));
  render(<TestApp path="/reports" />);

  const summary = await screen.findByRole("region", { name: "Key figures" });
  expect(plain(summary.textContent)).toContain(
    "The period's own result-€300You spent more than you received.",
  );
  const flows = screen.getByRole("region", { name: "Money flows" });
  const rows = within(within(flows).getByRole("table", { name: "Money flows" }))
    .getAllByRole("row")
    .map((r) => plain(r.textContent));
  expect(rows).toContain("InTaken from savings€20013%");
  expect(rows).toContain("InDeficit€30020%");
  expect(rows).toContain("OutHousing€1,500100%within its targets, or without one");
  expect(within(flows).getByRole("list", { name: "Colours" })).toHaveTextContent("Deficit");
});

test("a rest carried from the month before comes in, a carried deficit is named as such", async () => {
  const flow = (kind: string, side: string, amount: string, name: string | null = null) => ({
    kind,
    side,
    amount,
    category_id: name && `c-${name}`,
    name,
    over: false,
  });
  api(() => ({
    ...report,
    flows: [
      flow("income", "in", "1000.00", "Salaries"),
      flow("spending", "out", "1200.00", "Housing"),
      flow("carried_in", "in", "300.00"),
      flow("carried_out", "in", "50.00"),
      flow("unallocated", "out", "150.00"),
    ],
  }));
  render(<TestApp path="/reports" />);

  const table = await screen.findByRole("table", { name: "Money flows" });
  const rows = within(table)
    .getAllByRole("row")
    .map((r) => plain(r.textContent));
  expect(rows).toContain("InCarried from the month before€30022%");
  expect(rows).toContain("InDeficit carried to the next month€504%");
});

test("a period not compared leaves the period before blank in the table", async () => {
  api(() => ({
    ...report,
    start: "2026-06",
    first_month: "2026-01",
    compared: false,
    changes: { income: null, spent: null, saved: null, rest: null },
    rows: report.rows.map((r) => ({ ...r, previous: "0.00", change: null })),
  }));
  render(<TestApp path="/reports" />);

  expect(
    await screen.findByText(/The period before starts before Jan 2026, the first month/),
  ).toBeInTheDocument();
  const table = screen.getByRole("table", { name: "By category" });
  const housing = within(table)
    .getAllByRole("row")
    .map((r) => plain(r.textContent))
    .find((text) => text?.startsWith("Housing"));
  expect(housing).toBe("Housing€12,000€1,00057%");
});

test("a custom period that has not started is not asked for", async () => {
  const asked = api();
  render(<TestApp path="/reports" />);
  const user = userEvent.setup();
  await screen.findByRole("region", { name: "Key figures" });
  await user.selectOptions(screen.getByLabelText("Period"), "custom");
  const count = asked.length;
  fireEvent.change(screen.getByLabelText("First month"), { target: { value: "2027-03" } });
  fireEvent.change(screen.getByLabelText("Last month"), { target: { value: "2027-04" } });

  expect(screen.getByRole("alert")).toHaveTextContent(/choose a first month that has started/);
  expect(asked.length).toBe(count);
});

const twoMonths = (names: string[]) => ({
  ...report,
  months: 2,
  rows: names.map((name, i) =>
    row("spending", `c${i}`, name, { amount: String(700 - i * 100), share: "0.1000" }),
  ),
  monthly: ["2026-01", "2026-02"].map((month) => ({
    month,
    income: "3000.00",
    spent: "250.00",
    saved: "0.00",
    rest: "2750.00",
    carried_in: "0.00",
    carried_out: "0.00",
    by_category: names.map((name, i) => ({
      category_id: `c${i}`,
      name,
      spent: String(70 - i * 10),
    })),
  })),
});
const monthsTable = async () => {
  const chart = await screen.findByRole("region", { name: "Month by month" });
  return within(within(chart).getByRole("table"))
    .getAllByRole("row")
    .map((r) => plain(r.textContent));
};

test("the monthly chart gives the total first, then the four largest categories ever and the others", async () => {
  // The ranking is the whole history's, not the period's.
  api(() => twoMonths(["Housing", "Groceries", "Transport", "Children", "Health"]), {
    ...insights,
    ranking: ["c4", "c0", "c1", "c2", "c3"],
  });
  render(<TestApp path="/reports" />);
  const [head, january] = await monthsTable();
  expect(head).toBe("MonthTotal spendingHealthHousingGroceriesTransportOthers (1)IncomeSavedRest");
  expect(january).toBe("Jan 2026€250€30€70€60€50€40€3,000€0+€2,750");
});

test("choosing a category focuses the page on it, until cleared", async () => {
  api(() => twoMonths(["Housing", "Groceries"]), { ...insights, ranking: ["c0", "c1"] });
  render(<TestApp path="/reports" />);
  const user = userEvent.setup();
  const where = await screen.findByRole("region", { name: "Where the money goes" });
  await user.click(within(where).getByRole("button", { name: /^Groceries/ }));

  expect(within(where).getByRole("button", { name: /^Groceries/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect((await monthsTable())[0]).toBe(
    "MonthTotal spendingGroceriesEverything elseIncomeSavedRest",
  );
  expect(screen.getByRole("heading", { name: "The pace of the month · Groceries" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Show every category" }));
  expect((await monthsTable())[0]).toContain("Housing");
});

test("a month living on the rest it received says what covered it", async () => {
  const month = (carried: string, rest: string) => ({
    ...report,
    months: 1,
    totals: { ...figures("1000.00", "1126.00", "0.00", rest), carried_in: carried },
    monthly: [{ ...report.monthly[0], carried_in: carried }],
  });
  api(() => month("200.00", "74.00"));
  const { unmount } = render(<TestApp path="/reports" />);
  const covered = await screen.findByRole("region", { name: "Key figures" });
  expect(plain(covered.textContent)).toContain(
    "The month's own result-€126Covered by the €200 carried from the month before. Rest, carries included: +€74.",
  );
  await vi.waitFor(() => expect(plain(covered.textContent)).toContain("A usual month: €1,700"));
  unmount();

  api(() => month("100.00", "-26.00"));
  render(<TestApp path="/reports" />);
  const short = await screen.findByRole("region", { name: "Key figures" });
  expect(plain(short.textContent)).toContain("€100 covered by the month before's rest, €26 short.");
});

test("months in a row below zero before any carry are said", async () => {
  api(() => report, { ...insights, below_zero: 3 });
  render(<TestApp path="/reports" />);
  expect(await screen.findByRole("note")).toHaveTextContent("3 complete months in a row");
});

test("a change is split into more often and dearer, which add up to it", async () => {
  api();
  render(<TestApp path="/reports" />);
  const card = await screen.findByRole("region", { name: "What changed, and why" });
  expect(plain(card.textContent)).toContain("+€90 against Sept 2026, both up to day 14");
  expect(plain(card.textContent)).toContain("4 → 6 purchases: +€65 · €30 → €35 on average: +€25");
  expect(card).toHaveTextContent("Too few purchases to judge");
});

test("a rise and a fall start from zero, each on its side", () => {
  const spans = segments({ often: "-90.00", dearer: "150.00", fixed: "-10.00" });
  expect(spans.map((s) => [s.key, s.from, s.to])).toEqual([
    ["often", -90, 0],
    ["dearer", 0, 150],
    ["fixed", -100, -90],
  ]);
});

test("a change that comes mostly from fixed expenses is not put down to chance", () => {
  const change = insights.comparison.changes[0] as SpendingChangeOut;
  expect(verdict({ ...change, verdict: "chance", fixed: "-300.00" })).toBe("fixed");
  expect(verdict({ ...change, verdict: "chance", fixed: "10.00" })).toBe("chance");
});

test("without anything to compare, the page says why", async () => {
  api(() => report, { ...insights, comparison: null, swing: null, dots: [] });
  render(<TestApp path="/reports" />);
  expect(await screen.findByText(/Nothing to compare yet/)).toBeInTheDocument();
  expect(screen.getByText("Available from 3 complete months.")).toBeInTheDocument();
  expect(screen.getByText("No variable purchase over this period.")).toBeInTheDocument();
});

test("the pace is read against the month before", async () => {
  api();
  render(<TestApp path="/reports" />);
  expect(await screen.findByText("€40 on day 3 of Oct 2026")).toBeInTheDocument();
  expect(screen.getByText(/€15 more than the month before at that point/)).toBeInTheDocument();
});

test("the room to choose and the unusual purchases are in words too", async () => {
  api();
  render(<TestApp path="/reports" />);
  const room = await screen.findByRole("region", { name: "Your room to choose" });
  expect(plain(room.textContent)).toContain(
    "Of the €30,000 available, €3,000 went to optional spending (10%)",
  );
  const list = screen.getByRole("list", { name: "Unusual purchases" });
  expect(plain(list.textContent)).toBe(
    "Feast €265 · 5 Oct 2026 · Groceries · 4.4 times the median (€60)",
  );
});

test("the method explains a change with two worked examples", async () => {
  api();
  render(<TestApp path="/reports" />);
  const first = await screen.findByRole("region", { name: /Example 1/ });
  expect(plain(first.textContent)).toContain("Number of outings: +2 × €32.50 = +€65");
  expect(plain(first.textContent)).toContain("Price of each: +€5 × 5 outings = +€25");
  expect(plain(first.textContent)).toContain("+€65 and +€25 make +€90");
  const second = screen.getByRole("region", { name: /Example 2/ });
  expect(plain(second.textContent)).toContain("Number of outings: -2 × €45 = -€90");
  expect(plain(second.textContent)).toContain("Price of each: +€30 × 5 outings = +€150");
  expect(plain(second.textContent)).toContain("-€90 and +€150 make +€60");
});

test("the page still shows its figures when the statistics fail", async () => {
  fakeApi({
    "GET /api/auth/me": () => Response.json(owner),
    "GET /api/spending/report": () => Response.json(report),
  });
  render(<TestApp path="/reports" />);
  expect(await screen.findByRole("region", { name: "Where the money goes" })).toBeInTheDocument();
  expect(screen.getByText("Could not load the statistics.")).toBeInTheDocument();
});

test("the headline counts the fewest categories that make most of the spending", () => {
  expect(mostOf([50, 30, 10, 10])).toEqual({ count: 2, share: 0.8 });
  expect(mostOf([])).toEqual({ count: 0, share: 0 });
});

test("the log axis holds every amount between round steps", () => {
  expect(logTicks([12, 260])).toEqual([10, 20, 50, 100, 200, 500]);
  expect(logTicks([50])).toEqual([50, 100]);
});
