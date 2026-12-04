// The notice list (MASTER 12.18 and 19.2): messages to the person who is logged in. Each row: the title (bold),
// the flag "New" while unread, one line of text (muted), its time on the right, a link to the thing it is
// about and, while unread, a small quiet "Mark as read" named with its notice. The row itself is not a link,
// because it holds a button.

import type { ReactNode } from "react";
import { keepCodes } from "../lib/keepCodes";
import { Button, Flag, TextLink, TimeText } from "./ui";

export interface NoticeRow {
  id: string;
  title: string;
  /** One line of text; the Delivery pages pass it with its codes kept whole (keepCodes). */
  text: ReactNode;
  time: number;
  isRead: boolean;
  link: { to: string; label: string; name?: string } | null;
}

export function NoticeList({ rows, label, onMarkRead, busyID, disabled = false }: { rows: NoticeRow[]; label: string; onMarkRead?: (id: string) => void; busyID?: string | null; disabled?: boolean }) {
  return (
    <ul aria-label={label} className="divide-y divide-line">
      {rows.map((row) => (
        <li key={row.id} id={`notice-${row.id}`} tabIndex={-1} className="px-4 py-3.5 [contain-intrinsic-size:auto_112px] [content-visibility:auto] md:px-5">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold">{row.title}</span>
              {!row.isRead && <Flag family="closed">New</Flag>}
            </p>
            <TimeText time={row.time} className="text-small text-ink-muted" />
          </div>
          <p className="mt-0.5 text-ink-muted">{row.text}</p>
          {(row.link || (!row.isRead && onMarkRead)) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
              {row.link && (
                <TextLink to={row.link.to} aria-label={row.link.name}>
                  {keepCodes(row.link.label)}
                </TextLink>
              )}
              {!row.isRead && onMarkRead && (
                <Button
                  small
                  level="quiet"
                  className="-mx-2"
                  busy={busyID === row.id}
                  busyText="Marking…"
                  disabled={disabled}
                  onClick={() => onMarkRead(row.id)}
                  aria-label={`Mark as read: “${row.title}”${row.link ? ` of ${row.link.label.replace(/^Open /, "")}` : ""}`}
                >
                  Mark as read
                </Button>
              )}
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
