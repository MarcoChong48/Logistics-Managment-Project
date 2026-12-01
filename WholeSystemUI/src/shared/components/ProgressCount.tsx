// The progress count (MASTER 19.3): a big tabular count with its words and the progress bar under it, for a
// person who looks up from a shelf ("3 of 5 units picked", "2 still to pick"). Counted from real rows only.

import { CheckCircle2 } from "lucide-react";
import { cn } from "../lib/cn";
import { ProgressBar } from "./ui";

export function ProgressCount({
  id,
  done,
  total,
  words,
  left,
  complete,
  compact = false,
  className,
}: {
  id: string;
  done: number;
  total: number;
  /** The words after the count: "units picked", "packages collected". */
  words: string;
  /** The sub-line while something is left: "2 still to pick". */
  left: string;
  /** The sub-line when everything is done: "All units picked". */
  complete: string;
  /** 28/32 instead of 34/40, for cards and lists. */
  compact?: boolean;
  className?: string;
}) {
  const finished = total > 0 && done >= total;
  return (
    <div className={cn("min-w-0", className)}>
      <p id={id} className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <span className={cn("font-bold tabular text-ink", compact ? "text-[28px] leading-8" : "text-big-number")}>
          {done} of {total}
        </span>
        <span className="text-body font-semibold">{words}</span>
      </p>
      <ProgressBar value={done} max={Math.max(total, 1)} labelID={id} className={compact ? "mt-2" : "mt-3"} />
      <p className={cn("mt-2 flex items-center gap-1.5 text-body font-semibold tabular", finished ? "text-done-fg" : "text-ink")}>
        {finished && <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />}
        <span>{finished ? complete : left}</span>
      </p>
    </div>
  );
}
