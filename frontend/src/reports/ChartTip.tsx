import type { ReactNode } from "react";

export type TipRow = { name: string; value: string; share?: string; colour?: string };

/** A chart's tooltip: its title, the figure that matters most in large, then groups of rows
 * with their amounts aligned. */
export function ChartTip({
  title,
  main,
  note,
  groups = [],
}: {
  title: string;
  main?: { name: string; value: string };
  note?: ReactNode;
  groups?: TipRow[][];
}) {
  return (
    <div className="w-68 rounded-lg border border-border bg-surface p-3 text-sm shadow-lg">
      <p className="text-muted">{title}</p>
      {main && (
        <p className="flex items-baseline justify-between gap-3">
          <strong>{main.name}</strong>
          <strong className="text-xl whitespace-nowrap tabular-nums">{main.value}</strong>
        </p>
      )}
      {note && <p className="text-muted">{note}</p>}
      {groups
        .filter((rows) => rows.length > 0)
        .map((rows) => (
          <dl
            key={rows[0]?.name}
            className="mt-2 grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 border-t border-border pt-2"
          >
            {rows.map((row) => (
              <div key={row.name} className="contents">
                <dt className="flex min-w-0 items-center gap-2">
                  {row.colour && (
                    <span
                      aria-hidden="true"
                      className="h-1 w-3.5 shrink-0 rounded-full"
                      style={{ background: row.colour }}
                    />
                  )}
                  <span className="truncate">{row.name}</span>
                </dt>
                <dd className="text-right font-semibold whitespace-nowrap tabular-nums">
                  {row.value}
                </dd>
                <dd className="text-right text-muted tabular-nums">{row.share}</dd>
              </div>
            ))}
          </dl>
        ))}
    </div>
  );
}

/** A legend's swatch, `line` for a mark drawn as one. */
export function Swatch({ colour, line = false }: { colour: string; line?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block shrink-0 rounded-sm ${line ? "h-1 w-4" : "h-3 w-3"}`}
      style={{ background: colour }}
    />
  );
}
