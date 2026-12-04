// Notifications (list page, MASTER 11.2 and 12.18): the Admin's messages to this worker (mark one or all as read)
// and the orders that became ready for picking in the last 7 days, with the step each one needs.

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { DataTable, type Column } from "../../shared/components/DataTable";
import { NoticeList } from "../../shared/components/NoticeList";
import { Pager } from "../../shared/components/Pager";
import { useToast } from "../../shared/components/Toast";
import { Button, ButtonLink, EmptyState, PageHeader, Slip, SlipHeader, StatusBadge, TextLink, TimeText } from "../../shared/components/ui";
import { useListParams } from "../../shared/lib/useListParams";
import { useLoad } from "../../shared/lib/useLoad";
import { plural } from "../../shared/lib/format";
import { markAllNotificationsRead, markNotificationRead, readNotifications } from "../api/warehouse";
import type { NewOrderRow } from "../api/types";
import { noticeTitle } from "../lib/words";
import { LoadFailed, PageLoading } from "../components/PageStates";

const PAGE = 20;

function stepOf(r: NewOrderRow) {
  const ref = encodeURIComponent(r.orderReference);
  if (r.orderStatus === "READY_FOR_PICKING") return { to: `/warehouse/tasks/${ref}`, label: "Start picking", name: `Start picking order ${r.orderReference}` };
  if (r.orderStatus === "PICKING" && r.isMine) return { to: `/warehouse/tasks/${ref}`, label: "Continue picking", name: `Continue picking order ${r.orderReference}` };
  return { to: `/warehouse/history/${ref}`, label: "Open order", name: `Open order ${r.orderReference}` };
}

export function NotificationsPage() {
  const loaded = useLoad(readNotifications, []);
  const toast = useToast();
  const [busyID, setBusyID] = useState<string | null>(null);
  const [allBusy, setAllBusy] = useState(false);
  const { values, set } = useListParams({ page: "1" });

  if (loaded.status === "loading") return <PageLoading title="Notifications" />;
  if (loaded.status === "error" || !loaded.data) return <LoadFailed title="Notifications" message={loaded.message} onRetry={loaded.reload} />;

  const { adminRowList, newOrderRowList } = loaded.data;
  const unread = adminRowList.filter((n) => !n.isRead).length;
  const pages = Math.max(1, Math.ceil(newOrderRowList.length / PAGE));
  const page = Math.min(pages, Math.max(1, Number(values.page) || 1));
  const shown = newOrderRowList.slice((page - 1) * PAGE, page * PAGE);

  const markOne = async (id: string) => {
    setBusyID(id);
    const result = await markNotificationRead(id);
    setBusyID(null);
    if (!result.ok) toast.show("error", result.message);
  };

  const markAll = async () => {
    setAllBusy(true);
    const result = await markAllNotificationsRead();
    setAllBusy(false);
    if (result.ok) toast.show("success", result.data?.markedCount === 1 ? "1 notification marked as read." : `${result.data?.markedCount ?? 0} notifications marked as read.`);
    else toast.show("error", result.message);
  };

  const columns: Column<NewOrderRow>[] = [
    { key: "order", title: "Order", mobile: "title", cell: (r) => <TextLink to={`/warehouse/history/${encodeURIComponent(r.orderReference)}`}>{r.orderReference}</TextLink> },
    { key: "ready", title: "Ready since", cell: (r) => <TimeText time={r.readyTime} /> },
    { key: "units", title: "Units", numeric: true, cell: (r) => r.unitsOrdered },
    { key: "status", title: "Order status", mobile: "aside", cell: (r) => <StatusBadge word={r.orderStatus} /> },
    {
      key: "actions",
      title: "Actions",
      mobile: "actions",
      cell: (r) => {
        const step = stepOf(r);
        return (
          <ButtonLink small to={step.to} aria-label={step.name} className="whitespace-nowrap max-sm:w-full">
            {step.label}
          </ButtonLink>
        );
      },
    },
  ];

  return (
    <>
      <PageHeader
        title="Notifications"
        count={unread === 0 ? "No unread notification." : `${plural(unread, "unread notification")}.`}
        actions={
          <Button small icon={<RefreshCw aria-hidden="true" className="size-4" />} onClick={loaded.reload}>
            Refresh
          </Button>
        }
      />
      <div className="grid gap-5 lg:gap-6">
        <Slip labelledBy="adminNoticesTitle">
          <SlipHeader
            title="For you"
            titleID="adminNoticesTitle"
            count={adminRowList.length}
            controls={
              unread > 0 ? (
                <Button small level="quiet" className="-mx-2" busy={allBusy} busyText="Marking…" onClick={markAll}>
                  Mark all as read
                </Button>
              ) : undefined
            }
          />
          {adminRowList.length === 0 ? (
            <EmptyState title="No notification yet.">Messages about your picking tasks and returned packages appear here.</EmptyState>
          ) : (
            <NoticeList
              label="Notifications for you"
              rows={adminRowList.map((n) => ({
                id: String(n.notificationID),
                title: noticeTitle(n.type),
                text: n.message,
                time: n.createdTime,
                isRead: n.isRead,
                link: n.type === "WAREHOUSE_RETURN_COMING" ? { to: "/warehouse/returns", label: "Open returns", name: `Open returns for order ${n.orderReference}` } : n.orderReference ? { to: `/warehouse/history/${encodeURIComponent(n.orderReference)}`, label: `Open order ${n.orderReference}` } : null,
              }))}
              onMarkRead={markOne}
              busyID={busyID}
              disabled={allBusy}
            />
          )}
        </Slip>
        <Slip labelledBy="newOrdersTitle">
          <SlipHeader title="New orders" titleID="newOrdersTitle" count={newOrderRowList.length} />
          <p className="border-b border-line px-4 py-2.5 text-small text-ink-muted md:px-5">Orders whose payment was accepted in the last 7 days, newest first.</p>
          <DataTable columns={columns} rows={shown} rowKey={(r) => r.orderReference} label="New orders of the last 7 days" empty={<EmptyState title="No new order in the last 7 days." />} />
          {pages > 1 && <Pager page={page} pageCount={pages} onPage={(p) => set({ page: String(p) })} label="Pages of new orders" />}
        </Slip>
      </div>
    </>
  );
}
