import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import type { SpendingMatrixOut, SpendingYearOut } from "../api/generated";
import { monthLabel, shiftMonth, thisMonth } from "../lib/months";
import { fakeApi, owner } from "../test/fakeApi";
import { TestApp } from "../test/TestApp";
import { groceries, salaries, savingsCategory, spendingCategories } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

const current = thisMonth();
const cell = (
  spent: string,
  target: string | null,
  status: string,
  gap = null as string | null,
) => ({
  month: current,
  spent,
  target,
  gap,
  gap_ratio: gap === null ? null : "0.2000",
  status,
});
const average = (amount: string, status = "none", gap = null as string | null) => ({
  amount,
  gap,
  gap_ratio: gap === null ? null : "0.3000",
  status,
});
const matrix = {
  months: [current],
  average_months: ["2026-01", "2026-02", "2026-03"],
  rows: [
    {
      category_id: groceries.id,
      name: "Groceries",
      target: "50.00",
      average: average("65.00", "far_over", "15.00"),
      cells: [cell("60.00", "50.00", "over", "10.00")],
    },
  ],
  total: {
    category_id: null,
    name: "Total",
    target: "50.00",
    average: average("65.00", "far_over", "15.00"),
    cells: [cell("60.00", "50.00", "over")],
  },
  savings: [
    {
      category_id: savingsCategory.id,
      name: "Savings",
      target: null,
      average: average("210.00"),
      cells: [cell("200.00", null, "none")],
    },
  ],
  savings_total: {
    category_id: null,
    name: "Total",
    target: null,
    average: average("210.00"),
    cells: [cell("200.00", null, "none")],
  },
  income: [
    {
      category_id: salaries.id,
      name: "Salaries",
      target: null,
      average: average("3100.00"),
      cells: [cell("3000.00", null, "none")],
    },
  ],
  income_total: {
    category_id: null,
    name: "Total",
    target: null,
    average: average("3100.00"),
    cells: [cell("3000.00", null, "none")],
  },
  figures: [
    {
      income: "3000.00",
      spent: "60.00",
      saved: "200.00",
      rest: "2740.00",
      carried_in: "0.00",
      carried_out: "0.00",
      savings_rate: "0.98",
    },
  ],
  figures_average: {
    income: "3100.00",
    spent: "65.00",
    saved: "210.00",
    rest: "2825.00",
    carried_in: "0.00",
    carried_out: "0.00",
    savings_rate: "0.98",
  },
} as SpendingMatrixOut;

const year = {
  year: 2026,
  months: ["2026-01", "2026-02"],
  expenses: [
    {
      category_id: groceries.id,
      name: "Groceries",
      target_to_date: "100.00",
      target_full: "600.00",
      spent_to_date: "90.00",
      gap: "-10.00",
      gap_ratio: "-0.1000",
      status: "under",
      above: 0,
      on: 1,
      below: 1,
    },
  ],
  savings: [],
  income: [
    {
      category_id: salaries.id,
      name: "Salaries",
      target_to_date: null,
      target_full: null,
      spent_to_date: "6000.00",
      gap: null,
      gap_ratio: null,
      status: "none",
      above: 0,
      on: 0,
      below: 0,
    },
  ],
  totals: {
    income: "6000.00",
    spent: "90.00",
    saved: "0.00",
    rest: "5910.00",
    carried_in: "0.00",
    carried_out: "0.00",
    savings_rate: "0.985",
  },
} as SpendingYearOut;

type Handler = (body: unknown, url: URL) => Response;

function api(extra: Record<string, Handler> = {}) {
  return fakeApi({
    "GET /api/auth/me": () => Response.json(owner),
    "GET /api/spending/categories": () => Response.json(spendingCategories),
    "GET /api/spending/matrix": () => Response.json(matrix),
    "GET /api/spending/year": () => Response.json(year),
    "GET /api/spending/targets": () =>
      Response.json([{ category_id: groceries.id, from_month: "2026-01", amount: "50.00" }]),
    ...extra,
  });
}

test("the matrix shows each category's month against its target, coloured and said in words", async () => {
  api();
  render(<TestApp path="/budget" />);

  const table = await screen.findByRole("table", { name: "Spending by category and month" });
  const row = within(table).getByRole("row", { name: /^Groceries/ });
  expect(within(row).getByRole("button", { name: "Target of Groceries" })).toHaveTextContent("€50");
  const link = within(row).getByRole("link", { name: /Groceries, .*: open its lines/ });
  expect(link).toHaveTextContent("€60");
  expect(link).toHaveTextContent("+€10 · +20%");
  expect(link).toHaveAccessibleName(/over target/);
  expect(link).toHaveAttribute("href", `/spending?month=${current}&category=${groceries.id}`);
  expect(within(table).getByRole("row", { name: /^Rest/ })).toHaveTextContent("+€2,740");
  // An income category takes a target too; without one it has no colour.
  const salary = within(table).getByRole("row", { name: /^Salaries/ });
  expect(salary).toHaveTextContent("€3,000");
  expect(within(salary).getByRole("button", { name: "Target of Salaries" })).toBeVisible();
  expect(within(table).getByRole("row", { name: /^Total received/ })).toHaveTextContent("€3,000");
  // The table opens on the current month, marked.
  expect(within(table).getByRole("columnheader", { name: monthLabel(current) })).toHaveAttribute(
    "aria-current",
    "date",
  );
  expect(table.querySelectorAll("[aria-current]")).toHaveLength(1);
});

test.each([
  ["en", "well over target", "well behind objective"],
  ["fr", "très au-dessus de la cible", "très en retard sur la cible"],
] as const)(
  "a month far on the wrong side of its target is critical (%s)",
  async (language, over, behind) => {
    api({
      "GET /api/auth/me": () => Response.json({ ...owner, language }),
      "GET /api/spending/matrix": () =>
        Response.json({
          ...matrix,
          rows: [{ ...matrix.rows[0], cells: [cell("90.00", "50.00", "far_over", "40.00")] }],
          income: [
            { ...matrix.income[0], cells: [cell("10.00", "50.00", "far_behind", "-40.00")] },
          ],
        }),
    });
    render(<TestApp path="/budget" language={language} />);

    for (const words of [over, behind]) {
      const link = await screen.findByRole("link", { name: new RegExp(words) });
      expect(link.closest("td")).toHaveClass("bg-budget-critical-bg");
    }
  },
);

test("the year's monthly average stands next to the target, judged against it", async () => {
  api();
  render(<TestApp path="/budget" />);

  const table = await screen.findByRole("table", { name: "Spending by category and month" });
  const head = within(table).getByRole("columnheader", { name: /Avg 2026/ });
  expect(head).toHaveAttribute("title", "Average per month, Jan 2026 to Mar 2026");
  const row = within(table).getByRole("row", { name: /^Groceries/ });
  const averageCell = within(row).getAllByRole("cell")[1];
  expect(averageCell).toHaveTextContent("€65+€15 · +30%well over target");
  expect(averageCell).toHaveClass("bg-budget-critical-bg");
  const salary = within(table).getByRole("row", { name: /^Salaries/ });
  expect(within(salary).getAllByRole("cell")[1]).toHaveTextContent(/^€3,100$/);
  expect(within(table).getByRole("row", { name: /^Rest/ })).toHaveTextContent("+€2,825");
});

test("without a completed month this year the average is empty", async () => {
  const bare = (r: SpendingMatrixOut["total"]) => ({ ...r, average: null });
  api({
    "GET /api/spending/matrix": () =>
      Response.json({
        ...matrix,
        average_months: [],
        rows: matrix.rows.map(bare),
        total: bare(matrix.total),
        savings: matrix.savings.map(bare),
        savings_total: bare(matrix.savings_total),
        income: matrix.income.map(bare),
        income_total: bare(matrix.income_total),
        figures_average: null,
      }),
  });
  render(<TestApp path="/budget" />);

  const row = await screen.findByRole("row", { name: /^Groceries/ });
  expect(within(row).getAllByRole("cell")[1]).toBeEmptyDOMElement();
  expect(screen.getByText(/No completed month this year yet/)).toBeVisible();
});

test.each([
  ["en", "well under target", "well ahead of objective"],
  ["fr", "très en dessous de la cible", "très en avance sur la cible"],
] as const)(
  "a month far on the right side of its target stands out (%s)",
  async (language, under, ahead) => {
    api({
      "GET /api/auth/me": () => Response.json({ ...owner, language }),
      "GET /api/spending/matrix": () =>
        Response.json({
          ...matrix,
          rows: [{ ...matrix.rows[0], cells: [cell("90.00", "500.00", "far_under", "-410.00")] }],
          income: [{ ...matrix.income[0], cells: [cell("90.00", "50.00", "far_ahead", "40.00")] }],
        }),
    });
    render(<TestApp path="/budget" language={language} />);

    for (const words of [under, ahead]) {
      const link = await screen.findByRole("link", { name: new RegExp(words) });
      expect(link.closest("td")).toHaveClass("bg-budget-best-bg");
    }
  },
);

test("the period defaults to the last 3 months and offers the last month alone", async () => {
  const asked: string[] = [];
  api({
    "GET /api/spending/matrix": (_body, url) => {
      asked.push(`${url.searchParams.get("first")}..${url.searchParams.get("last")}`);
      return Response.json(matrix);
    },
  });
  render(<TestApp path="/budget" />);

  const period = await screen.findByRole("combobox", { name: "Period" });
  expect(period).toHaveDisplayValue("Last 3 months");
  await screen.findByRole("table", { name: "Spending by category and month" });
  expect(asked.at(-1)).toBe(`${shiftMonth(current, -2)}..${current}`);

  await userEvent.setup().selectOptions(period, "Last month");
  await vi.waitFor(() => expect(asked.at(-1)).toBe(`${current}..${current}`));
});

test("a month judged against another target than today's says which one", async () => {
  const groceriesRow = matrix.rows[0];
  api({
    "GET /api/spending/matrix": () =>
      Response.json({
        ...matrix,
        rows: [{ ...groceriesRow, cells: [cell("103.00", "110.00", "under", "-7.00")] }],
      }),
  });
  render(<TestApp path="/budget" />);

  const table = await screen.findByRole("table", { name: "Spending by category and month" });
  const link = within(table).getByRole("link", { name: /Groceries, .*: open its lines/ });
  expect(link).toHaveTextContent("target €110");
  expect(link).toHaveAccessibleName(/target €110/);
});

test("a target is set from a month on", async () => {
  const calls = api({
    [`PUT /api/spending/targets/${groceries.id}/${current}`]: (body) =>
      Response.json({ category_id: groceries.id, from_month: current, ...(body as object) }),
  });
  render(<TestApp path="/budget" />);

  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Target of Groceries" }));
  const form = screen.getByRole("form", { name: "Monthly target of Groceries" });
  const amount = within(form).getByLabelText("Amount per month");
  expect(amount).toHaveValue("50");
  await user.clear(amount);
  await user.type(amount, "65,50");
  await user.click(within(form).getByRole("button", { name: "Save" }));

  await vi.waitFor(() =>
    expect(
      calls.find((c) => c.route === `PUT /api/spending/targets/${groceries.id}/${current}`)?.body,
    ).toEqual({ amount: "65.50" }),
  );
  expect(await screen.findByText("Target saved.")).toBeVisible();
});

test("an income target is a minimum: green above it, set like the others", async () => {
  const calls = api({
    "GET /api/spending/matrix": () =>
      Response.json({
        ...matrix,
        income: [
          {
            ...matrix.income[0],
            target: "2500.00",
            cells: [cell("3000.00", "2500.00", "ahead", "500.00")],
          },
        ],
      }),
    [`PUT /api/spending/targets/${salaries.id}/${current}`]: (body) =>
      Response.json({ category_id: salaries.id, from_month: current, ...(body as object) }),
  });
  render(<TestApp path="/budget" />);

  const link = await screen.findByRole("link", { name: /Salaries, .*: open its lines/ });
  expect(link).toHaveAccessibleName(/ahead of objective/);
  expect(link.closest("td")).toHaveClass("bg-budget-under-bg");

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Target of Salaries" }));
  const form = screen.getByRole("form", { name: "Monthly income target of Salaries" });
  const amount = within(form).getByLabelText("Amount per month");
  await user.clear(amount);
  await user.type(amount, "2800");
  await user.click(within(form).getByRole("button", { name: "Save" }));
  await vi.waitFor(() =>
    expect(
      calls.find((c) => c.route === `PUT /api/spending/targets/${salaries.id}/${current}`)?.body,
    ).toEqual({ amount: "2800.00" }),
  );
});

test("the year judges an income category against its target", async () => {
  api({
    "GET /api/spending/year": () =>
      Response.json({
        ...year,
        income: [
          {
            ...year.income[0],
            target_to_date: "5000.00",
            target_full: "30000.00",
            gap: "1000.00",
            gap_ratio: "0.2000",
            status: "ahead",
            above: 1,
          },
        ],
      }),
  });
  render(<TestApp path="/budget?view=year&year=2026" />);

  const row = await screen.findByRole("row", { name: /^Salaries/ });
  expect(row).toHaveTextContent("€5,000");
  expect(row).toHaveTextContent("+€1,000 · +20%");
  expect(row).toHaveTextContent("ahead of objective");
  expect(row).toHaveTextContent("1 · 0 · 0");
  expect(row).toHaveTextContent("€30,000");
  expect(screen.getByRole("columnheader", { name: "Received to date" })).toBeVisible();
});

test("a target set from a past month says which months take it", async () => {
  api();
  render(<TestApp path="/budget" />);

  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Target of Groceries" }));
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2025-03" } });
  expect(screen.getByText(/The months from Mar 2025 on take this amount/)).toBeVisible();
  expect(screen.getByText(/From Jan 2026: €50/)).toBeVisible();
});

test("the year adds up the targets to date and counts the months", async () => {
  api();
  render(<TestApp path="/budget?view=year&year=2026" />);

  const table = await screen.findByRole("table", { name: "Spending of 2026 by category" });
  const row = within(table).getByRole("row", { name: /^Groceries/ });
  expect(row).toHaveTextContent("€100");
  expect(row).toHaveTextContent("€90");
  expect(row).toHaveTextContent("-€10 · -10%");
  expect(row).toHaveTextContent("under target");
  expect(row).toHaveTextContent("0 · 1 · 1");
  expect(row).toHaveTextContent("€600");
  expect(within(table).getByRole("row", { name: /^Salaries/ })).toHaveTextContent("€6,000");
  expect(screen.getByRole("region", { name: "The year so far" })).toHaveTextContent("€5,910");
  expect(screen.getByRole("link", { name: "The year" })).toHaveAttribute("aria-current", "page");
});

test("the budget reads in French", async () => {
  fakeApi({
    "GET /api/auth/me": () => Response.json({ ...owner, language: "fr" }),
    "GET /api/spending/categories": () => Response.json(spendingCategories),
    "GET /api/spending/matrix": () => Response.json(matrix),
  });
  render(<TestApp path="/budget" language="fr" />);

  const table = await screen.findByRole("table", { name: "Dépenses par catégorie et par mois" });
  expect(within(table).getByRole("button", { name: "Cible de Groceries" })).toHaveTextContent(
    /50\s€/,
  );
  expect(within(table).getByRole("link", { name: /au-dessus de la cible/ })).toBeInTheDocument();
});

test("a target is ended from a month, and a change can be removed", async () => {
  const calls = api({
    [`PUT /api/spending/targets/${groceries.id}/${current}`]: (body) =>
      Response.json({ category_id: groceries.id, from_month: current, ...(body as object) }),
    [`DELETE /api/spending/targets/${groceries.id}/2026-01`]: () =>
      new Response(null, { status: 204 }),
  });
  render(<TestApp path="/budget" />);

  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Target of Groceries" }));
  await user.click(screen.getByRole("button", { name: "No target from this month" }));
  await vi.waitFor(() =>
    expect(
      calls.find((c) => c.route === `PUT /api/spending/targets/${groceries.id}/${current}`)?.body,
    ).toEqual({ amount: null }),
  );

  await user.click(await screen.findByRole("button", { name: "Target of Groceries" }));
  await user.click(await screen.findByRole("button", { name: "Remove the change of Jan 2026" }));
  expect(await screen.findByText("Change removed.")).toBeVisible();
  expect(screen.queryByRole("form", { name: "Monthly target of Groceries" })).toBeNull();
});

test("a past year is shown whole, without the running month's note", async () => {
  api();
  render(<TestApp path="/budget?view=year&year=2015" />);

  await screen.findByRole("table", { name: "Spending of 2015 by category" });
  expect(screen.getByLabelText("Year")).toHaveValue("2015");
  expect(screen.queryByText(/a running month leans under/)).toBeNull();
});
