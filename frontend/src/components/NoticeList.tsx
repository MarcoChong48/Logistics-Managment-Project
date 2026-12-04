// The notice list (MASTER 12.18): messages to the Admin who is logged in. The same part as on the pages of the other roles, with the order as its link.

import { Button, Flag, TextLink, TimeText } from "./ui";
import type { AdminNotice } from "../api/liveNotifications";
import { keepCodes } from "../lib/keepCodes";
import { cn } from "../lib/cn";

const TITLE: Record<string, string> = {
  ADMIN_PICKING_FAILED: "Picking failed",
  ADMIN_RETURN_DAMAGED: "Return damaged",
  ADMIN_PACKAGE_WAITING: "Waiting for a Delivery Worker",
};

export function NoticeList({ rows, onMarkRead, onOpen, busyID, disabled }: {
  rows: AdminNotice[];
  onMarkRead: (notice: AdminNotice) => void;
  /** The order of an unread notice was opened. */
  onOpen: (notice: AdminNotice) => void;
  busyID: number | null;
  disabled: boolean;
}) {
  return (
    <ul aria-label="Notifications" className="divide-y divide-line">
      {rows.map((row) => {
        const title = TITLE[row.type] ?? "Message";
        return (
          <li key={row.notificationID} id={`notice-${row.notificationID}`} tabIndex={-1} className="scroll-mt-20 px-4 py-3.5 md:px-5">
            <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
              <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                <span className={cn(row.isRead ? "font-medium" : "font-semibold")}>{title}</span>
                {!row.isRead && <Flag family="closed">New</Flag>}
              </p>
              <TimeText time={row.time} className="text-small text-ink-muted" />
            </div>
            <p className="mt-0.5 text-ink-muted">{keepCodes(row.message)}</p>
            {(row.orderID !== null || !row.isRead) && (
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
                {row.orderID !== null && (
                  <TextLink to={`/admin/orders/${row.orderID}`} state={{ from: "notifications" }} onClick={() => !row.isRead && onOpen(row)}>
                    {row.orderReference && row.orderReference.length <= 20 ? `Open order ${row.orderReference}` : "Open order"}
                  </TextLink>
                )}
                {!row.isRead && (
                  <Button
                    small
                    level="quiet"
                    className="-mx-2"
                    busy={busyID === row.notificationID}
                    busyText="Marking…"
                    disabled={disabled}
                    onClick={() => onMarkRead(row)}
                    aria-label={`Mark as read: “${title}”${row.orderReference ? ` of order ${row.orderReference}` : ""}`}
                  >
                    Mark as read
                  </Button>
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
