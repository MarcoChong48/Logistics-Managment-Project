// Notifications (list page, MASTER 11.2 and 12.18): what the system tells this Admin, newest first.

import { useCallback, useState } from "react";
import { BellOff, RefreshCw } from "lucide-react";
import { loadNotifications, markAllNotificationsRead, markNotificationRead, type AdminNotice } from "../api/liveNotifications";
import { useWorkQuery } from "../api/liveWork";
import { NoticeList } from "../components/NoticeList";
import { Pager } from "../components/Pager";
import { useToast } from "../components/Toast";
import { WorkQueryNotice } from "../components/WorkQueryNotice";
import { Button, EmptyState, PageHeader, Slip, SlipHeader } from "../components/ui";
import { plural } from "../lib/format";
import { useListParams } from "../lib/useListParams";

export function NotificationsPage() {
  const toast = useToast();
  const { values, set } = useListParams({ page: "1" });
  const page = Number(values.page) || 1;
  const notices = useWorkQuery(useCallback(() => loadNotifications(page), [page]));
  const [busyID, setBusyID] = useState<number | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  const { data } = notices;

  const markOne = async (notice: AdminNotice) => {
    setBusyID(notice.notificationID);
    const answer = await markNotificationRead(notice.notificationID);
    setBusyID(null);
    if (!answer.ok) return toast.show("error", answer.message);
    notices.refresh();
    // The button is gone, so the keyboard goes on at its notice.
    document.getElementById(`notice-${notice.notificationID}`)?.focus();
  };

  const markAll = async () => {
    const unread = data?.unread ?? 0;
    setAllBusy(true);
    const answer = await markAllNotificationsRead();
    setAllBusy(false);
    notices.refresh();
    if (answer.ok) toast.show("success", `${plural(unread, "notification")} marked as read.`);
    else toast.show("error", answer.message);
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        count={data && (data.unread === 0 ? "No unread notification." : plural(data.unread, "unread notification"))}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={notices.refresh} busy={notices.pending}>
            Refresh
          </Button>
        }
      />
      <Slip labelledBy="noticesTitle">
        <SlipHeader
          title="For you"
          titleID="noticesTitle"
          count={data?.total}
          controls={
            data && data.unread > 0 ? (
              <Button small level="quiet" className="-mx-2" busy={allBusy} busyText="Marking…" onClick={markAll}>
                Mark all as read
              </Button>
            ) : undefined
          }
        />
        {!data || notices.error ? <WorkQueryNotice {...notices} /> : null}
        {data &&
          (data.rows.length === 0 ? (
            <EmptyState icon={<BellOff aria-hidden="true" className="size-7" />} title="No notification yet.">
              You are told here when picking fails, when a returned package is damaged, and when a package waits for a Delivery Worker.
            </EmptyState>
          ) : (
            <NoticeList rows={data.rows} onMarkRead={markOne} onOpen={(notice) => void markNotificationRead(notice.notificationID)} busyID={busyID} disabled={allBusy} />
          ))}
        {data && data.pageCount > 1 && <Pager label="Notification pages" page={data.page} pageCount={data.pageCount} onPage={(n) => set({ page: String(n) })} />}
      </Slip>
    </>
  );
}
