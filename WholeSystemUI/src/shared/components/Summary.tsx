// The summary (MASTER 12.17): lines of a name and an amount, names left, amounts right-aligned and tabular,
// the total last and bold above a line-strong rule. Money in the format of MASTER 13.5.

import type { ReactNode } from "react";
import { formatMoney } from "../lib/format";
import { cn } from "../lib/cn";

export interface SummaryLine {
  key: string;
  /** "2 × Stoneware mug, 350 ml, oat" */
  name: ReactNode;
  /** A muted second line, for example the unit price. */
  sub?: ReactNode;
  amount: number;
  /** An action at the end of the line, for example a "Remove" button. */
  action?: ReactNode;
}

export function Summary({ lines, total, totalLabel = "Total", note, className, label }: { lines: SummaryLine[]; total: number; totalLabel?: string; note?: ReactNode; className?: string; label: string }) {
  return (
    <div className={className}>
      <ul aria-label={label} className="divide-y divide-line">
        {lines.map((line) => (
          <li key={line.key} className="flex items-start justify-between gap-4 py-2.5 first:pt-0">
            <div className="min-w-0">
              <p className="break-words">{line.name}</p>
              {line.sub && <p className="text-small tabular text-ink-muted">{line.sub}</p>}
              {line.action && <div className="-ml-2 mt-0.5">{line.action}</div>}
            </div>
            <p className="shrink-0 whitespace-nowrap text-right tabular">{formatMoney(line.amount)}</p>
          </li>
        ))}
      </ul>
      <div className={cn("flex items-baseline justify-between gap-4 border-t-2 border-line-strong pt-3", lines.length ? "mt-1" : "")}>
        <p className="text-body font-bold">{totalLabel}</p>
        <p className="whitespace-nowrap text-right text-[20px] font-bold leading-7 tabular">{formatMoney(total)}</p>
      </div>
      {note && <div className="mt-2 text-small text-ink-muted">{note}</div>}
    </div>
  );
}
