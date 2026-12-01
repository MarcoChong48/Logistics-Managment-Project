// The start-page parts of a staff role (MASTER 11.5 and 12.11), copied from the Dashboard and the frame of the
// Admin build (AdminWebApp/src/pages/DashboardPage.tsx, components/Frame.tsx) so the Warehouse and Delivery
// pages use the same parts (MASTER 19.3): the queue panel "Work to do" with one line per queue and "Also
// check" lines, the Today band of the start page, and the Today block at the foot of the menu.

import type { ReactNode } from "react";
import { Link } from "react-router";
import { cn } from "../lib/cn";
import { ButtonLink, ProgressBar, Slip, SlipHeader } from "./ui";

export interface QueueLine {
  icon: ReactNode;
  title: string;
  line: ReactNode;
  count: number;
  to: string;
  openLabel: string;
}

export function QueueRow({ icon, title, line, count, to, openLabel }: QueueLine) {
  return (
    <li className="flex items-center gap-4 px-4 py-4 md:px-5">
      <span aria-hidden="true" className={cn("hidden size-10 shrink-0 place-items-center rounded-control sm:grid", count > 0 ? "bg-apricot-tint text-terracotta" : "bg-done-bg text-done-fg")}>
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="text-small text-ink-muted">{count > 0 ? line : "Nothing waits here."}</p>
      </div>
      <span className={cn("w-10 text-right text-[28px] font-bold leading-8 tabular", count === 0 && "text-ink-muted")}>{count}</span>
      <ButtonLink small to={to} aria-label={openLabel} level={count > 0 ? "secondary" : "quiet"}>
        Open
      </ButtonLink>
    </li>
  );
}

export function QueuePanel({ titleID, lines, allClear, also }: { titleID: string; lines: QueueLine[]; allClear: string | null; also?: Array<{ label: string; count: number; to: string }> }) {
  return (
    <Slip labelledBy={titleID} className="flex flex-col">
      <SlipHeader title="Work to do" titleID={titleID} />
      {allClear && <p className="flex items-center gap-2 border-b border-line bg-done-bg/60 px-4 py-2.5 text-label font-semibold text-done-fg md:px-5">{allClear}</p>}
      <ul className="divide-y divide-line">
        {lines.map((line) => (
          <QueueRow key={line.to} {...line} />
        ))}
      </ul>
      {also && also.length > 0 && (
        <div className="rounded-b-card border-t border-line bg-sunken/60 px-4 py-3.5 md:px-5">
          <h3 className="text-small font-semibold text-ink-muted">Also check</h3>
          <ul className="mt-2 grid gap-x-6 gap-y-1 sm:grid-cols-2">
            {also.map((item) => (
              <li key={item.label}>
                <Link to={item.to} className="-mx-2 flex min-h-9 items-center justify-between gap-3 rounded-control px-2 hover:bg-hover pointer-coarse:min-h-11">
                  <span className="text-label">{item.label}</span>
                  <span className="text-label font-bold tabular">{item.count}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Slip>
  );
}

/** The apricot "Today" band of a start page: the person's own finished work today, with its bar. */
export function TodayBand({ id, count, words, line, value, max, children }: { id: string; count: number; words: string; line: string; value: number; max: number; children?: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card border border-[#f3d7b8] bg-apricot-tint px-4 py-4 md:px-5">
      <h2 id={`${id}-title`} className="text-card-title font-[650]">
        Today
      </h2>
      <p className="mt-2 flex items-baseline gap-2">
        <span className="text-big-number font-bold tabular">{count}</span>
        <span className="text-body font-semibold">{words}</span>
      </p>
      <p id={`${id}-line`} className="mt-1 text-small tabular text-ink-muted">
        {line}
      </p>
      <ProgressBar value={value} max={Math.max(max, 1)} labelID={`${id}-line`} className="mt-3 bg-[#f6dcbf]" />
      {children}
    </section>
  );
}

/** The Today block at the foot of the side menu (MASTER 10.1): "2 packed today, 3 still open". */
export function MenuToday({ text, value, max }: { text: string; value: number; max: number }) {
  const percent = max ? Math.min(100, (value / max) * 100) : 100;
  return (
    <div className="mx-3 mb-4 mt-6 rounded-card bg-evergreen-hover/70 p-3.5">
      <p className="text-flag font-[650] text-menu-label">Today</p>
      <p id="frameTodayText" className="mt-1 text-label font-semibold tabular text-cream">
        {text}
      </p>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-labelledby="frameTodayText" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
        <div className="h-full w-full rounded-full bg-apricot transition-[clip-path] duration-[400ms] ease-out" style={{ clipPath: `inset(0 ${100 - percent}% 0 0 round 999px)` }} />
      </div>
    </div>
  );
}
