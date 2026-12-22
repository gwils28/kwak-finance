import type { SpendingReportRowOut } from "../api/generated";

export type Colours = { id: string; name: string; colour: string }[];
export const OTHER = "var(--color-spend-other)";
const COLOURS = 4;

/** The four categories that ever spent most keep a colour each, in that order, whatever the
 * period: only those with spending in it are drawn. The others are grey. */
export function categoryColours(ranking: string[], rows: SpendingReportRowOut[]): Colours {
  return ranking.slice(0, COLOURS).flatMap((id, i) => {
    const row = rows.find((r) => r.category_id === id && Number(r.amount) > 0);
    return row ? [{ id, name: row.name, colour: `var(--color-spend-${i + 1})` }] : [];
  });
}
