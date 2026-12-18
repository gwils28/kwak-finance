import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { GoalAnalysisOut, GoalDetailOut, GoalOut, GoalsOut } from "../api/generated";
import { translateApiMessage } from "../auth/errors";
import { setCurrentLanguage } from "../lib/locale";
import { fakeApi, owner } from "../test/fakeApi";
import { TestApp } from "../test/TestApp";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 9, 20));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const plain = (text: string | null | undefined) => text?.replace(/[\u00a0\u202f]/g, " ");

const goal = (fields: Partial<GoalOut>): GoalOut => ({
  id: "g-japan",
  name: "Voyage au Japon",
  tier: "medium",
  target: "6000.00",
  start: "2026-03",
  deadline: "2027-08",
  owner_id: owner.id,
  owner_name: "Wilson",
  visibility: "shared",
  closed_from: null,
  closed_as: null,
  fundings: [
    {
      line_id: "l-ldds",
      line_name: "LDDS",
      share: 75,
      opening: "0.00",
      held: "3100.00",
      adjustments: [],
    },
  ],
  value: "3100.00",
  progress: "0.5167",
  remaining: "2900.00",
  expected: "2941.18",
  months_left: 10,
  required: "290.00",
  actual: "333.33",
  estimated: "2027-07",
  never: false,
  months_early: 1,
  extra: null,
  status: "ahead",
  effort: "290.00",
  precaution: false,
  fill_first: true,
  permanent: false,
  pleasure: false,
  pro_type: null,
  cost: null,
  aids: [],
  renew_years: null,
  renewal_monthly: null,
  ...fields,
});

const precaution = goal({
  id: "g-prec",
  name: "Épargne de précaution",
  tier: "precaution",
  precaution: true,
  permanent: true,
  target: "14700.00",
  start: "2026-01",
  deadline: null,
  fundings: [
    {
      line_id: "l-livret",
      line_name: "Livret A",
      share: 100,
      opening: "9800.00",
      held: "12400.00",
      adjustments: [],
    },
  ],
  value: "12400.00",
  progress: "0.8435",
  remaining: "2300.00",
  expected: null,
  months_left: null,
  required: null,
  actual: "200.00",
  estimated: "2027-10",
  months_early: null,
  status: "fill_first",
  effort: "945.00",
});

const summer = goal({
  id: "g-summer",
  name: "Vacances été 2027",
  target: "2500.00",
  start: "2026-05",
  deadline: "2027-06",
  value: "900.00",
  progress: "0.36",
  remaining: "1600.00",
  expected: "1146.15",
  months_left: 8,
  required: "200.00",
  actual: "120.00",
  estimated: "2027-12",
  months_early: -6,
  extra: "80.00",
  status: "behind",
  effort: "115.00",
  fundings: [
    {
      line_id: "l-ldds",
      line_name: "LDDS",
      share: 25,
      opening: "300.00",
      held: "900.00",
      adjustments: [{ month: "2026-09", amount: "800.00" }],
    },
  ],
});

const goals: GoalsOut = {
  month: "2026-10",
  pyramid: [
    {
      tier: "precaution",
      value: "12400.00",
      target: "14700.00",
      progress: "0.8435",
      professional: null,
    },
    { tier: "short", value: "0.00", target: "0.00", progress: null, professional: null },
    { tier: "medium", value: "4000.00", target: "8500.00", progress: "0.4706", professional: null },
    { tier: "long", value: "0.00", target: "0.00", progress: null, professional: null },
    { tier: "pleasure", value: "0.00", target: "0.00", progress: null, professional: null },
  ],
  capstone: {
    month: "2026-09",
    precaution: "0.8435",
    ahead: 1,
    counted: 1,
    needed: 1,
    unlocked: false,
  },
  plan: {
    capacity: "1350.00",
    capacity_set: false,
    precaution_share: "0.70",
    unallocated: "0.00",
    months_to_fill: 3,
    shortfall: "85.00",
  },
  goals: [precaution, goal({}), summer],
  closed: [
    goal({
      id: "g-car",
      name: "Voiture",
      closed_from: "2026-09",
      closed_as: "archived",
      value: "8000.00",
      effort: null,
    }),
  ],
};

const detail: GoalDetailOut = {
  goal: summer,
  months: [
    { month: "2026-05", value: "300.00", gained: null, expected: "300.00", gap: "0.00" },
    { month: "2026-09", value: "800.00", gained: "110.00", expected: "976.92", gap: "-176.92" },
    { month: "2026-10", value: "900.00", gained: "100.00", expected: "1146.15", gap: "-246.15" },
  ],
};

const rum = goal({
  id: "g-rum",
  name: "Rhum hors d'âge",
  tier: "pleasure",
  pleasure: true,
  target: "180.00",
  start: "2026-09",
  deadline: null,
  value: "60.00",
  progress: "0.3333",
  remaining: "120.00",
  expected: null,
  months_left: null,
  required: null,
  actual: "60.00",
  estimated: "2026-12",
  months_early: null,
  status: "locked",
  effort: null,
});

const withRum: GoalsOut = {
  ...goals,
  pyramid: goals.pyramid.map((p) =>
    p.tier === "pleasure" ? { ...p, value: "60.00", target: "180.00", progress: "0.3333" } : p,
  ),
  capstone: { ...goals.capstone, ahead: 2, counted: 4, needed: 3 },
  goals: [...goals.goals, rum],
};

const noPoints: GoalAnalysisOut = {
  month: "2026-10",
  chances: [],
  precaution_months: null,
  reference: "2026-10",
  capacity: "0.00",
  capacity_set: false,
  capacity_months: 6,
  inflation: "0.0200",
  risk: [],
  forward: { reference: "2026-10", months: [], bands: [], totals: [], over: 0, peak: "0.00" },
  timeline: [],
  statuses: [],
  sankey: {
    month: "2026-10",
    all_assets: false,
    categories: [],
    lines: [],
    flows: [],
    elsewhere: [],
  },
  points: { shown: [], more: [] },
};

function api(me: object = owner, data: GoalsOut = goals, analysis = noPoints) {
  return fakeApi({
    "GET /api/auth/me": () => Response.json(me),
    "GET /api/goals": () => Response.json(data),
    "GET /api/goals/analysis": () => Response.json(analysis),
    "GET /api/goals/g-summer": () => Response.json(detail),
    "GET /api/goals/lines": () =>
      Response.json([
        {
          line_id: "l-livret",
          line_name: "Livret A",
          worth: "5000.00",
          set_aside: "0.00",
          free: "5000.00",
        },
      ]),
    "DELETE /api/goals/g-summer": () => new Response(null, { status: 204 }),
    "PUT /api/goals/g-summer/envelopes/l-ldds/2026-10": () => Response.json(detail),
    "DELETE /api/goals/g-summer/envelopes/l-ldds/2026-09": () =>
      new Response(null, { status: 204 }),
    "PATCH /api/goals/g-japan": () => Response.json(goal({})),
    "POST /api/goals": () => Response.json(goal({ id: "g-new" }), { status: 201 }),
    "GET /api/goals/precaution-proposal": (_, url) =>
      Response.json({
        months: Number(url.searchParams.get("months")),
        monthly_base: "1350.00",
        monthly_fixed: "950.00",
        monthly_variable: "400.00",
        history_months: 12,
        amount: String(1350 * Number(url.searchParams.get("months"))),
        categories: [{ name: "Groceries", monthly: "400.00" }],
        items: [
          { label: "Assurance", frequency: "yearly", amount: "600.00", monthly: "50.00" },
          { label: "Loyer", frequency: "monthly", amount: "900.00", monthly: "900.00" },
        ],
      }),
    "GET /api/wealth/lines": () =>
      Response.json(
        [
          { id: "l-livret", category_id: "c-sav", name: "Livret A", owner_id: owner.id },
          { id: "l-loan", category_id: "c-debt", name: "Prêt", owner_id: owner.id },
        ].map((l) => ({ owner_name: "Wilson", visibility: "shared", closed_from: null, ...l })),
      ),
    "GET /api/wealth/categories": () =>
      Response.json([
        { id: "c-sav", name: "Savings", kind: "asset", colour: "savings", position: 0 },
        { id: "c-debt", name: "Debts", kind: "debt", colour: "debts", position: 1 },
      ]),
    "GET /api/household/settings": () =>
      Response.json({
        warn_at: "0.80",
        analysis_start: null,
        wealth_start: null,
        precaution_share: "0.70",
        goal_capacity: null,
      }),
    "PATCH /api/household/settings": (body) => Response.json(body),
  });
}

test("the goals page shows the pyramid, the month's effort and each goal by tier", async () => {
  api();
  render(<TestApp path="/goals" />);

  expect(await screen.findByRole("heading", { level: 1, name: "Goals" })).toBeInTheDocument();
  expect(plain((await screen.findByRole("status")).textContent)).toContain(
    "Your emergency fund is short of €2,300.",
  );
  expect(
    screen.getByRole("img", {
      name: "Emergency fund: 84%, €12,400 of €14,700, Long term: No goal, Medium term: 47%, €4,000 of €8,500, Short term: No goal, Pleasure: No goal",
    }),
  ).toBeInTheDocument();
  // one order everywhere, the pyramid's from its foundation: the emergency fund, the long term
  // at the base, the short term at the top, the capstone last
  const order = ["Emergency fund", "Long term", "Medium term", "Short term", "Pleasure"];
  const pyramid = screen.getByRole("region", { name: "The pyramid" });
  expect(
    within(pyramid)
      .getAllByRole("listitem")
      .map((li) => plain(li.textContent)?.split(" · ")[0]),
  ).toEqual(order);
  // each tier's progress sits next to it, its amounts on hover
  const titles = [...pyramid.querySelectorAll("svg title")].map((x) => plain(x.textContent));
  expect(titles).toContain("Medium term: €4,000 of €8,500");
  expect(
    screen
      .getAllByRole("heading", { level: 2 })
      .map((h) => h.textContent)
      .filter((name) => order.includes(name ?? "")),
  ).toEqual(["Emergency fund", "Medium term"]);

  const effort = screen.getByRole("table", { name: "Effort by goal" });
  const rows = within(effort)
    .getAllByRole("row")
    .slice(1)
    .map((r) => plain(r.textContent));
  expect(rows[0]).toBe("Épargne de précaution · filled in 3 months€2,300 missing€945");
  expect(rows[1]).toBe("Voyage au Japon€290 required€290");
  expect(plain(screen.getByRole("region", { name: "This month's effort" }).textContent)).toContain(
    "The other goals get €405 of the €490 they need: they fall €85 behind each month",
  );

  const japan = screen.getByRole("article", { name: "Voyage au Japon" });
  expect(within(japan).getByText("Ahead")).toBeInTheDocument();
  expect(plain(japan.textContent)).toContain("€3,100 of €6,000 (52%)");
  expect(plain(japan.textContent)).toContain("LDDS (€3,100)");
  expect(japan).toHaveTextContent("At this pace, reached 1 month before its deadline.");
  const late = screen.getByRole("article", { name: "Vacances été 2027" });
  expect(plain(late.textContent)).toContain(
    "At this pace, 6 months after its deadline: €80 more a month keeps the date.",
  );
  const fund = screen.getByRole("article", { name: "Épargne de précaution" });
  expect(within(fund).getByText("Fill first")).toBeInTheDocument();
  expect(fund).toHaveTextContent("Filled byJan 2027");

  // archived and abandoned goals stay hidden until asked for
  expect(screen.queryByRole("link", { name: "Voiture" })).toBeNull();
  await userEvent
    .setup()
    .click(screen.getByRole("button", { name: "Show archived and abandoned goals (1)" }));
  const closed = screen.getByRole("region", { name: "Archived and abandoned goals" });
  expect(within(closed).getByRole("link", { name: "Voiture" })).toBeInTheDocument();
  expect(closed).toHaveTextContent("Archived · tracked until Aug 2026");
});

test("the goals page opens on one sentence, the rest in the guide", async () => {
  api();
  render(<TestApp path="/goals" />);

  const intro = await screen.findByText(/^Amounts to gather by a date, in a pyramid/);
  expect(intro.textContent).toMatch(/^[^.]*\. Learn more$/);
  expect(within(intro).getByRole("link", { name: "Learn more" })).toHaveAttribute(
    "href",
    "/guide#goals",
  );
});

test("a card is edited, archived or cancelled in place", async () => {
  const calls = api();
  render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Archive Voyage au Japon" }));
  await vi.waitFor(() =>
    expect(calls.find((c) => c.route === "PATCH /api/goals/g-japan")?.body).toEqual({
      closed_from: "2026-11",
      closed_as: "archived",
    }),
  );
  // Abandoning is the quiet action, apart from editing and archiving.
  const abandon = screen.getByRole("button", { name: "Abandon the goal Voyage au Japon" });
  expect(abandon).toBeEnabled();
  expect(abandon).toHaveTextContent("Abandon the goal");
  expect(abandon).toHaveClass("ml-auto");
  // a permanent goal stays in view: it is never archived
  const fund = screen.getByRole("article", { name: "Épargne de précaution" });
  expect(fund).toHaveTextContent("Permanent");
  expect(within(fund).queryByRole("button", { name: /^Archive/ })).toBeNull();

  await user.click(screen.getByRole("button", { name: "Edit Voyage au Japon" }));
  const form = screen.getByRole("form", { name: "Edit the goal" });
  expect(within(form).getByLabelText("Name")).toHaveValue("Voyage au Japon");
  expect(form).toHaveTextContent("Short term, given by the deadline");
});

test("the goals page reads in French", async () => {
  api({ ...owner, language: "fr" });
  render(<TestApp path="/goals" language="fr" />);

  expect(await screen.findByRole("heading", { level: 1, name: "Objectifs" })).toBeInTheDocument();
  expect(plain((await screen.findByRole("status")).textContent)).toContain(
    "Il manque 2 300 € à votre épargne de précaution.",
  );
  expect(plain(screen.getByRole("region", { name: "La pyramide" }).textContent)).toContain(
    "Il manque encore : épargne de précaution à 84 %.",
  );
  const late = screen.getByRole("article", { name: "Vacances été 2027" });
  expect(within(late).getByText("En retard")).toBeInTheDocument();
  expect(plain(late.textContent)).toContain(
    "À ce rythme, 6 mois après l'échéance : 80 € de plus par mois tiennent la date.",
  );
  expect(plain(late.textContent)).toContain("déc. 2027");
});

test("a goal's page gives its estimates and its months, latest first, and deletes it", async () => {
  const calls = api();
  render(<TestApp path="/goals/g-summer" />);

  expect(
    await screen.findByRole("heading", { level: 1, name: "Vacances été 2027" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Behind")).toBeInTheDocument();
  expect(screen.getByRole("img", { name: "Trajectory of Vacances été 2027" })).toBeInTheDocument();
  const months = screen.getByRole("table", { name: "Month by month" });
  const rows = within(months)
    .getAllByRole("row")
    .slice(1)
    .map((r) => plain(r.textContent));
  expect(rows[0]).toBe("Oct 2026€900+€100€1,146-€246");
  expect(rows.at(-1)).toBe("May 2026€300—€300€0");

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Delete" }));
  await user.click(screen.getByRole("button", { name: "Yes, delete" }));
  expect(await screen.findByRole("heading", { level: 1, name: "Goals" })).toBeInTheDocument();
  expect(calls.some((c) => c.route === "DELETE /api/goals/g-summer")).toBe(true);
});

test("a new emergency fund takes the proposal and its wealth lines, never a debt", async () => {
  const calls = api();
  render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New goal" }));

  const form = screen.getByRole("form", { name: "New goal" });
  // the tier follows the deadline; the proposal and the optional deadline belong to the emergency fund
  expect(within(form).queryByLabelText("Months of essential spending")).toBeNull();
  expect(within(form).getByLabelText("Deadline")).toBeRequired();
  fireEvent.change(within(form).getByLabelText("Deadline"), { target: { value: "2032-01" } });
  expect(form).toHaveTextContent("Long term, given by the deadline");
  fireEvent.change(within(form).getByLabelText("Deadline"), { target: { value: "" } });
  await user.click(within(form).getByRole("checkbox", { name: "Permanent" }));
  expect(within(form).getByLabelText("Deadline")).not.toBeRequired();
  await user.click(within(form).getByRole("checkbox", { name: "Permanent" }));
  // One type per goal, chosen once: a dated project by default.
  const types = within(form).getByRole("radiogroup", { name: "Type of goal" });
  expect(
    within(types)
      .getAllByRole("radio")
      .map((r) => r.getAttribute("value")),
  ).toEqual(["precaution", "project", "pleasure", "professional"]);
  expect(within(types).getByRole("radio", { name: "Dated project" })).toBeChecked();
  // Who sees it says who owns it and who sees it, in plain words.
  expect(
    [...(within(form).getByLabelText("Visibility") as HTMLSelectElement).options].map(
      (o) => o.textContent,
    ),
  ).toEqual([
    "Mine, visible to the household",
    "Mine, visible to me only",
    "The household's, joint",
  ]);
  await user.click(within(form).getByRole("radio", { name: "Emergency fund" }));
  // the emergency fund is always permanent: no box to tick
  expect(within(form).queryByRole("checkbox", { name: "Permanent" })).toBeNull();
  expect(within(form).getByLabelText("Deadline")).not.toBeRequired();
  await user.type(within(form).getByLabelText("Name"), "Précaution");
  await user.selectOptions(within(form).getByLabelText("Months of essential spending"), "4");
  await user.click(
    within(form).getByRole("button", { name: "Propose from my essential spending" }),
  );
  expect(plain((await within(form).findByText(/of essential spending a month/)).textContent)).toBe(
    "4 × €1,350 of essential spending a month = €5,400",
  );
  await user.click(within(form).getByRole("button", { name: "Use this amount" }));
  expect(within(form).getByLabelText("Target")).toHaveValue("5400");
  // The detail gives both parts of the essential spending.
  expect(plain(form.textContent)).toContain("Mandatory fixed expenses: €950 a month");
  expect(plain(form.textContent)).toContain(
    "Essential categories, apart from their fixed expenses: €400 a month on average over 12 months",
  );
  expect(within(form).queryByText("Prêt")).toBeNull();
  await user.click(within(form).getByRole("checkbox", { name: /Livret A/ }));
  expect(plain(form.textContent)).toContain("€5,000 free");
  await user.type(within(form).getByLabelText("Opening amount on Livret A"), "1 000");
  await user.clear(within(form).getByLabelText("Share of the rises of Livret A (%)"));
  await user.type(within(form).getByLabelText("Share of the rises of Livret A (%)"), "80");
  await user.click(within(form).getByRole("button", { name: "Create the goal" }));

  await vi.waitFor(() => expect(calls.some((c) => c.route === "POST /api/goals")).toBe(true));
  expect(calls.find((c) => c.route === "POST /api/goals")?.body).toEqual({
    name: "Précaution",
    precaution: true,
    fill_first: true,
    permanent: true,
    target: "5400.00",
    pleasure: false,
    pro_type: null,
    deadline: null,
    start: "2026-10",
    visibility: "shared",
    fundings: [{ line_id: "l-livret", share: 80, opening: "1000.00" }],
  });
});

test("a survival kitty waits its turn: no proposal, a warning on cash, a permanent goal's card", async () => {
  const kitty = goal({
    id: "g-kitty",
    name: "Tirelire de survie",
    tier: "precaution",
    precaution: true,
    fill_first: false,
    permanent: true,
    target: "500.00",
    deadline: "2027-01",
    value: "300.00",
    progress: "0.60",
    remaining: "200.00",
    months_left: 3,
    required: "50.00",
    actual: "50.00",
    estimated: "2027-02",
    months_early: -1,
    status: "on",
    effort: "50.00",
    fundings: [],
  });
  const calls = api(owner, { ...goals, goals: [...goals.goals, kitty] });
  render(<TestApp path="/goals" />);

  // in the plan, it asks for its required effort, never for what is missing as the fund does
  const effort = await screen.findByRole("table", { name: "Effort by goal" });
  expect(
    within(effort)
      .getAllByRole("row")
      .map((r) => plain(r.textContent)),
  ).toContain("Tirelire de survie€50 required€50");
  const card = screen.getByRole("article", { name: "Tirelire de survie" });
  expect(card).toHaveTextContent("Required effort");
  expect(card).not.toHaveTextContent("Filled by");
  expect(screen.getByRole("region", { name: "The pyramid" })).toHaveTextContent(
    "The foundation counts every emergency fund; the warning and the capstone, only those to fill first.",
  );

  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "New goal" }));
  const form = screen.getByRole("form", { name: "New goal" });
  expect(within(form).queryByRole("checkbox", { name: "To fill first" })).toBeNull();
  await user.click(within(form).getByRole("radio", { name: "Emergency fund" }));
  const first = within(form).getByRole("checkbox", { name: "To fill first" });
  expect(first).toBeChecked();
  expect(within(form).getByLabelText("Months of essential spending")).toBeInTheDocument();
  await user.click(first);
  // a kitty is a sum of its own: no proposal from the fixed expenses
  expect(within(form).queryByLabelText("Months of essential spending")).toBeNull();
  expect(form).toHaveTextContent("home insurance often leaves cash out or caps it low");
  await user.type(within(form).getByLabelText("Name"), "Tirelire");
  await user.type(within(form).getByLabelText("Target"), "500");
  await user.click(within(form).getByRole("button", { name: "Create the goal" }));
  await vi.waitFor(() => expect(calls.some((c) => c.route === "POST /api/goals")).toBe(true));
  expect(calls.find((c) => c.route === "POST /api/goals")?.body).toMatchObject({
    precaution: true,
    fill_first: false,
    permanent: true,
  });
});

test("a goal that is no emergency fund is always to fill first, whatever the box said", async () => {
  const calls = api();
  render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New goal" }));
  const form = screen.getByRole("form", { name: "New goal" });
  await user.click(within(form).getByRole("radio", { name: "Emergency fund" }));
  await user.click(within(form).getByRole("checkbox", { name: "To fill first" }));
  await user.click(within(form).getByRole("radio", { name: "Dated project" }));
  await user.click(within(form).getByRole("checkbox", { name: "Permanent" }));
  await user.type(within(form).getByLabelText("Name"), "Fonds travaux");
  await user.type(within(form).getByLabelText("Target"), "3000");
  await user.click(within(form).getByRole("button", { name: "Create the goal" }));
  await vi.waitFor(() => expect(calls.some((c) => c.route === "POST /api/goals")).toBe(true));
  expect(calls.find((c) => c.route === "POST /api/goals")?.body).toMatchObject({
    precaution: false,
    fill_first: true,
  });
});

test("the golden capstone holds the pleasure goals, locked until the rest is in order", async () => {
  api(owner, withRum);
  render(<TestApp path="/goals" />);

  const pyramid = await screen.findByRole("region", { name: "The pyramid" });
  expect(
    within(pyramid).getByRole("img", { name: /, Pleasure: Locked · 33%, €60 of €180$/ }),
  ).toBeInTheDocument();
  expect(plain(pyramid.textContent)).toContain(
    "Pleasure goals unlock once the emergency fund is full and at least 3 in 4 goals with a deadline are ahead. Still missing: emergency fund at 84%, 2 of 4 goals ahead (3 needed).",
  );
  const section = screen.getByRole("region", { name: "Pleasure" });
  const card = within(section).getByRole("article", { name: "Rhum hors d'âge" });
  expect(within(card).getByText("Locked")).toBeInTheDocument();
  expect(plain(card.textContent)).toContain("€60 / €180");
});

test("an unlocked capstone says so", async () => {
  api(owner, {
    ...withRum,
    capstone: {
      month: "2026-09",
      precaution: "1.0000",
      ahead: 3,
      counted: 4,
      needed: 3,
      unlocked: true,
    },
    goals: [...goals.goals, { ...rum, status: "open", effort: "120.00" }],
  });
  render(<TestApp path="/goals" />);
  const pyramid = await screen.findByRole("region", { name: "The pyramid" });
  expect(
    within(pyramid).getByRole("img", { name: /, Pleasure: 33%, €60 of €180$/ }),
  ).toBeInTheDocument();
  expect(pyramid).toHaveTextContent(
    "Pleasure goals are unlocked: they take what the other goals leave of this month's effort.",
  );
  const effort = screen.getByRole("table", { name: "Effort by goal" });
  expect(plain(within(effort).getAllByRole("row").at(-1)?.textContent)).toBe(
    "Rhum hors d'âge€120 missing€120",
  );
});

test("a pleasure goal has no deadline and is neither permanent nor the emergency fund", async () => {
  const calls = api();
  render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New goal" }));
  const form = screen.getByRole("form", { name: "New goal" });
  await user.click(within(form).getByRole("radio", { name: "Pleasure" }));
  expect(within(form).queryByLabelText("Deadline")).toBeNull();
  expect(within(form).queryByRole("checkbox", { name: "Permanent" })).toBeNull();
  expect(within(form).getByRole("radio", { name: "Emergency fund" })).not.toBeChecked();
  await user.type(within(form).getByLabelText("Name"), "Gants de boxe");
  await user.type(within(form).getByLabelText("Target"), "180");
  await user.click(within(form).getByRole("button", { name: "Create the goal" }));
  await vi.waitFor(() => expect(calls.some((c) => c.route === "POST /api/goals")).toBe(true));
  expect(calls.find((c) => c.route === "POST /api/goals")?.body).toMatchObject({
    name: "Gants de boxe",
    precaution: false,
    permanent: false,
    pleasure: true,
    target: "180.00",
    deadline: null,
  });
});

test("the owner sets the effort by hand", async () => {
  const calls = api();
  const { unmount } = render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Effort settings" }));
  await user.selectOptions(
    await screen.findByLabelText("Share of the effort kept for the emergency fund"),
    "0.50",
  );
  await user.click(screen.getByRole("radio", { name: "An amount I set" }));
  await user.type(screen.getByLabelText("Amount per month"), "1 200");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await vi.waitFor(() =>
    expect(calls.find((c) => c.route === "PATCH /api/household/settings")?.body).toEqual({
      precaution_share: "0.50",
      goal_capacity: "1200.00",
    }),
  );
  unmount();
});

test("a member only reads the effort settings", async () => {
  api({ ...owner, role: "member" });
  render(<TestApp path="/goals" />);
  await userEvent.setup().click(await screen.findByRole("button", { name: "Effort settings" }));
  expect(
    await screen.findByText("Only the household owner changes these settings."),
  ).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

test("the overview shows the three tiers and the emergency fund's warning", async () => {
  api();
  render(<TestApp path="/" />);

  const tile = await screen.findByRole("region", { name: "Goals" });
  expect(plain(tile.textContent)).toContain("Emergency fund84%");
  expect(
    within(tile)
      .getAllByRole("listitem")
      .map((li) => li.firstElementChild?.firstElementChild?.textContent),
  ).toEqual(["Emergency fund", "Long term", "Medium term", "Short term", "Pleasure"]);
  expect(plain(tile.textContent)).toContain("Your emergency fund is short of €2,300.");
  expect(within(tile).getByRole("link", { name: "Open your goals" })).toHaveAttribute(
    "href",
    "/goals",
  );
});

test("a line shared out beyond 100% says, in French too, how much is left", () => {
  setCurrentLanguage("fr");
  expect(
    translateApiMessage("LDDS would fund open goals beyond 100 %: 25 % of its rises left"),
  ).toBe(
    "LDDS financerait des objectifs ouverts au-delà de 100 % : il ne reste que 25 % de ses hausses à répartir",
  );
  setCurrentLanguage("en");
});

test("an envelope is adjusted by hand on the goal's page, and its adjustment removed", async () => {
  const calls = api();
  render(<TestApp path="/goals/g-summer" />);
  const envelopes = await screen.findByRole("table", { name: "Envelopes" });
  const row = within(envelopes).getByRole("row", { name: /LDDS/ });
  expect(plain(row.textContent)).toContain("€300");
  expect(plain(row.textContent)).toContain("25 %");
  expect(plain(row.textContent)).toContain("Set to €800 from Sept 2026");

  const user = userEvent.setup();
  await user.click(within(row).getByRole("button", { name: "Remove the adjustment of Sept 2026" }));
  await vi.waitFor(() =>
    expect(calls.map((c) => c.route)).toContain(
      "DELETE /api/goals/g-summer/envelopes/l-ldds/2026-09",
    ),
  );

  await user.click(screen.getByRole("button", { name: "Adjust the envelope on LDDS" }));
  const form = screen.getByRole("form", { name: "Adjust the envelope on LDDS" });
  expect(within(form).getByLabelText("Amount it holds")).toHaveValue("900");
  await user.clear(within(form).getByLabelText("Amount it holds"));
  await user.type(within(form).getByLabelText("Amount it holds"), "500");
  await user.click(within(form).getByRole("button", { name: "Save" }));
  await vi.waitFor(() =>
    expect(
      calls.find((c) => c.route === "PUT /api/goals/g-summer/envelopes/l-ldds/2026-10")?.body,
    ).toEqual({ amount: "500.00" }),
  );
});

test("the pyramid counts the points to look at and leads to them", async () => {
  const unfunded = {
    rule: "unfunded" as const,
    severity: "warning" as const,
    goal_id: "g-japan",
    goal_name: "Voyage au Japon",
    line_id: null,
    line_name: null,
    lines: [],
    amount: "6000.00",
    deadline: null,
    figures: {},
    postponements: [],
    subject_id: null,
    subject_name: null,
    hideable: true,
  };
  api(owner, goals, { ...noPoints, points: { shown: [unfunded], more: [unfunded] } });
  render(<TestApp path="/goals" />);
  const link = await screen.findByRole("link", { name: "2 points to look at" });
  expect(link).toHaveAttribute("href", "/goals/analysis?scope=mine");
});

test("the pyramid shows no link when there is nothing to look at", async () => {
  api();
  render(<TestApp path="/goals" />);
  expect(await screen.findByRole("heading", { level: 1, name: "Goals" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: /points? to look at/ })).toBeNull();
});

// F-GOAL-11: professional goals

const pc = goal({
  id: "g-pc",
  name: "PC portable",
  tier: "short",
  deadline: "2027-03",
  pro_type: "equipment",
  cost: "1800.00",
  target: "1600.00",
  value: "800.00",
  progress: "0.5000",
  status: "on",
  aids: [{ source: "employer", amount: "200.00", received: true }],
  renew_years: 4,
  renewal_monthly: "33.33",
});

const withPc: GoalsOut = {
  ...goals,
  pyramid: goals.pyramid.map((p) =>
    p.tier === "short"
      ? { ...p, value: "800.00", target: "1600.00", progress: "0.5000", professional: "0.5000" }
      : p,
  ),
  goals: [...goals.goals, pc],
};

test("a professional goal sits in its tier with a briefcase, its cost and its renewal", async () => {
  api(owner, withPc);
  render(<TestApp path="/goals" />);
  const card = await screen.findByRole("article", { name: "PC portable" });
  const text = plain(card.textContent);
  expect(text).toContain("Professional · Equipment");
  expect(text).toContain("€1,800, of which €200 from the employer: €1,600 to gather");
  expect(text).toContain("every 4 years · about €33 a month over a full cycle");
  expect(text).toContain("update it before the purchase");
  // money received counts twice on a funding line: the card says so until reached
  expect(text).toContain("Money received counts twice");
  expect(
    plain(screen.getByRole("img", { name: /Short term/ }).getAttribute("aria-label")),
  ).toContain("Short term: 50% · of which professional");
  expect(plain(document.body.textContent)).toContain("Short term · 1 goal, 1 professional");
});

test("archiving a goal to renew short of its target asks about its next cycle", async () => {
  const calls = api(owner, withPc);
  calls.length = 0;
  render(<TestApp path="/goals" />);
  const card = await screen.findByRole("article", { name: "PC portable" });
  const user = userEvent.setup();
  await user.click(within(card).getByRole("button", { name: "Archive PC portable" }));
  expect(calls.some((c) => c.route.startsWith("PATCH"))).toBe(false);
  await user.click(within(card).getByRole("button", { name: "Archive with no next cycle" }));
  await vi.waitFor(() =>
    expect(calls.find((c) => c.route === "PATCH /api/goals/g-pc")?.body).toEqual({
      closed_from: "2026-11",
      closed_as: "archived",
      next_cycle: false,
    }),
  );
});

test("a new professional goal sends its cost, what others pay and its renewal", async () => {
  const calls = api();
  render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New goal" }));
  const form = screen.getByRole("form", { name: "New goal" });
  await user.click(within(form).getByRole("radio", { name: "Professional" }));
  // one kind only
  expect(within(form).getByRole("radio", { name: "Emergency fund" })).not.toBeChecked();
  expect(within(form).queryByRole("checkbox", { name: "Permanent" })).toBeNull();
  expect(within(form).queryByLabelText("Target")).toBeNull();

  await user.type(within(form).getByLabelText("Name"), "Certification");
  await user.selectOptions(within(form).getByLabelText("Kind of project"), "training");
  await user.type(within(form).getByLabelText("Cost"), "2400");
  await user.click(within(form).getByRole("button", { name: "Add an amount" }));
  expect(
    within(within(form).getByLabelText("Source of amount 1")).getByRole("option", {
      name: "Personal training account (CPF)",
    }),
  ).toBeInTheDocument();
  await user.type(within(form).getByLabelText("Amount 1 paid by others"), "1500");
  expect(plain(form.textContent)).toContain("€900 to gather");
  expect(form).toHaveTextContent("the flat fee you owe");
  // only equipment is renewed
  expect(within(form).queryByLabelText("Renew it every")).toBeNull();
  fireEvent.change(within(form).getByLabelText("Deadline"), { target: { value: "2027-09" } });
  await user.click(within(form).getByRole("button", { name: "Create the goal" }));

  await vi.waitFor(() =>
    expect(calls.find((c) => c.route === "POST /api/goals")?.body).toMatchObject({
      name: "Certification",
      pro_type: "training",
      cost: "2400.00",
      aids: [{ source: "cpf", amount: "1500.00", received: false }],
      renew_years: null,
      deadline: "2027-09",
    }),
  );
  expect(calls.find((c) => c.route === "POST /api/goals")?.body).not.toHaveProperty("target");
});

test("equipment is renewed every few years, and the CPF never pays for it", async () => {
  const calls = api();
  render(<TestApp path="/goals" />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "New goal" }));
  const form = screen.getByRole("form", { name: "New goal" });
  await user.click(within(form).getByRole("radio", { name: "Professional" }));
  await user.type(within(form).getByLabelText("Name"), "Fauteuil");
  await user.type(within(form).getByLabelText("Cost"), "650");
  await user.click(within(form).getByRole("button", { name: "Add an amount" }));
  expect(
    within(within(form).getByLabelText("Source of amount 1")).queryByRole("option", {
      name: "Personal training account (CPF)",
    }),
  ).toBeNull();
  await user.click(within(form).getByRole("button", { name: "Remove amount 1" }));
  await user.click(within(form).getByRole("checkbox", { name: "Renew it every" }));
  await user.selectOptions(within(form).getByLabelText("Renew it every (years)"), "8");
  fireEvent.change(within(form).getByLabelText("Deadline"), { target: { value: "2026-12" } });
  await user.click(within(form).getByRole("button", { name: "Create the goal" }));
  await vi.waitFor(() =>
    expect(calls.find((c) => c.route === "POST /api/goals")?.body).toMatchObject({
      pro_type: "equipment",
      cost: "650.00",
      aids: [],
      renew_years: 8,
    }),
  );
});

test("a professional goal reads in French", async () => {
  setCurrentLanguage("fr");
  api({ ...owner, language: "fr" }, withPc);
  render(<TestApp path="/goals" />);
  const card = await screen.findByRole("article", { name: "PC portable" });
  const text = plain(card.textContent);
  expect(text).toContain("Professionnel · Matériel");
  expect(text).toContain("1 800 €, dont 200 € de l'employeur : 1 600 € à réunir");
  expect(text).toContain("tous les 4 ans · environ 33 € par mois sur un cycle complet");
  expect(plain(document.body.textContent)).toContain(
    "Court terme · 1 objectif, dont 1 professionnel",
  );
  setCurrentLanguage("en");
});
