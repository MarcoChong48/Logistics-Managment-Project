// Notifications (list page with the notice list, MASTER 12.18 and DESIGN_PLAN_CLIENT 4.6). Keeps the functions
// of the current notifications page: newest first, 20 at a time with "Show more", the unread count, mark one or
// all as read, a link to each notice's order, and the same depth of pages after every change.

import { useState } from "react";
import { BellOff, RefreshCw } from "lucide-react";
import { Button, EmptyState, PageHeader, Slip, SlipHeader } from "../../shared/components/ui";
import { NoticeList } from "../../shared/components/NoticeList";
import { useToast } from "../../shared/components/Toast";
import { useLoad } from "../../shared/lib/useLoad";
import { fail, ok, type ActionResult } from "../../shared/lib/result";
import { markAllClientNotificationsRead, markClientNotificationRead, readClientNotifications, readClientUnreadCount } from "../api/client";
import type { Notice } from "../api/types";
import { noticeTitle } from "../lib/orderView";
import { orderLink } from "../lib/orderGroups";
import { LoadFailed, PageLoading } from "../components/PageStates";

/** Reads the first `depth` pages again, with the server's own cursors (as the current page does). */
async function readDepth(depth: number): Promise<ActionResult<{ notices: Notice[]; more: boolean }>> {
  const notices = new Map<string, Notice>();
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < depth; page += 1) {
    const answer = await readClientNotifications(cursor);
    if (!answer.ok || !answer.data) {
      const message = cursor !== null && answer.status === 404
        ? "This page is unavailable. Refresh the inbox." : answer.message;
      return fail(message, { status: answer.status, code: answer.code });
    }
    const previousSize = notices.size;
    for (const notice of answer.data.notifications) {
      if (!notices.has(notice.notificationId)) notices.set(notice.notificationId, notice);
    }
    cursor = answer.data.nextCursor;
    if (cursor === null) break;
    if (cursors.has(cursor) || notices.size === previousSize) {
      return fail("This page is unavailable. Refresh the inbox.");
    }
    cursors.add(cursor);
  }
  return ok("", { notices: [...notices.values()], more: cursor !== null });
}

export function NotificationsPage() {
  const toast = useToast();
  const [depth, setDepth] = useState(1);
  const inbox = useLoad(() => readDepth(depth), [depth]);
  const unread = useLoad(readClientUnreadCount, []);
  const [busyID, setBusyID] = useState<string | null>(null);
  const [allBusy, setAllBusy] = useState(false);

  if (inbox.status === "loading" && !inbox.data) return <PageLoading title="Notifications" />;
  if (inbox.status === "error") return <LoadFailed title="Notifications" message={inbox.message} onRetry={inbox.reload} />;

  const notices = inbox.data?.notices ?? [];
  const unreadCount = unread.data ?? notices.filter((n) => !n.isRead).length;

  const markOne = async (id: string) => {
    setBusyID(id);
    const answer = await markClientNotificationRead(id);
    setBusyID(null);
    toast.show(answer.ok ? "success" : "error", answer.message);
    window.setTimeout(() => document.getElementById(`notice-${id}`)?.focus(), 60);
  };

  const markAll = async () => {
    setAllBusy(true);
    const answer = await markAllClientNotificationsRead();
    setAllBusy(false);
    toast.show(answer.ok ? "success" : "error", answer.message);
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        count={notices.length === 0 ? "No notifications yet." : unreadCount === 0 ? "Everything is read." : `${unreadCount} unread`}
        actions={
          <Button
            small
            icon={<RefreshCw aria-hidden="true" className="size-4" />}
            onClick={() => {
              inbox.reload();
              unread.reload();
            }}
          >
            Refresh
          </Button>
        }
      />
      <Slip labelledBy="inboxTitle">
        <SlipHeader
          title="Inbox"
          titleID="inboxTitle"
          count={unreadCount > 0 ? `${unreadCount} unread` : undefined}
          controls={
            notices.length > 0 ? (
              <Button small level="quiet" className="-mx-2" busy={allBusy} busyText="Marking…" disabled={unreadCount === 0 || busyID !== null} onClick={markAll}>
                Mark all as read
              </Button>
            ) : undefined
          }
        />
        {notices.length === 0 ? (
          <EmptyState icon={<BellOff aria-hidden="true" className="size-7" />} title="You have no notifications yet.">
            Notices about your payments, pickups and deliveries show here.
          </EmptyState>
        ) : (
          <NoticeList
            label="Notifications"
            busyID={busyID}
            disabled={allBusy}
            onMarkRead={markOne}
            rows={notices.map((n) => ({
              id: n.notificationId,
              title: noticeTitle(n.type),
              text: n.message,
              time: n.createdAt,
              isRead: n.isRead,
              link: n.orderReference ? { to: orderLink(n.orderReference), label: `Open order ${n.orderReference}` } : null,
            }))}
          />
        )}
        {inbox.data?.more && (
          <div className="border-t border-line px-4 py-3 md:px-5">
            <Button small onClick={() => setDepth((d) => d + 1)}>
              Show more notifications
            </Button>
          </div>
        )}
      </Slip>
    </>
  );
}
