// The journey of one order (MASTER 12.11): the seven steps in order, joined by a line that is teal where the
// order has passed and dashed where it has not, with a "Now:" line that says where it is. Copied from the
// JourneyRoute of AdminWebApp/src/components/Route.tsx; the stops come from the role's own API. The Delivery pages
// pass the three steps of one delivery, so the columns follow the number of stops (seven for an order).

import { Check, X } from "lucide-react";
import { cn } from "../lib/cn";
import { formatTime } from "../lib/format";
import { TextLink } from "./ui";

export interface JourneyStop {
  key: string;
  label: string;
  state: "done" | "current" | "problem" | "upcoming" | "ended";
  time: number | null;
  note: string | null;
}

function JourneyMark({ stop }: { stop: JourneyStop }) {
  const base = "relative z-[1] grid size-6 shrink-0 place-items-center rounded-full border-2";
  switch (stop.state) {
    case "done":
      return (
        <span aria-hidden="true" className={cn(base, "border-teal bg-teal text-white")}>
          <Check className="size-3.5" strokeWidth={3} />
        </span>
      );
    case "current":
      return (
        <span aria-hidden="true" className={cn(base, "border-apricot-fill bg-apricot-tint")}>
          <span className="size-2.5 rounded-full bg-apricot-fill" />
        </span>
      );
    case "problem":
      return (
        <span aria-hidden="true" className={cn(base, "border-danger bg-danger-tint text-danger")}>
          <X className="size-3.5" strokeWidth={3} />
        </span>
      );
    case "ended":
      return (
        <span aria-hidden="true" className={cn(base, "border-closed-dot bg-closed-bg text-closed-fg")}>
          <X className="size-3.5" strokeWidth={3} />
        </span>
      );
    default:
      return <span aria-hidden="true" className={cn(base, "border-line-strong bg-surface")} />;
  }
}

const STATE_WORDS: Record<JourneyStop["state"], string> = {
  done: "done",
  current: "now",
  problem: "problem",
  upcoming: "not reached yet",
  ended: "ended here",
};

/**
 * Order page: the seven stages of this order, where it is now and what went wrong on the way.
 * `nowFirst`: on a phone, where the steps are a column, the Now line stands above them (MASTER 19.2).
 */
export function Journey({ stops, now, decide, nowFirst = false }: { stops: JourneyStop[]; now: string; decide?: { to: string; label: string } | null; nowFirst?: boolean }) {
  const segment = (index: number) => {
    const next = stops[index + 1];
    const reached = stops[index].state === "done" && next && next.state !== "upcoming";
    return reached ? "bg-teal" : "bg-[repeating-linear-gradient(90deg,var(--color-line-strong)_0_6px,transparent_6px_11px)]";
  };
  return (
    <div className={nowFirst ? "flex flex-col" : undefined}>
      <ol className="relative hidden md:grid" style={{ gridTemplateColumns: `repeat(${stops.length}, minmax(0, 1fr))` }}>
        {stops.map((stop, index) => (
          <li key={stop.key} className="relative flex flex-col items-center px-1 text-center">
            {index < stops.length - 1 && <span aria-hidden="true" className={cn("absolute left-1/2 top-[11px] h-0.5 w-full", segment(index))} />}
            <JourneyMark stop={stop} />
            <span className="sr-only">{`${stop.label}, ${STATE_WORDS[stop.state]}`}</span>
            <span aria-hidden="true" className={cn("mt-2 text-label font-semibold", stop.state === "upcoming" ? "text-ink-muted" : "text-ink", stop.state === "problem" && "text-danger")}>
              {stop.label}
            </span>
            {stop.time !== null && <span className="text-small tabular text-ink-muted">{formatTime(stop.time)}</span>}
            {stop.note && <span className={cn("mt-0.5 max-w-[16ch] text-small", stop.state === "problem" ? "font-semibold text-danger" : "text-terracotta")}>{stop.note}</span>}
          </li>
        ))}
      </ol>
      <ol className="relative md:hidden">
        {stops.map((stop, index) => (
          <li key={stop.key} className="relative flex gap-3 pb-4 last:pb-0">
            {index < stops.length - 1 && (
              <span
                aria-hidden="true"
                className={cn(
                  "absolute left-[11px] top-6 h-[calc(100%-24px)] w-0.5",
                  stops[index].state === "done" && stops[index + 1].state !== "upcoming" ? "bg-teal" : "bg-[repeating-linear-gradient(180deg,var(--color-line-strong)_0_6px,transparent_6px_11px)]",
                )}
              />
            )}
            <JourneyMark stop={stop} />
            <div className="min-w-0 pt-0.5">
              <p className={cn("text-label font-semibold", stop.state === "upcoming" && "text-ink-muted", stop.state === "problem" && "text-danger")}>
                {stop.label}
                <span className="sr-only">{`, ${STATE_WORDS[stop.state]}`}</span>
              </p>
              {stop.time !== null && <p className="text-small tabular text-ink-muted">{formatTime(stop.time)}</p>}
              {stop.note && <p className={cn("text-small", stop.state === "problem" ? "font-semibold text-danger" : "text-terracotta")}>{stop.note}</p>}
            </div>
          </li>
        ))}
      </ol>
      <p className={cn("mt-5 rounded-control bg-sunken px-3.5 py-2.5 text-body", nowFirst && "max-md:order-first max-md:mb-5 max-md:mt-0")}>
        <span className="font-semibold">Now: </span>
        {now}
        {decide && (
          <>
            {" "}
            <TextLink to={decide.to}>{decide.label}</TextLink>
          </>
        )}
      </p>
    </div>
  );
}
